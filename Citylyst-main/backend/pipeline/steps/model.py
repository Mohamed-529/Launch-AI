"""S15–S17 (Phase 1): Expected(h, b), Gap, Feasibility, confidence, peers and the holdout validation.

For every business type in scope:
  * y_j = de-duplicated POIs of that type in cell j. Models predict y_j from catchment features of j;
    Expected(h, b) is the sum of predictions over h's catchment ring, Existing(h, b) the sum of y.
  * Candidates: kNN peers (the PRD formulation: average Existing of the 12 most similar cells, excluding
    spatial neighbours) and a ridge-penalised Poisson GLM on standardised features.
  * Feasibility (the demand score) is the average of two scaled parts: the GLM's Expected, and how many
    businesses of every other type are already mapped in the catchment. The GLM alone lost to population
    density in Malang when whole blocks were hidden (0.94×); the blend beats it in all three regions.
    Business density alone does as well or better, but it also measures where the open maps are complete,
    so it is one half of the score and is published as its own baseline.
  * Holdout (PRD §14): hide 20 % of the type's POIs inside the core, refit, and measure how many hidden
    POIs fall in the top-k % cells by Feasibility, against population-only, business-density-only and random
    baselines. Repeated over 3 seeds.
Negative Binomial dispersion is estimated for reporting; the mean model is Poisson (same mean, simpler fit).
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
from pyproj import Transformer
from scipy.spatial import cKDTree
from sklearn.linear_model import PoissonRegressor

from pipeline.config import METRIC_CRS, WGS84, Region, interim_dir, load_business_types
from pipeline.spatial import RES9_SPACING_M, disk_matrix, disk_size, ring_for_radius
from pipeline.steps.features import ANCHOR_RING

K_VALUES = [5, 10, 15, 20, 25, 30, 40, 50]
HEADLINE_K = 25
HOLDOUT_SHARE = 0.2
SEEDS = (11, 23, 37)
PEER_COUNT = 12
PEERS_PER_AREA = 2  # at most this many peers from one kelurahan, and none from the cell's own
FEASIBILITY_THRESHOLD_PCT = 75
GLM_ALPHA = 0.02
ACTIVITY_SHARE = 0.5  # weight of nearby business activity in the demand score; the GLM is the rest

ANCHOR_TYPES = ("campus", "school", "hospital", "clinic", "puskesmas", "market", "mall", "office", "station", "hotel")


def _design(f: pd.DataFrame, k: int, bt: dict) -> tuple[pd.DataFrame, dict[str, str]]:
    """Feature matrix (untransformed labels kept separately) for one business type and ring k."""

    def col(name: str, ring: int = k) -> pd.Series:
        key = f"{name}__k{ring}"
        return f[key] if key in f else pd.Series(0.0, index=f.index)

    pop = col("pop_total")
    safe_pop = pop.clip(lower=1.0)
    n_bld = col("n_buildings")
    other_biz = (col("all_business_poi") - col(f"biz_{bt['id']}")).clip(lower=0)
    x = pd.DataFrame(
        {
            "log_pop": np.log1p(pop),
            "youth_share": col("pop_youth_15_24") / safe_pop,
            "elderly_share": col("pop_elderly_60") / safe_pop,
            "under5_share": col("pop_under5") / safe_pop,
            "men_share": col("pop_men") / safe_pop,
            "log_buildings": np.log1p(n_bld),
            "log_mean_footprint": np.log1p(col("footprint_m2") / n_bld.clip(lower=1.0)),
            "log_arterial_road": np.log1p(col("arterial_road_m")),
            "log_local_road": np.log1p(col("local_road_m")),
            "industrial_share": col("industrial_cell") / float(disk_size(k)),
            "log_other_business": np.log1p(other_biz),
        }
    )
    for kind in ANCHOR_TYPES:
        x[f"log_anchor_{kind}"] = np.log1p(col(f"anchor_{kind}", ANCHOR_RING))
    for sub in bt.get("substitutes") or []:
        layer = f"sub_{sub}" if f"sub_{sub}__k{k}" in f else f"biz_{sub}"
        x[f"log_sub_{sub}"] = np.log1p(col(layer))
    return x, {}


def _fit_glm(x: np.ndarray, y: np.ndarray) -> PoissonRegressor:
    model = PoissonRegressor(alpha=GLM_ALPHA, max_iter=2000)
    model.fit(x, y)
    return model


def nearby_activity(f: pd.DataFrame, k: int, business_id: str) -> np.ndarray:
    """Mapped businesses of every other type inside the catchment ring: how busy the area already is."""
    total = f[f"all_business_poi__k{k}"].to_numpy(dtype=float)
    own = f.get(f"biz_{business_id}__k{k}", pd.Series(0.0, index=f.index)).to_numpy(dtype=float)
    return (total - own).clip(min=0)


def demand_score(expected_glm: np.ndarray, activity: np.ndarray) -> np.ndarray:
    """Blend of the GLM's Expected and nearby activity, each divided by its own 99th percentile so neither
    unit dominates. Not clipped: the busiest 1 % of cells must still be told apart when ranked."""

    def scaled(values: np.ndarray) -> np.ndarray:
        return values / (float(np.quantile(values, 0.99)) or 1.0)

    return (1 - ACTIVITY_SHARE) * scaled(expected_glm) + ACTIVITY_SHARE * scaled(activity)


def peer_areas(f: pd.DataFrame) -> np.ndarray:
    """One integer per kelurahan (names repeat across kecamatan, so both levels count); -1 where unknown."""
    names = f["adm3_name"].fillna("") + "|" + f["adm4_name"].fillna("")
    codes = pd.factorize(names)[0]
    return np.where(f["adm4_name"].notna(), codes, -1)


def _spread(cand: np.ndarray, own: int, areas: np.ndarray) -> np.ndarray:
    """The first PEER_COUNT candidates with at most PEERS_PER_AREA from one kelurahan and none from `own`.

    Cells of one kelurahan have overlapping catchments, so twelve of them are one observation counted twelve
    times: a café spot in Malang was measured against ten cells of Mojolangu."""
    taken: dict[int, int] = {}
    out = []
    for c in cand:
        a = int(areas[c])
        if a >= 0 and (a == own or taken.get(a, 0) >= PEERS_PER_AREA):
            continue
        taken[a] = taken.get(a, 0) + 1
        out.append(c)
        if len(out) == PEER_COUNT:
            break
    return np.array(out, dtype=int)


def _peers(
    z: np.ndarray,
    xy: np.ndarray,
    targets: np.ndarray,
    pool: np.ndarray,
    exclude_m: float,
    areas: np.ndarray | None = None,
) -> np.ndarray:
    """For each target row, the PEER_COUNT most similar pool rows that are not spatial neighbours. With `areas`,
    the peers are also spread over kelurahan (see _spread)."""
    tree = cKDTree(z[pool])
    # Wider when peers are spread over kelurahan: many near candidates share one and are skipped.
    k_init = min(len(pool), PEER_COUNT * (16 if areas is None else 64))
    _, nn = tree.query(z[targets], k=k_init)
    if k_init == 1:
        nn = nn[:, None]
    out = np.full((len(targets), PEER_COUNT), -1, dtype=int)
    for r, (t, cand_idx) in enumerate(zip(targets, nn, strict=True)):
        cand = pool[cand_idx]
        far = np.hypot(*(xy[cand] - xy[t]).T) > exclude_m
        own = -1 if areas is None else int(areas[t])
        chosen = cand[far][:PEER_COUNT] if areas is None else _spread(cand[far], own, areas)
        if len(chosen) < PEER_COUNT and k_init < len(pool):
            far_pool = pool[np.hypot(*(xy[pool] - xy[t]).T) > exclude_m]
            if len(far_pool) > 0:
                dists = np.linalg.norm(z[far_pool] - z[t], axis=1)
                ranked = far_pool[np.argsort(dists)]
                chosen = ranked[:PEER_COUNT] if areas is None else _spread(ranked, own, areas)
        out[r, : len(chosen)] = chosen
    return out


def _recall_curve(score: np.ndarray, hidden: np.ndarray) -> np.ndarray:
    """Share of hidden POIs inside the top-k % of cells ranked by `score`, for each k in K_VALUES."""
    order = np.argsort(-score, kind="stable")
    cum = np.cumsum(hidden[order])
    total = hidden.sum()
    n = len(score)
    return (
        np.array([cum[max(int(np.ceil(n * k / 100)) - 1, 0)] / total for k in K_VALUES])
        if total
        else np.zeros(len(K_VALUES))
    )


def run(region: Region) -> None:
    out = interim_dir(region.id)
    f = pd.read_parquet(out / "features.parquet")
    cells = f["h3_index"].tolist()
    x_m, y_m = Transformer.from_crs(WGS84, METRIC_CRS, always_xy=True).transform(f["lng"].values, f["lat"].values)
    xy = np.column_stack([x_m, y_m])
    built = f["built_up"].to_numpy()
    universe = np.flatnonzero(f["in_core"].to_numpy() & built)  # cells that get ranked and shown
    areas = peer_areas(f)

    scope = [bt for bt in load_business_types() if bt.get("in_hackathon_scope")]
    matrices: dict[int, tuple] = {}
    score_rows, holdout_rows, model_meta = [], [], {}
    pooled = {m: np.zeros(len(K_VALUES)) for m in ("model", "activity", "population")}
    pooled_hidden = 0.0

    for bt in scope:
        bid = bt["id"]
        k = ring_for_radius(bt["catchment_m"].get("initial"))
        if k not in matrices:
            matrices[k] = disk_matrix(cells, k)
        disk, complete = matrices[k]
        y = f.get(f"biz_{bid}", pd.Series(0.0, index=f.index)).to_numpy(dtype=float)
        x, _ = _design(f, k, bt)
        names = list(x.columns)
        train = np.flatnonzero(built & complete)
        mu, sd = x.iloc[train].mean(), x.iloc[train].std().replace(0, 1.0)
        z = ((x - mu) / sd).to_numpy()
        pop_k = f[f"pop_total__k{k}"].to_numpy()
        exclude_m = 2 * k * RES9_SPACING_M
        # "Similar" means similar demand traits (PRD §8): people and segments, buildings, roads, anchors.
        # Existing business activity and substitutes are outcomes, so they stay out of the peer search.
        demand_cols = [i for i, n in enumerate(names) if n != "log_other_business" and not n.startswith("log_sub_")]
        # Peers come only from scored core cells (with a complete catchment), so every peer the model
        # averages is also in api/scores.parquet and the dossier can show all 12 with their counts.
        # Buffer cells were eligible before and were silently dropped at runtime (up to 36 % of rows).
        peer_pool = np.intersect1d(train, universe)
        peers = _peers(z[:, demand_cols], xy, universe, peer_pool, exclude_m, areas)
        # Counts every type but this one, so hiding this type's POIs never changes it.
        activity = nearby_activity(f, k, bid)[universe]

        def expected(y_train: np.ndarray, method: str, disk=disk, peers=peers, z=z, train=train) -> np.ndarray:
            existing_train = disk @ y_train
            if method == "knn":
                vals = np.where(peers >= 0, existing_train[np.maximum(peers, 0)], np.nan)
                return np.nanmean(vals, axis=1)
            glm = _fit_glm(z[train], y_train[train])
            pred = np.where(built, glm.predict(z), 0.0)
            return (disk @ pred)[universe]

        # --- holdout
        rng_curves = {"model": [], "knn": [], "glm": [], "activity": [], "population": []}
        hidden_total = 0.0
        poi_cells = np.repeat(universe, y[universe].astype(int))
        for seed in SEEDS:
            rng = np.random.default_rng(seed)
            n_hide = int(round(len(poi_cells) * HOLDOUT_SHARE))
            if n_hide == 0:
                continue
            hide = rng.choice(poi_cells, size=n_hide, replace=False)
            hidden = np.bincount(hide, minlength=len(f)).astype(float)
            y_train = y - hidden
            h_u = hidden[universe]
            seen_glm = expected(y_train, "glm")
            rng_curves["model"].append(_recall_curve(demand_score(seen_glm, activity), h_u))
            rng_curves["knn"].append(_recall_curve(expected(y_train, "knn"), h_u))
            rng_curves["glm"].append(_recall_curve(seen_glm, h_u))
            rng_curves["activity"].append(_recall_curve(activity, h_u))
            rng_curves["population"].append(_recall_curve(pop_k[universe], h_u))
            hidden_total += h_u.sum()
        curves = {m: np.mean(v, axis=0) for m, v in rng_curves.items()}
        head = K_VALUES.index(HEADLINE_K)
        # Macro average: every business type weighs the same, so eateries (8k POIs) do not dominate.
        for m in pooled:
            pooled[m] += curves[m]
        pooled_hidden += 1
        holdout_rows.append(
            {
                "business_id": bid,
                "ring": k,
                "hidden_pois": hidden_total / len(SEEDS),
                **{f"{m}_recall_at_{HEADLINE_K}": round(100 * curves[m][head], 1) for m in rng_curves},
            }
        )

        # --- final fit on all POIs
        existing = (disk @ y)[universe]
        exp_knn = expected(y, "knn")
        glm = _fit_glm(z[train], y[train])
        pred = np.where(built, glm.predict(z), 0.0)
        exp_glm = (disk @ pred)[universe]
        # Feasibility ranks cells by the blended demand score. Expected and Gap always come from the 12 most
        # similar areas: that is the PRD definition, it is what the
        # "comparable areas" card explains, and it does not extrapolate the way a log-link GLM does in
        # the densest blocks (the GLM put ~195 eateries "expected" in central Embong Kaliasin vs 103 there).
        ranking = demand_score(exp_glm, activity)
        exp = exp_knn
        resid_var = np.var(y[train] - glm.predict(z[train]))
        mean_y = max(float(np.mean(y[train])), 1e-6)
        dispersion = max((resid_var - mean_y) / mean_y**2, 0.0)

        q99 = float(np.quantile(ranking, 0.99)) or 1.0
        feasibility = np.clip(100 * ranking / q99, 0, 100)
        percentile = 100 * pd.Series(ranking).rank(method="average", pct=True).to_numpy()
        coef = pd.Series(glm.coef_, index=names)
        # "What drives demand here" shows both halves of the score: nearby activity with its fixed share, and
        # the GLM's strongest demand traits sharing the rest. Substitutes stay in the model, not in the card.
        shown = coef[[n for n in names if n != "log_other_business" and not n.startswith("log_sub_")]]
        positive = shown[shown > 0].sort_values(ascending=False).head(4)
        activity_pct = int(round(100 * ACTIVITY_SHARE)) if len(positive) else 100
        weights = {"log_other_business": activity_pct}
        if len(positive):
            traits = ((100 - activity_pct) * positive / positive.sum()).round().astype(int)
            weights |= {n: int(v) for n, v in traits.items()}
        model_meta[bid] = {
            "ring": k,
            "activity_share": ACTIVITY_SHARE,
            "glm_coefficients": coef.round(4).to_dict(),
            "top_factors": weights,
            "nb_dispersion": round(dispersion, 3),
        }
        score_rows.append(
            pd.DataFrame(
                {
                    "business_id": bid,
                    "h3_index": f["h3_index"].to_numpy()[universe],
                    "expected": exp,
                    "feasibility_score": ranking,
                    "expected_glm": exp_glm,
                    "expected_knn": exp_knn,
                    "existing": existing,
                    "gap": exp - existing,
                    "feasibility": feasibility,
                    "percentile": percentile,
                    "eligible": percentile >= FEASIBILITY_THRESHOLD_PCT,
                    "peers": [list(f["h3_index"].to_numpy()[p[p >= 0]]) for p in peers],
                    "peer_avg_existing": np.nanmean(
                        np.where(peers >= 0, (disk @ y)[np.maximum(peers, 0)], np.nan), axis=1
                    ),
                    "catchment_population": pop_k[universe],
                }
            )
        )
        print(
            f"  {bid:12s} ring {k}: recall@{HEADLINE_K}% model {100 * curves['model'][head]:4.1f}  "
            f"(glm {100 * curves['glm'][head]:4.1f}, activity {100 * curves['activity'][head]:4.1f}, "
            f"knn {100 * curves['knn'][head]:4.1f})  population {100 * curves['population'][head]:4.1f}"
        )

    scores = pd.concat(score_rows, ignore_index=True)
    scores.to_parquet(out / "scores.parquet", index=False)

    model_curve = pooled["model"] / pooled_hidden
    pop_curve = pooled["population"] / pooled_hidden
    act_curve = pooled["activity"] / pooled_hidden
    head = K_VALUES.index(HEADLINE_K)
    holdout = {
        "status": "measured",
        "business_scope": f"All {len(scope)} business types, averaged per type",
        "holdout_share_pct": int(HOLDOUT_SHARE * 100),
        "k_values": K_VALUES,
        "series": [
            {"key": "model", "label": "Citylyst Feasibility", "recall_pct": [round(100 * v, 1) for v in model_curve]},
            {
                "key": "population",
                "label": "Population density only",
                "recall_pct": [round(100 * v, 1) for v in pop_curve],
            },
            {
                "key": "activity",
                "label": "Nearby business density only",
                "recall_pct": [round(100 * v, 1) for v in act_curve],
            },
            {"key": "random", "label": "Random", "recall_pct": [float(k) for k in K_VALUES]},
        ],
        "headline": {
            "k": HEADLINE_K,
            "model_recall_pct": round(100 * model_curve[head], 1),
            "population_recall_pct": round(100 * pop_curve[head], 1),
            "activity_recall_pct": round(100 * act_curve[head], 1),
            "random_recall_pct": float(HEADLINE_K),
            "lift_vs_population": round(model_curve[head] / max(pop_curve[head], 1e-9), 2),
        },
        "note": (
            f"Measured on {region.name}: {int(HOLDOUT_SHARE * 100)}% of each business type's mapped POIs hidden, "
            f"the model refit, recall averaged over {len(SEEDS)} seeds and then across types. Hidden businesses still "
            "have visible neighbours here, so this test is easier than the spatial block cross-validation below, "
            "which hides whole areas. Feasibility only; the Gap is not validated."
        ),
    }
    (out / "holdout.json").write_text(json.dumps(holdout, indent=2), encoding="utf-8")
    (out / "model_meta.json").write_text(
        json.dumps({"by_business": model_meta, "holdout_by_business": holdout_rows}, indent=2), encoding="utf-8"
    )
    print(
        f"\n  mean recall@{HEADLINE_K}% across types: model {holdout['headline']['model_recall_pct']}%, population "
        f"{holdout['headline']['population_recall_pct']}%, random {HEADLINE_K}% "
        f"(lift ×{holdout['headline']['lift_vs_population']})"
    )
