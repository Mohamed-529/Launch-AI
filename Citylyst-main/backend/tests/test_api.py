"""API smoke tests against the built Surabaya artefacts. Skipped until the pipeline has been run.

The full contract check against the frontend's Zod schemas is backend/scripts/validate_contract.mjs.
"""

import json

import pytest
from fastapi.testclient import TestClient

from app import engine
from app.main import app
from app.store import get_regions

pytestmark = pytest.mark.skipif(
    "surabaya" not in get_regions(), reason="run `citylyst-pipeline run --region surabaya --steps all` first"
)
PROFILE = {"skills": [], "time": "full_time", "risk": "medium"}


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


def _stream(client: TestClient, body: dict) -> list[tuple[str, dict]]:
    events, current = [], None
    payload = {"data_mode": "live", **body}
    with client.stream("POST", "/agent/run", json=payload) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("event:"):
                current = line[6:].strip()
            elif line.startswith("data:"):
                events.append((current, json.loads(line[5:])))
    return events


def test_city_and_types(client):
    city = client.get("/cities/surabaya").json()
    assert city["cell_count"] > 1000 and city["population"] > 2_000_000
    assert "citations" not in city
    types = client.get("/business-types").json()
    assert {t["id"] for t in types} >= {"laundry", "pharmacy", "eatery"}


def test_cells_have_scores_in_range(client):
    layer = client.get("/cities/surabaya/cells", params={"business": "laundry"}).json()
    feas = [c["feasibility"] for c in layer["cells"]]
    assert min(feas) >= 0 and max(feas) <= 100
    eligible = sum(c["eligible"] for c in layer["cells"]) / len(layer["cells"])
    assert 0.2 < eligible < 0.3  # top quartile


def test_unknown_city_and_business(client):
    assert client.get("/cities/atlantis").status_code == 404
    assert client.get("/cities/surabaya/cells", params={"business": "spaceport"}).status_code == 404


def test_dossier_round_trip(client):
    cell = next(
        c
        for c in client.get("/cities/surabaya/cells", params={"business": "pharmacy"}).json()["cells"]
        if c["eligible"]
    )
    body = {"h3_index": cell["h3_index"], "business_id": "pharmacy", "budget_idr": 100_000_000, "profile": PROFILE}
    item = client.post("/cities/surabaya/dossier", json=body).json()
    assert item["scores"]["expected_count"] == cell["expected_count"]
    assert item["user_fit"]["level"] != "good_fit"  # a pharmacist in charge is always required
    assert item["comparable_areas"]["peer_count"] == 12
    assert all("source_url" not in r or r["source_url"] for r in item["permit"]["special_requirements"])


@pytest.mark.parametrize(
    "body",
    [
        {"mode": "recommend", "city": "surabaya", "budget_idr": 50_000_000, "profile": PROFILE},
        {
            "mode": "find_location",
            "city": "surabaya",
            "budget_idr": 50_000_000,
            "business_id": "laundry",
            "profile": PROFILE,
        },
        {
            "mode": "inspect_point",
            "city": "surabaya",
            "budget_idr": 50_000_000,
            "point": [112.7965, -7.29],
            "profile": PROFILE,
        },
    ],
)
def test_agent_modes_end_with_a_result(client, body):
    events = _stream(client, body)
    kinds = [k for k, _ in events]
    assert kinds[-1] == "result" and "error" not in kinds
    result = events[-1][1]
    assert result["recommendations"], result.get("empty")
    assert result["synthesis"]["origin"] == "template"
    assert "query_text" not in result["request"]  # optional fields are omitted, not null


def test_budget_too_small_explains_why(client):
    events = _stream(client, {"mode": "recommend", "city": "surabaya", "budget_idr": 1_000_000, "profile": PROFILE})
    result = events[-1][1]
    assert result["recommendations"] == [] and result["empty"]["suggestions"]
    # The app turns this into a "Try with IDR …" button: the cheapest entry point, above the budget given.
    assert result["empty"]["retry_budget_idr"] > 1_000_000


# ---------------------------------------------------------------- consistency between tools (review A–D)
def _region_ids() -> list[str]:
    return list(get_regions())


@pytest.mark.parametrize("region_id", _region_ids())
def test_every_listed_peer_is_scored_and_the_average_matches(region_id):
    """Peers come from core cells only, so all 12 can be shown, and the average is over those 12."""
    from app.engine import PEER_COUNT
    from app.schemas import UserProfile

    region = get_regions()[region_id]
    for bid, frame in list(region.scores.items())[:4]:
        scored = set(frame.index)
        assert frame["peer_cells"].map(lambda peers, s=scored: all(p in s for p in peers)).all(), bid
        cell = frame.index[len(frame) // 2]
        item = engine.build_item(region, bid, cell, 50_000_000, UserProfile())
        ca = item["comparable_areas"]
        assert ca["peer_count"] == PEER_COUNT
        mean = sum(p["existing"] for p in ca["peer_cells"]) / ca["peer_count"]
        assert ca["peer_avg_existing"] == pytest.approx(mean, abs=0.01)


@pytest.mark.parametrize("region_id", _region_ids())
def test_peer_spread_matches_the_listed_peers(region_id):
    """Quartiles and "N of 12 have more" come from the same 12 counts the peer chart plots."""
    import numpy as np

    from app.schemas import UserProfile

    region = get_regions()[region_id]
    for bid, frame in list(region.scores.items())[:4]:
        for cell in frame.index[:: max(len(frame) // 25, 1)]:
            item = engine.build_item(region, bid, cell, 50_000_000, UserProfile())
            spread = item["scores"]["peer_spread"]
            counts = np.array([p["existing"] for p in item["comparable_areas"]["peer_cells"]])
            expected = tuple(np.quantile(counts, [0.25, 0.5, 0.75]))
            assert (spread["q25"], spread["median"], spread["q75"]) == pytest.approx(expected, abs=0.01)
            assert spread["peers_with_more"] == int((counts > item["scores"]["existing_count"]).sum())
            assert spread["gap_q25"] <= spread["gap_median"]


@pytest.mark.parametrize(
    "risk, basis", [("low", "conservative"), ("medium", "median"), ("high", "mean"), (None, "mean")]
)
@pytest.mark.parametrize("mode", ["find_location", "recommend"])
def test_risk_tolerance_picks_the_ranking_basis(client, mode, risk, basis):
    """Low risk ranks on the lower quartile of similar areas and drops low-confidence cells; no stated
    tolerance keeps the standard mean gap."""
    body = {"mode": mode, "city": "surabaya", "budget_idr": 50_000_000, "profile": {**PROFILE, "risk": risk}}
    if mode == "find_location":
        body["business_id"] = "laundry"
    result = _stream(client, body)[-1][1]
    assert result["ranking"]["basis"] == basis
    recs = result["recommendations"]
    assert recs, result.get("empty")
    assert all(engine.ranked_gap(r, basis) > engine.MIN_GAP for r in recs)
    # Both city-wide modes list by the index printed on the cards; find mode used to sort by the gap.
    if mode == "find_location":
        scores = [r["scores"]["opportunity"]["score"] for r in recs]
        assert scores == sorted(scores, reverse=True)
    if basis == "conservative":
        assert all(r["confidence"]["level"] != "low" for r in recs)


@pytest.mark.parametrize("region_id", _region_ids())
def test_anchor_counts_match_between_factors_and_tools(region_id):
    """`top_factors` ("14 offices") and get_anchors count the same anchors in the same ring."""
    import re

    region = get_regions()[region_id]
    labels = {
        "campuses": "campus",
        "campus": "campus",
        "offices": "office",
        "office": "office",
        "schools": "school",
        "school": "school",
        "hospitals": "hospital",
        "hospital": "hospital",
        "markets": "market",
        "market": "market",
        "malls": "mall",
        "mall": "mall",
        "stations": "station",
        "station": "station",
        "hotels": "hotel",
        "hotel": "hotel",
        "clinics": "clinic",
        "clinic": "clinic",
        "puskesmas": "puskesmas",
    }
    checked = 0
    for frame in region.scores.values():
        for cell, raw in frame["top_factors"].head(40).items():
            counts = engine.anchor_counts(engine.anchors_near(region, cell))
            for factor in json.loads(raw):
                m = re.fullmatch(r"(\d+) (\w+)", factor["value_label"])
                if m and factor["factor"].endswith("within 1 km") and m.group(2) in labels:
                    assert counts.get(labels[m.group(2)], 0) == int(m.group(1)), (cell, factor)
                    checked += 1
    assert checked > 0


@pytest.mark.parametrize("region_id", _region_ids())
def test_methodology_names_its_own_region(region_id):
    region = get_regions()[region_id]
    note = json.dumps(region.methodology)
    assert region.city["name"] in note
    if region_id != "surabaya":
        assert "Surabaya pilot" not in note


def test_readiness_flags_lumajang_and_passes_surabaya(client):
    regions = get_regions()
    assert regions["surabaya"].readiness["status"] == "ready"
    if "lumajang" in regions:
        lumajang = regions["lumajang"]
        assert lumajang.readiness["status"] == "limited_data" and lumajang.readiness["reasons"]
        assert client.get("/cities/lumajang").json()["readiness"]["status"] == "limited_data"
        events = _stream(
            client, {"mode": "recommend", "city": "lumajang", "budget_idr": 50_000_000, "profile": PROFILE}
        )
        result = events[-1][1]
        if result.get("synthesis"):
            assert "limited" in result["synthesis"]["text"]
        for item in result["recommendations"]:
            assert any(r.startswith("Limited data") for r in item["risks"])


def test_zero_population_cell_has_no_resident_share():
    from app.schemas import UserProfile

    for region in get_regions().values():
        for bid, frame in region.scores.items():
            empty = frame.index[frame["catchment_residents"] < 0.5]
            if len(empty):
                item = engine.build_item(region, bid, empty[0], 50_000_000, UserProfile())
                assert item["break_even_defaults"]["catchment_population"] == 0
                assert any("No residents are mapped" in r for r in item["risks"])
                return
    pytest.skip("no zero-population scored cell in the built regions")


def test_map_anchors_are_contract_types_only(client):
    anchors = client.get("/cities/surabaya/anchors").json()
    assert anchors and {a["type"] for a in anchors} <= {"campus", "station", "hospital", "market", "mall", "office"}
    region = get_regions()["surabaya"]
    assert len(region.anchors) > len(anchors)  # the agent sees every anchor, the map only the largest


def test_compare_and_nearest_competitors(client):
    cells = client.get("/cities/surabaya/cells", params={"business": "laundry"}).json()["cells"]
    a, b = cells[0]["h3_index"], cells[-1]["h3_index"]
    out = client.post(
        "/cities/surabaya/compare", json={"business_id": "laundry", "h3_a": a, "h3_b": b, "budget_idr": 30_000_000}
    ).json()
    assert out["a"]["h3_index"] == a and out["b"]["h3_index"] == b
    assert out["difference_b_minus_a"]["gap"] == pytest.approx(out["b"]["gap"] - out["a"]["gap"], abs=0.01)
    region = get_regions()["surabaya"]
    busiest = region.scores["laundry"]["existing_count"].idxmax()
    nearest = engine.nearest_competitors(region, "laundry", busiest, 500)
    assert nearest and nearest == sorted(nearest, key=lambda r: r["distance_m"])
