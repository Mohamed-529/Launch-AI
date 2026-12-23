"""Peer spread (S18): quartiles of the comparable areas behind Expected, on a hand-checkable frame."""

import numpy as np
import pandas as pd
import pytest

from pipeline.steps.export import peer_spread


def test_quartiles_and_count_of_peers_with_more():
    s = pd.DataFrame(
        {
            "h3_index": ["a", "b", "c", "d", "e"],
            "existing": [0.0, 2.0, 4.0, 6.0, 8.0],
            "peers": [["b", "c", "d", "e"], ["a", "c"], ["a"], [], ["a", "b", "c", "d"]],
        }
    )
    out = peer_spread(s)
    # a: peers 2, 4, 6, 8 → quartiles 3.5 / 5 / 6.5, all four have more than 0
    assert out.loc[0, ["peer_q25", "peer_median", "peer_q75"]].tolist() == pytest.approx([3.5, 5.0, 6.5])
    assert out.loc[0, "peers_with_more"] == 4
    # b (2 here): peers 0 and 4 → one has more
    assert out.loc[1, "peers_with_more"] == 1
    # e (8 here): peers 0, 2, 4, 6 → none has more
    assert out.loc[4, "peers_with_more"] == 0
    # d has no peers: NaN, never a fake 0
    assert np.isnan(out.loc[3, "peer_median"]) and np.isnan(out.loc[3, "peers_with_more"])
