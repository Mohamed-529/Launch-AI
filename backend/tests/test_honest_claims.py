"""Claims the app makes about itself: where a number came from, how sure it is, and what it cannot score."""

from __future__ import annotations

import pytest

from app import engine, plan
from app.agent import orchestrator, tools, verifier
from app.agent.intent import USD_INR_RATE, detect_language, normalize, parse_intent, parse_money
from app.schemas import UserProfile
from app.store import get_regions
from pipeline.config import load_business_types
from pipeline.steps.export import _confidence, type_confidence

BASE = {"monthly_rent_inr": 30_000.0, "avg_ticket_inr": 200.0, "gross_margin_pct": 25.0, "payback_months": 18}


# ------------------------------------------------------------------ confidence
def test_a_busy_street_is_not_high_confidence_for_a_badly_mapped_business_type():
    well_mapped = {"existing": 3, "mapping_density": 20.0}
    unknown = type_confidence({"status": "ready", "merged_core": 248, "est_completeness_pct": None}, "Barbershop")
    assert unknown[0] == "medium" and "248" in unknown[1]
    assert _confidence(well_mapped, "dispersed", "Barbershop", unknown)[0] == "medium"
    measured = type_confidence({"status": "ready", "merged_core": 734, "est_completeness_pct": 52.7}, "Bakery")
    assert _confidence(well_mapped, "dispersed", "Bakery", measured)[0] == "high"
    # A well-mapped type cannot rescue a thinly mapped area.
    assert _confidence({"existing": 3, "mapping_density": 0.5}, "dispersed", "Bakery", measured)[0] == "low"
    assert type_confidence({"status": "limited", "merged_core": 79}, "Print & copy")[0] == "low"
    assert type_confidence(None, "Gym")[0] == "low"


@pytest.mark.parametrize("region_id", ["chennai", "bengaluru"])
def test_high_confidence_is_the_exception_not_the_label_on_everything(region_id):
    region = get_regions()[region_id]
    levels = [level for frame in region.scores.values() for level in frame.loc[frame["eligible"], "confidence_level"]]
    assert levels.count("high") / len(levels) < 0.35


def test_readiness_uses_the_strict_test():
    metrics = {rid: r.readiness["metrics"] for rid, r in get_regions().items()}
    for region_id in ("chennai", "bengaluru"):
        assert metrics[region_id]["spatial_cv_lift_vs_population"] >= 1.05
        assert get_regions()[region_id].is_ready


# ------------------------------------------------------------------ provenance
def test_a_rent_the_model_made_up_is_dropped():
    args = {"business_id": "laundry", "monthly_rent_inr": 45_000, "gross_margin_pct": 40}
    kept, dropped = tools.stated_overrides(args, ["Make a business plan for #1"], BASE, {})
    assert kept == {"business_id": "laundry"}
    assert dropped == ["monthly_rent_inr", "gross_margin_pct"]


@pytest.mark.parametrize(
    ("said", "args"),
    [
        ("What if rent is ₹60k a month?", {"monthly_rent_inr": 60_000}),
        ("Stress-test: rent +30%", {"monthly_rent_inr": 39_000}),
        ("double the rent", {"monthly_rent_inr": 60_000}),
        ("price ₹250, margin 40%", {"avg_ticket_inr": 250, "gross_margin_pct": 40}),
        ("payback in 2 years", {"payback_months": 24}),
    ],
)
def test_values_the_person_stated_are_kept(said, args):
    kept, dropped = tools.stated_overrides(args, [said], BASE, {})
    assert kept == args and dropped == []


def test_slider_values_count_as_stated_and_repeated_defaults_do_not():
    kept, _ = tools.stated_overrides({"monthly_rent_inr": 72_500}, ["plan?"], BASE, {"monthly_rent_inr": 72_500})
    assert kept == {"monthly_rent_inr": 72_500}
    kept, dropped = tools.stated_overrides({"monthly_rent_inr": 30_000}, ["plan?"], BASE, {})
    assert kept == {} and dropped == []


# ------------------------------------------------------------------ verifier
@pytest.mark.parametrize(
    "text",
    [
        "You will earn ₹5 lakh every month.",
        "Revenue will grow 68% a year.",
        "Profit is guaranteed at this location.",
        "Sales will increase 20% per year.",
    ],
)
def test_promises_are_rejected_even_when_the_number_matches(text):
    assert verifier.forecast_claims(text)


@pytest.mark.parametrize(
    "text",
    [
        "If you reach 17 customers a day, operating profit is ₹28,000 a month.",
        "Payback is not guaranteed; you will need 17 customers a day.",
        "This is a simulation, not a guaranteed outcome.",
    ],
)
def test_conditional_wording_passes(text):
    assert verifier.forecast_claims(text) == []


def test_no_unmatched_number_is_shown():
    assert orchestrator.MAX_FLAGGED_AFTER_RETRY == 0


# ------------------------------------------------------------------ plan, permits, fit
def test_plan_has_no_roi_and_base_is_the_payback_target():
    region = get_regions()["chennai"]
    cell = region.scores["laundry"]["feasibility"].idxmax()
    item = engine.build_item(region, "laundry", cell, 1_000_000, UserProfile())
    out = plan.business_plan(region, item, 1_000_000, UserProfile())
    assert all("annual_roi_pct" not in row for row in out["scenarios"])
    base = next(r for r in out["scenarios"] if r["id"] == "base")
    assert base["customers_per_day"] == out["break_even"]["payback_customers_per_day"]
    assert "user" not in out["assumptions_meta"].values()


def test_scored_types_carry_checked_nic_2008_codes():
    scoped = {b["id"]: b["nic"] for b in load_business_types() if b.get("in_hackathon_scope")}
    assert all(k["status"] == "verified" for k in scoped.values())
    assert scoped["laundry"]["code"] == "96010"
    assert scoped["moto_repair"]["code"] == "45403"
    assert scoped["pharmacy"]["code"] == "47721"


def test_a_conditional_fit_only_drops_when_the_person_described_themselves():
    good = engine.fit_rank({"level": "good_fit", "basis": "budget", "reasons": []})
    assert engine.fit_rank({"level": "conditional_fit", "basis": "budget"}) == good
    assert good < engine.fit_rank({"level": "conditional_fit", "basis": "profile"})
    assert engine.fit_rank({"level": "conditional_fit", "basis": "profile"}) < engine.fit_rank({"level": "low_fit"})


def test_a_cook_sees_food_first_then_trades_anyone_can_run_then_skilled_ones():
    region = get_regions()["bengaluru"]
    cook = UserProfile(skills=["cooking"])

    def rank(business_id):
        return engine.fit_rank(engine.user_fit(region.business_types[business_id], cook, 1_500_000))

    assert rank("eatery") < rank("laundry") < rank("phone_counter")


# ------------------------------------------------------------------ intent
@pytest.mark.parametrize(
    ("text", "type_id", "covered_by"),
    [
        ("I want to open a dental clinic in Chennai with ₹25 lakh", "medical_clinic", None),
        ("PG hostel in Bengaluru with ₹50 lakh", "pg_hostel", None),
        ("gaming lounge ₹15 lakh bengaluru", "gaming_lounge", None),
        ("car workshop ₹20 lakh in chennai", "car_workshop", None),
        ("open a clothing boutique with ₹12 lakh in chennai", "clothing_shop", None),
    ],
)
def test_a_business_without_scores_is_named_not_ignored(text, type_id, covered_by):
    out = parse_intent(text, get_regions(), "chennai")
    assert out["unscored_business"]["business_type_id"] == type_id
    assert out["unscored_business"]["covered_by"] == covered_by
    assert out["business_ids"] == ([covered_by] if covered_by else [])


@pytest.mark.parametrize(
    "text",
    [
        "budget ₹10 lakh laundry near clinic in bengaluru",
        "which business fits near a hotel in chennai with ₹10 lakh",
        "not a pg hostel, budget ₹10 lakh in bengaluru",
        "I have ₹15L — which business suits Bengaluru for the long term?",
        "cafe ₹12 lakh chennai",
    ],
)
def test_landmarks_exclusions_and_scored_types_are_not_reported(text):
    assert parse_intent(text, get_regions(), "chennai")["unscored_business"] is None


@pytest.mark.parametrize(
    ("text", "usd"),
    [("I have $3000", 3000), ("US$5k in Bengaluru", 5000), ("5 thousand dollars", 5000), ("3,000 USD budget", 3000)],
)
def test_dollar_budgets_are_converted(text, usd):
    assert parse_money(normalize(text))["budget_inr"] == pytest.approx(usd * USD_INR_RATE)


def test_language_is_english():
    assert detect_language(normalize("I want to open a dental clinic in Chennai")) == "en"
    assert detect_language(normalize("laundry bengaluru")) == "en"
