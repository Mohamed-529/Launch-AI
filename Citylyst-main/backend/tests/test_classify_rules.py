"""Classifier rules, using real misclassifications found in the Surabaya Phase 0 audit."""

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
        ("Rumah Laundry Surabaya", "laundromat", "laundry"),
        ("KENZO LAUNDRY.net", "bank_or_credit_union", "laundry"),  # name rescues a wrong category
        ("Sewu Cell", "convenience_store", "phone_counter"),  # name beats a generic category
        ("Kos kosan Bu ricat", "hostel", "kos"),
        ("Rental PS GAMEHUB Surabaya", "arcade", "rental_ps"),
        ("Depot Air Isi Ulang Sumi", "b2b_water_treatment_service", "refill_water"),
        ("Pusat Oleh-oleh Bu Rudy", "souvenir_store", "souvenir"),
        ("Apotek Kimia Farma 45 Darmo", "pharmacy", "pharmacy"),
        ("Soto Ayam Lebak", "indonesian_restaurant", "eatery"),  # via the taxonomy hierarchy
        ("Penitipan Anak Banafsha Daycare", "day_care_preschool", "daycare"),
    ],
)
def test_overture_maps_to_business_type(clf, name, category, expected):
    hierarchy = ["food_and_drink", "restaurant", category] if category.endswith("_restaurant") else [category]
    assert clf.classify(name, overture_category=category, overture_hierarchy=hierarchy).business_id == expected


@pytest.mark.parametrize(
    ("name", "category"),
    [
        ("Satuan Lintas Laut Militer ARMATIM", "arcade"),  # noisy category, no gaming words
        ("TK Aisyiyah Bustanul Athfal 1", "day_care_preschool"),  # kindergarten, not daycare
        ("Putra Laut Perkasa PT", "shipping_center"),  # B2B freight, not a drop-off agent
        ("Oleh oleh Haji Umroh Souvenir", "souvenir_store"),  # hajj gifts, a different market
        ("PT. Otto Pharmaceutical Industri", "pharmacy"),  # manufacturer
        ("GOR Futsal Cak Rukun", "gym"),
    ],
)
def test_noisy_categories_are_rejected(clf, name, category):
    assert clf.classify(name, overture_category=category, overture_hierarchy=[category]).business_id is None


def test_chains_become_substitutes(clf):
    result = clf.classify("Indomaret Point", overture_category="convenience_store")
    assert result.substitute == "minimarket_chain" and result.business_id is None
    assert clf.classify("Toko Obat Ban Tjie Tong", overture_category="pharmacy").substitute == "drugstore"
    assert clf.classify("Mie Gacoan Manyar", overture_category="noodles_restaurant").substitute == "fastfood_chain"


def test_chain_flag_inside_business_type(clf):
    result = clf.classify("Apotek K-24 Lidah Kulon", overture_category="pharmacy")
    assert result.business_id == "pharmacy" and result.is_chain


def test_osm_hairdresser_is_resolved_by_name_or_left_ambiguous(clf):
    assert clf.classify("Pangkas Rambut Mandiri", osm_tags={"shop": "hairdresser"}).business_id == "barbershop"
    assert clf.classify("Salon Ayu", osm_tags={"shop": "hairdresser"}).business_id == "beauty_salon"
    result = clf.classify("Mawar", osm_tags={"shop": "hairdresser"})
    assert result.business_id is None and result.ambiguous == "hair"


def test_osm_barber_tag_combination(clf):
    tags = {"shop": "hairdresser", "hairdresser": "barber"}
    assert clf.classify("Mbois", osm_tags=tags).business_id == "barbershop"


def test_car_dealer_is_not_a_workshop(clf):
    result = clf.classify("Hoiron Toyota Gresik", overture_category="automotive_repair")
    assert result.business_id is None and result.ambiguous == "vehicle_repair"
    assert clf.classify("Bengkel Mobil Pak Tris", overture_category="automotive_repair").business_id == "car_workshop"


def test_depot_means_eatery_unless_it_sells_water(clf):
    assert clf.classify("Depot Bu Rudy").business_id == "eatery"
    assert clf.classify("Depot Air Minum Biru").business_id == "refill_water"


def test_kos_for_sale_is_not_a_kos(clf):
    assert clf.classify("Rumah Kost Dijual Ketintang").business_id is None


def test_chapman_estimate():
    # 100 and 50 found, 25 in both: (101 × 51) / 26 − 1 ≈ 197 in total.
    assert round(chapman(100, 50, 25)) == 197
