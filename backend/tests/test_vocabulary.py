"""Configs stay consistent with the controlled vocabulary, and Indian campus labels group correctly."""

import pandas as pd
import pytest

from pipeline.steps.campuses import _alias_config, _resolve_keys, institution_key
from pipeline.validate import run_validation
from pipeline.vocabulary import canonical_driver, load_vocabulary, normalized_business_types


def test_configs_have_no_validation_errors():
    report = run_validation()
    assert report.errors == []


def test_driver_aliases_resolve_to_canonical_ids():
    assert canonical_driver("age_18_35") == "youth_share"
    assert canonical_driver("students_university") == "university_students"
    assert canonical_driver("residents") == "residents"
    assert canonical_driver("made_up_driver") is None


def test_every_business_type_has_a_sector_and_canonical_drivers():
    vocab = load_vocabulary()
    for bt in normalized_business_types():
        assert bt["sector"] in vocab["sectors"], bt["business_id"]
        assert bt["sector_group"] in vocab["sector_groups"]
        for driver in bt["drivers"]:
            assert driver["id"] in vocab["drivers"]
            assert driver["factor_group"] in vocab["factor_groups"]


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("IIT Madras", "indian institute of technology madras"),
        ("CEG Guindy", "anna university"),
        ("IISc Bangalore", "indian institute of science bengaluru"),
        ("IIIT Hyderabad", "international institute of information technology hyderabad"),
        ("DU North Campus", "university of delhi"),
        ("AIIMS Delhi", "all india institute of medical sciences new delhi"),
    ],
)
def test_institution_key(label, expected):
    aliases, _ = _alias_config()
    assert institution_key(label, aliases) == expected


def test_key_variants_merge_across_regions():
    keys = pd.Series(["anna university", "anna university chennai", "university of hyderabad"])
    resolved = _resolve_keys(keys, known=set())
    assert list(resolved) == ["anna university", "anna university", "university of hyderabad"]
