"""Spatial block CV helpers on a synthetic H3 patch (no pipeline data needed)."""

import h3
import numpy as np
import pytest

from app.store import get_regions
from pipeline.steps.spatial_cv import block_folds, morans_i, neighbour_weights

CENTRE = h3.latlng_to_cell(-7.2575, 112.7521, 9)
CELLS = sorted(h3.grid_disk(CENTRE, 30))  # 2,791 cells, about 9 km across


def test_block_folds_keep_blocks_whole_and_balanced():
    folds, res, n_blocks = block_folds(CELLS, n_folds=5)
    blocks = [h3.cell_to_parent(c, res) for c in CELLS]
    by_block = {}
    for b, f in zip(blocks, folds, strict=True):
        by_block.setdefault(b, set()).add(int(f))
    assert all(len(fs) == 1 for fs in by_block.values())  # a block never straddles folds
    sizes = np.bincount(folds, minlength=5)
    assert sizes.min() > 0 and sizes.max() / sizes.min() < 2.5
    assert n_blocks >= 10


def test_morans_i_separates_clustered_from_random():
    w = neighbour_weights(CELLS)
    lat = np.array([h3.cell_to_latlng(c)[0] for c in CELLS])
    clustered = (lat - lat.mean()) * 1000  # a north-south gradient: strong positive autocorrelation
    noise = np.random.default_rng(1).normal(size=len(CELLS))
    i_c, p_c = morans_i(clustered, w, permutations=199)
    i_r, p_r = morans_i(noise, w, permutations=199)
    assert i_c > 0.8 and p_c <= 0.01
    assert abs(i_r) < 0.1 and p_r > 0.01


@pytest.mark.parametrize("region_id", list(get_regions()))
def test_methodology_reports_spatial_cv(region_id):
    cv = get_regions()[region_id].methodology.get("spatial_cv")
    if cv is None:
        pytest.skip("run the spatial_cv and export steps first")
    assert cv["status"] == "measured" and cv["folds"] == 5
    assert [s["key"] for s in cv["series"]] == ["model", "population", "activity", "random"]
    assert all(len(s["recall_pct"]) == len(cv["k_values"]) for s in cv["series"])
    assert len(cv["by_business"]) == len(get_regions()[region_id].business_types)
