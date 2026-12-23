"""H3 helpers: catchment rings as sparse matrices, ring size from a catchment radius."""

from __future__ import annotations

from collections.abc import Sequence

import h3
import numpy as np
from scipy import sparse

# Centre-to-centre spacing of neighbouring H3 res-9 cells is about 300 m (edge ≈ 174 m).
RES9_SPACING_M = 300.0


def ring_for_radius(radius_m: float | None) -> int:
    """H3 ring k whose disk best approximates a catchment radius: 500 m → 1, 800 m → 2, 1 km → 3."""
    if not radius_m:
        return 2
    return max(1, int(round((radius_m - 150) / RES9_SPACING_M)))


def disk_size(k: int) -> int:
    return 3 * k * (k + 1) + 1


def disk_matrix(cells: Sequence[str], k: int) -> tuple[sparse.csr_matrix, np.ndarray]:
    """A[i, j] = 1 when cell j is within k rings of cell i (both in `cells`), plus disk completeness per row."""
    index = {c: i for i, c in enumerate(cells)}
    rows, cols = [], []
    complete = np.zeros(len(cells), dtype=bool)
    full = disk_size(k)
    for i, cell in enumerate(cells):
        members = [index[n] for n in h3.grid_disk(cell, k) if n in index]
        rows.extend([i] * len(members))
        cols.extend(members)
        complete[i] = len(members) == full
    data = np.ones(len(rows), dtype=np.float64)
    return sparse.csr_matrix((data, (rows, cols)), shape=(len(cells), len(cells))), complete
