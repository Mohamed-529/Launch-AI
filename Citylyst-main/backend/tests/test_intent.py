"""Free-text intent: people write natural English sentences, not just '₹10L in Chennai'.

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


def parse(text: str, city: str = "chennai") -> dict:
    return parse_intent(text, get_regions(), city)


@pytest.mark.parametrize(
    ("text", "budget"),
    [
        ("budget 10 lakh", 1_000_000),
        ("₹10L in Chennai", 1_000_000),
        ("budget ₹15,00,000", 1_500_000),
        ("capital 25 lakhs", 2_500_000),
        ("around 1.5 crore", 15_000_000),
        ("₹2 cr budget", 20_000_000),
        ("I have 12 lakh rupees", 1_200_000),
        ("capital ₹500k", 500_000),
    ],
)
def test_budget_amounts_in_digits_and_words(text, budget):
    assert parse_money(normalize(text))["budget_inr"] == pytest.approx(budget)


def test_income_rent_and_ranges_are_not_the_budget():
    money = parse_money(normalize("budget 15 lakh, rent 35k per month, target income 1.2 lakh per month"))
    assert money["budget_inr"] == 1_500_000
    assert money["rent_inr"] == 35_000
    assert money["income_inr"] == 120_000
    ranged = parse_money(normalize("budget 8-12 lakh"))
    assert ranged["budget_inr"] == 1_200_000 and ranged["budget_range"] == (800_000, 1_200_000)
    # Distances and durations are not money.
    assert money_mentions(normalize("max 3 km, payback 12 months")) == []


def test_monthly_rent_and_income_parsing():
    money = parse_money(normalize("Set capital to ₹12L and rent ₹40k a month"))
    assert money["budget_inr"] == 1_200_000
    assert money["rent_inr"] == 40_000
    assert parse_money(normalize("rent ₹35k per month"))["rent_inr"] == 35_000
    assert parse_money(normalize("target income ₹80k a month"))["income_inr"] == 80_000
    assert parse_money(normalize("capital 1.5 crore"))["budget_inr"] == 15_000_000


def test_representative_founder_prompts():
    hyderabad = parse("I have ₹10 lakh, what business should I open in Hyderabad?")
    assert (hyderabad["city_id"], hyderabad["city_source"], hyderabad["budget_inr"]) == ("hyderabad", "text", 1_000_000)
    assert hyderabad["mode_hint"] == "recommend"

    bengaluru = parse("I live in Bengaluru and have around ₹15 lakh. Which business fits for the long term?")
    assert (bengaluru["city_id"], bengaluru["budget_inr"]) == ("bengaluru", 1_500_000)
    assert "long_term" in bengaluru["goals"] and bengaluru["profile"]["risk"] == "low"

    unnamed = parse(
        "I want to start a business with ₹20 lakh capital, but I am not sure what fits local market demand.",
        city="hyderabad",
    )
    assert (unnamed["city_id"], unnamed["city_source"], unnamed["budget_inr"]) == ("hyderabad", "default", 2_000_000)


def test_city_direction_beats_order_and_unsupported_cities_are_reported():
    assert parse("I am from Chennai but want to open in Bengaluru, budget ₹12 lakh")["city_id"] == "bengaluru"
    pune = parse("budget ₹10 lakh in Pune", city="bengaluru")
    assert pune["unsupported_city"] == "Pune" and pune["city_source"] == "default"
    assert parse("budget ₹10 lakh")["budget_inr"] == 1_000_000
    assert parse("which business fits best?")["budget_inr"] is None


@pytest.mark.parametrize(
    ("text", "kind"),
    [
        ("I have ₹10 lakh, want to open near a campus in Bengaluru", "campus"),
        ("₹12L near a college in Chennai", "campus"),
        ("budget ₹10 lakh near market", "market"),
        ("business near offices", "office"),
        ("near a hospital", "hospital"),
        ("budget ₹15 lakh for business in Chennai", None),
        ("I want something near home", None),
    ],
)
def test_near_a_kind_of_place(text, kind):
    assert parse(text)["near_anchor_type"] == kind


def test_areas_come_from_the_named_city_only():
    # A Bengaluru neighbourhood named while asking about Chennai is not borrowed.
    assert parse("budget ₹15 lakh in Chennai near Indiranagar")["area"] is None
    assert parse("budget ₹15 lakh in Hyderabad")["area"] is None


def test_business_wishes_exclusions_and_find_mode():
    food = parse("budget ₹18 lakh, want to open food business near Indiranagar max 3 km, not laundry", city="bengaluru")
    assert set(food["business_ids"]) == {"eatery", "coffee_shop", "bakery"}
    assert food["excluded_business_ids"] == ["laundry"] and food["max_distance_km"] == 3
    assert parse("open a car wash budget ₹10 lakh")["business_ids"] == ["vehicle_wash"]
    find = parse("Where is the best location to open a laundry in Chennai? budget ₹10L")
    assert find["business_ids"] == ["laundry"] and find["mode_hint"] == "find_location"


def test_profile_hints():
    hints = parse("first-time founder, part-time, cooking skills, owns bike, payback 2 years, budget ₹10 lakh")
    profile = hints["profile"]
    assert profile["time"] == "part_time" and profile["risk"] == "low"
    assert profile["skills"] == ["cooking"] and profile["assets"] == ["owns_motorbike"]
    assert profile["payback_months"] == 24


def test_endpoint_returns_the_contract():
    client = TestClient(app)
    res = client.post("/agent/parse-intent", json={"text": "₹12 lakh in Hyderabad", "city": "bengaluru"})
    assert res.status_code == 200
    body = res.json()
    assert body["city_id"] == "hyderabad"
    assert client.post("/agent/parse-intent", json={"text": ""}).status_code == 422


def _recommend(city: str, budget: float, **extra) -> dict:
    region = get_regions()[city]
    req = AgentRunRequest(mode="recommend", city=city, budget_inr=budget, profile=UserProfile(), data_mode="live", **extra)

    async def drain() -> dict:
        return [ev async for ev in template.stream(Run(region, req, pacing_s=0))][-1]["data"]

    return asyncio.run(drain())


def test_preferred_and_excluded_types_shape_the_list():
    food = _recommend("bengaluru", 2_000_000, preferred_business_ids=["eatery", "coffee_shop", "bakery"])
    types = {r["business_id"] for r in food["recommendations"]}
    assert types and types <= {"eatery", "coffee_shop", "bakery"}
    no_laundry = _recommend("hyderabad", 2_000_000, excluded_business_ids=["laundry"])
    assert all(r["business_id"] != "laundry" for r in no_laundry["recommendations"])
    # A wish the budget cannot cover falls back to every affordable type instead of an empty list.
    too_dear = _recommend("chennai", 500_000, preferred_business_ids=["building_supply"])
    assert too_dear["recommendations"]
