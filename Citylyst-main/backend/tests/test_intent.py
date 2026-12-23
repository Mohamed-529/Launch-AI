"""Free-text intent: people write sentences, not "Rp50M in Surabaya".

Every value must come from the text or the city's own place index. A sentence that names no budget gets
none (the caller picks the default and says so), and a city the app has no data for is reported, never
swapped silently for another one.
"""

import asyncio

import pytest
from fastapi.testclient import TestClient

from app.agent import template
from app.agent.intent import money_mentions, normalize, parse_intent, parse_money
from app.agent.run import Run
from app.main import app
from app.schemas import AgentRunRequest, UserProfile
from app.store import get_regions


def parse(text: str, city: str = "surabaya") -> dict:
    return parse_intent(text, get_regions(), city)


@pytest.mark.parametrize(
    ("text", "budget"),
    [
        ("modal 50 juta", 50e6),
        ("Rp50M di Surabaya", 50e6),
        ("budget Rp 75.000.000", 75e6),
        ("dana 100jt", 100e6),
        ("sekitar 50an juta", 50e6),
        ("dana dua puluh juta", 20e6),
        ("modal seratus juta", 100e6),
        ("modal dua ratus lima puluh juta", 250e6),
        ("punya tiga belas juta", 13e6),
        ("setengah miliar", 500e6),
        ("satu setengah miliar", 1.5e9),
        ("modal 1,5M", 1.5e9),
        ("I have fifty million rupiah", 50e6),
        ("sejuta", 1e6),
    ],
)
def test_budget_amounts_in_digits_and_words(text, budget):
    assert parse_money(normalize(text))["budget_idr"] == pytest.approx(budget)


def test_income_rent_and_ranges_are_not_the_budget():
    money = parse_money(normalize("modal 60 juta, sewa 2 juta per bulan, target penghasilan 5 juta sebulan"))
    assert money["budget_idr"] == 60e6
    assert money["rent_idr"] == 2e6
    assert money["income_idr"] == 5e6
    ranged = parse_money(normalize("dana 30-50 juta"))
    assert ranged["budget_idr"] == 50e6 and ranged["budget_range"] == (30e6, 50e6)
    # Distances and durations are not money.
    assert money_mentions(normalize("maks 3 km, balik modal 12 bulan")) == []


def test_small_m_shorthand_is_million_for_monthly_amounts():
    # "Rp1,5M" as a budget is miliar, but nobody pays miliar in monthly rent or targets it as monthly income.
    money = parse_money(normalize("Set capital to Rp40M and rent Rp4M a month"))
    assert money["budget_idr"] == 40e6
    assert money["rent_idr"] == 4e6
    assert parse_money(normalize("sewa Rp3M sebulan"))["rent_idr"] == 3e6
    assert parse_money(normalize("target income Rp2M a month"))["income_idr"] == 2e6
    assert parse_money(normalize("modal 1,5M"))["budget_idr"] == 1.5e9


def test_the_three_sentences_from_the_brief():
    lumajang = parse("Saya punya dana 20 juta, kira-kira cocok bangun usaha apa ya di kota saya, Lumajang?")
    assert (lumajang["city_id"], lumajang["city_source"], lumajang["budget_idr"]) == ("lumajang", "text", 20e6)
    assert lumajang["mode_hint"] == "recommend"

    malang = parse("Saya tinggal di Malang dan punya modal sekitar 50 juta. Bisnis apa yang potensial untuk jangka panjang?")
    assert (malang["city_id"], malang["budget_idr"]) == ("malang", 50e6)
    assert "long_term" in malang["goals"] and malang["profile"]["risk"] == "low"

    unnamed = parse(
        "Saya ingin membuka usaha dengan modal 100 juta, tetapi belum tahu bisnis apa yang cocok dengan kondisi "
        "pasar di daerah saya.",
        city="lumajang",
    )
    assert (unnamed["city_id"], unnamed["city_source"], unnamed["budget_idr"]) == ("lumajang", "default", 100e6)


def test_city_direction_beats_order_and_unsupported_cities_are_reported():
    assert parse("Saya dari Surabaya tapi mau buka usaha di Malang, modal 40 juta")["city_id"] == "malang"
    jakarta = parse("modal 50 juta di Jakarta", city="malang")
    assert jakarta["unsupported_city"] == "Jakarta" and jakarta["city_source"] == "default"
    assert parse("dana 50 juta")["budget_idr"] == 50e6
    assert parse("usaha apa yang cocok?")["budget_idr"] is None


@pytest.mark.parametrize(
    ("text", "kind"),
    [
        ("Saya punya modal 30 juta, mau buka usaha dekat kampus di Malang", "campus"),
        ("Rp40M near a campus in Surabaya", "campus"),
        ("modal 30 juta dekat pasar", "market"),
        ("usaha sekitar perkantoran", "office"),
        ("deket RS", "hospital"),
        # A name after the word is one place, read by the area finder instead.
        ("dekat Pasar Atom", None),
        ("dekat stasiun Gubeng", None),
        ("modal 50 juta untuk usaha di Surabaya", None),
        ("saya mau dekat rumah", None),
    ],
)
def test_near_a_kind_of_place(text, kind):
    assert parse(text)["near_anchor_type"] == kind


def test_areas_come_from_the_named_city_only():
    near = parse("Rp30 juta di Lumajang, dekat Sukodono")
    assert near["area"]["name"] == "Sukodono" and near["area"]["kind"] == "kecamatan"
    # The city's own name is the city, not Kecamatan Lumajang, unless the text says kecamatan.
    assert parse("modal 30 juta di Lumajang")["area"] is None
    assert parse("modal 30 juta di kecamatan Lumajang", city="lumajang")["area"]["name"] == "Lumajang"
    # A town square on its own is the main square, not the village called Alun-Alun 25 km away.
    square = parse("dekat alun-alun Lumajang, modal 40 juta")["area"]
    assert square["kind"] == "landmark" and square["position"][1] == pytest.approx(-8.13, abs=0.02)
    # Everyday words that are also kelurahan names need a location word in front.
    assert parse("bareng teman buka bengkel di Malang, modal 60jt")["area"] is None
    assert parse("pengen jualan nasi padang di Lumajang modal 30 juta")["area"] is None
    # A Malang district named while the text is about Surabaya is not borrowed.
    assert parse("modal 50 juta di Surabaya dekat Lowokwaru")["area"] is None


def test_business_wishes_exclusions_and_find_mode():
    kuliner = parse("modal 80 juta, mau buka kuliner dekat Lowokwaru maks 3 km, bukan laundry", city="malang")
    assert set(kuliner["business_ids"]) == {"eatery", "coffee_shop", "bakery"}
    assert kuliner["excluded_business_ids"] == ["laundry"] and kuliner["max_distance_km"] == 3
    assert parse("buka cuci motor modal 30 juta")["business_ids"] == ["vehicle_wash"]  # not laundry
    find = parse("Di mana lokasi terbaik buka laundry di Surabaya? budget Rp75jt")
    assert find["business_ids"] == ["laundry"] and find["mode_hint"] == "find_location"


def test_profile_hints():
    hints = parse("pemula, sampingan, bisa masak, punya motor, ingin balik modal 2 tahun, modal 40 juta")
    profile = hints["profile"]
    assert profile["time"] == "part_time" and profile["risk"] == "low"
    assert profile["skills"] == ["cooking"] and profile["assets"] == ["owns_motorbike"]
    assert profile["payback_months"] == 24


def test_endpoint_returns_the_contract():
    client = TestClient(app)
    res = client.post("/agent/parse-intent", json={"text": "Rp30 juta di Lumajang, dekat Sukodono", "city": "malang"})
    assert res.status_code == 200
    body = res.json()
    assert body["city_id"] == "lumajang" and body["area"]["name"] == "Sukodono"
    assert client.post("/agent/parse-intent", json={"text": ""}).status_code == 422


def _recommend(city: str, budget: float, **extra) -> dict:
    region = get_regions()[city]
    req = AgentRunRequest(mode="recommend", city=city, budget_idr=budget, profile=UserProfile(), data_mode="live", **extra)

    async def drain() -> dict:
        return [ev async for ev in template.stream(Run(region, req, pacing_s=0))][-1]["data"]

    return asyncio.run(drain())


def test_preferred_and_excluded_types_shape_the_list():
    kuliner = _recommend("malang", 80e6, preferred_business_ids=["eatery", "coffee_shop", "bakery"])
    types = {r["business_id"] for r in kuliner["recommendations"]}
    assert types and types <= {"eatery", "coffee_shop", "bakery"}
    no_laundry = _recommend("lumajang", 100e6, excluded_business_ids=["laundry"])
    assert all(r["business_id"] != "laundry" for r in no_laundry["recommendations"])
    # A wish the budget cannot cover falls back to every affordable type instead of an empty list.
    too_dear = _recommend("surabaya", 20e6, preferred_business_ids=["building_supply"])
    assert too_dear["recommendations"]
