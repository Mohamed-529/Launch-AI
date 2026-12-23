"""Archive every Overture Places release still on S3 for this region.

Overture keeps only the latest two releases online, so month-to-month changes (places appearing,
disappearing or changing category) can only be studied if each release is saved when it is published.
Run this step monthly; it skips releases already archived. The trend features are built in Phase 3.
"""

from __future__ import annotations

import re

import geopandas as gpd
import httpx

from pipeline.config import Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import USER_AGENT, record
from pipeline.steps.poi_overture import _connect

LISTING = "https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/"


def _online_releases() -> list[str]:
    body = httpx.get(LISTING, headers={"User-Agent": USER_AGENT}, timeout=60).text
    return sorted(re.findall(r"<Prefix>release/(\d{4}-\d{2}-\d{2}\.\d+)/</Prefix>", body))


def run(region: Region) -> None:
    meta = load_sources()["overture_places"]
    areas = gpd.read_parquet(interim_dir(region.id) / "areas.parquet")
    minx, miny, maxx, maxy = areas.loc[areas["area"] == "study"].total_bounds
    releases = _online_releases()
    print(f"  releases online: {', '.join(releases)}")
    con = None
    for version in releases:
        path = raw_dir("overture") / f"places_{region.id}_{version}.parquet"
        if path.exists():
            print(f"  {version}: already archived")
            continue
        con = con or _connect(meta["s3_region"])
        s3_path = meta["s3_path"].format(version=version)
        tmp = path.with_suffix(".part")
        con.execute(
            f"""
            COPY (
              SELECT id, names.primary AS name, basic_category, taxonomy.primary AS category,
                     taxonomy.hierarchy AS category_hierarchy, brand.names.primary AS brand, confidence,
                     operating_status, ST_X(geometry) AS lon, ST_Y(geometry) AS lat
              FROM read_parquet('{s3_path}', hive_partitioning = 1)
              WHERE bbox.xmin >= {minx} AND bbox.xmax <= {maxx} AND bbox.ymin >= {miny} AND bbox.ymax <= {maxy}
            ) TO '{tmp.as_posix()}' (FORMAT parquet)
            """
        )
        tmp.replace(path)
        record(
            "overture_places",
            path,
            url=s3_path,
            license=meta["license"],
            version=version,
            note=f"monthly archive for region {region.id}",
        )
        print(f"  {version}: archived ({path.stat().st_size / 1e6:.1f} MB)")
