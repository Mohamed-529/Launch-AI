"""Classifier rules for Indian commercial POIs across Chennai, Bengaluru, Hyderabad, and Delhi."""

import pytest

from pipeline.classify_rules import Classifier
from pipeline.config import load_poi_mapping
from pipeline.steps.audit import chapman


@pytest.fixture(scope="module")
def clf() -> Classifier:
    return Classifier(load_poi_mapping())


@pytest.mark.parametrize(
    ("name", "category", "expected"),
    [
        ("FabClean Laundry Chennai", "laundromat", "laundry"),
        ("QuickWash Laundry Hub", "bank_or_credit_union", "laundry"),  # name rescues a wrong category
        ("Sri Balaji Mobile Repair", "convenience_store", "phone_counter"),  # name beats a generic category
        ("Sri Murugan Medical Store Adyar", "pharmacy", "pharmacy"),
        ("Madras Tiffin Centre", "indian_restaurant", "eatery"),  # via the taxonomy hierarchy
        ("Iyengar Bakery & Patisserie", "bakery", "bakery"),
        ("Sri Lakshmi Kirana & Provisions", "grocery_store", "grocery"),
        ("Student Xerox & Print Shop", "printing_service", "print_copy"),
        ("Bright Minds IIT-JEE Coaching", "tutoring_service", "tutoring"),
    ],
)
def test_overture_maps_to_business_type(clf, name, category, expected):
    hierarchy = ["food_and_drink", "restaurant", category] if category.endswith("_restaurant") else [category]
    assert clf.classify(name, overture_category=category, overture_hierarchy=hierarchy).business_id == expected


@pytest.mark.parametrize(
    ("name", "category"),
    [
        ("Apex Pharmaceuticals Pvt Ltd", "pharmacy"),  # manufacturer
        ("Commercial Laundry Machine Supplier", "laundry_service"),  # equipment supplier
        ("Metro Coffee Roaster Wholesale", "cafe"),  # B2B wholesaler
        ("Plot No 42 Anna Nagar", "cafe"),  # address label, not a shop
    ],
)
def test_noisy_categories_are_rejected(clf, name, category):
    assert clf.classify(name, overture_category=category, overture_hierarchy=[category]).business_id is None


def test_chains_become_substitutes(clf):
    result = clf.classify("Reliance Smart Point", overture_category="convenience_store")
    assert result.substitute == "minimarket_chain" and result.business_id is None
    assert clf.classify("Apollo Pharmacy Adyar", overture_category="pharmacy").substitute == "drugstore"
    assert clf.classify("Saravana Bhavan T. Nagar", overture_category="indian_restaurant").substitute == "fastfood_chain"


def test_chain_flag_inside_business_type(clf):
    result = clf.classify("Third Wave Coffee Indiranagar", overture_category="coffee_shop")
    assert result.business_id == "coffee_shop" and result.is_chain


def test_osm_hairdresser_is_resolved_by_name_or_left_ambiguous(clf):
    assert clf.classify("Classic Men's Salon", osm_tags={"shop": "hairdresser"}).business_id == "barbershop"
    assert clf.classify("Glow Beauty Parlour", osm_tags={"shop": "hairdresser"}).business_id == "beauty_salon"
    result = clf.classify("Star Studio", osm_tags={"shop": "hairdresser"})
    assert result.business_id is None and result.ambiguous == "hair"


def test_osm_barber_tag_combination(clf):
    tags = {"shop": "hairdresser", "hairdresser": "barber"}
    assert clf.classify("Gents Studio", osm_tags=tags).business_id == "barbershop"


def test_car_dealer_is_not_a_workshop(clf):
    result = clf.classify("Lanson Toyota Showroom Chennai", overture_category="automotive_repair")
    assert result.business_id is None and result.ambiguous == "vehicle_repair"
    assert clf.classify("Metro Car Care Workshop", overture_category="automotive_repair").business_id == "car_workshop"


def test_chapman_estimate():
    # 100 and 50 found, 25 in both: (101 × 51) / 26 − 1 ≈ 197 in total.
    assert round(chapman(100, 50, 25)) == 197
