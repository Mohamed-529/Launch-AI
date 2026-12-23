"""S05c: Foursquare OS Places inside the study area.

The dataset is gated on Hugging Face: accept its terms with a free account, create a read token and
put it in backend/.env as HF_TOKEN. Without a token this step is skipped and the audit runs on the
other sources.
"""

from __future__ import annotations

import duckdb
import geopandas as gpd
import httpx
import pandas as pd

from pipeline.config import WGS84, Region, interim_dir, load_sources, raw_dir
from pipeline.env import get_secret
from pipeline.provenance import USER_AGENT, record

DATASET = "foursquare/fsq-os-places"
WANTED = [
    "fsq_place_id",
    "name",
    "latitude",
    "longitude",
    "locality",
    "region",
    "country",
    "date_created",
    "date_refreshed",
    "date_closed",
    "fsq_category_ids",
    "fsq_category_labels",
]


def _latest_release() -> str:
    url = f"https://huggingface.co/api/datasets/{DATASET}/tree/main/release"
    response = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=60)
    response.raise_for_status()
    return sorted(item["path"].split("dt=")[1] for item in response.json() if "dt=" in item["path"])[-1]


def run(region: Region) -> None:
    out = interim_dir(region.id)
    target = out / "poi_fsq.parquet"
    token = get_secret("HF_TOKEN")
    if not token:
        target.unlink(missing_ok=True)
        print("  skipped: HF_TOKEN is not set (Foursquare OS Places is a gated Hugging Face dataset)")
        return

    meta = load_sources()["foursquare_os_places"]
    release = _latest_release() if meta["version"] == "latest" else meta["version"]
    areas = gpd.read_parquet(out / "areas.parquet")
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    minx, miny, maxx, maxy = study.bounds

    raw_path = raw_dir("foursquare") / f"places_{region.id}_{release}.parquet"
    if raw_path.exists():
        print(f"  reuse {raw_path.name}")
    else:
        src = f"hf://datasets/{DATASET}/release/dt={release}/places/parquet/*.parquet"
        con = duckdb.connect()
        con.execute("INSTALL httpfs; LOAD httpfs;")
        con.execute("CREATE SECRET hf_token (TYPE huggingface, TOKEN ?)", [token])
        available = set(con.execute(f"DESCRIBE SELECT * FROM read_parquet('{src}')").df()["column_name"])
        cols = ", ".join(c for c in WANTED if c in available)
        print(f"  querying {src} (release {release}, takes a few minutes)")
        tmp = raw_path.with_suffix(".part")
        con.execute(
            f"""
            COPY (
              SELECT {cols}
              FROM read_parquet('{src}')
              WHERE latitude BETWEEN {miny} AND {maxy} AND longitude BETWEEN {minx} AND {maxx}
            ) TO '{tmp.as_posix()}' (FORMAT parquet)
            """
        )
        tmp.replace(raw_path)
        record(
            "foursquare_os_places",
            raw_path,
            url=src,
            license=meta["license"],
            version=release,
            note=f"bbox extract for region {region.id}",
        )

    df = pd.read_parquet(raw_path)
    pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df["longitude"], df["latitude"]), crs=WGS84)
    pts = pts[pts.within(study)].rename(columns={"latitude": "lat", "longitude": "lon", "fsq_place_id": "id"})
    closed = pts["date_closed"].notna().sum() if "date_closed" in pts else 0
    pd.DataFrame(pts.drop(columns="geometry")).to_parquet(target, index=False)
    print(f"  Foursquare places in study area: {len(pts):,} ({closed:,} marked closed)")
