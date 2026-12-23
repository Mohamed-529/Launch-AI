"""S05a: Overture Maps Places inside the study area, read from S3 with DuckDB (no account needed)."""

from __future__ import annotations

import duckdb
import geopandas as gpd
import pandas as pd

from pipeline.config import WGS84, Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import record


def _connect(s3_region: str) -> duckdb.DuckDBPyConnection:
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;")
    con.execute(f"SET s3_region='{s3_region}';")
    return con


def run(region: Region) -> None:
    meta = load_sources()["overture_places"]
    version = meta["version"]
    out = interim_dir(region.id)
    areas = gpd.read_parquet(out / "areas.parquet")
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    minx, miny, maxx, maxy = study.bounds

    raw_path = raw_dir("overture") / f"places_{region.id}_{version}.parquet"
    if raw_path.exists():
        print(f"  reuse {raw_path.name}")
    else:
        s3_path = meta["s3_path"].format(version=version)
        print(f"  querying {s3_path} for bbox {minx:.3f},{miny:.3f},{maxx:.3f},{maxy:.3f} (takes a few minutes)")
        con = _connect(meta["s3_region"])
        tmp = raw_path.with_suffix(".part")
        con.execute(
            f"""
            COPY (
              SELECT
                id,
                names.primary                          AS name,
                basic_category,
                taxonomy.primary                       AS category,
                taxonomy.hierarchy                     AS category_hierarchy,
                taxonomy.alternates                    AS category_alternates,
                brand.names.primary                    AS brand,
                confidence,
                operating_status,
                list_transform(sources, lambda s: s.dataset) AS source_datasets,
                ST_X(geometry)                         AS lon,
                ST_Y(geometry)                         AS lat
              FROM read_parquet('{s3_path}', hive_partitioning = 1)
              WHERE bbox.xmin >= {minx} AND bbox.xmax <= {maxx}
                AND bbox.ymin >= {miny} AND bbox.ymax <= {maxy}
            ) TO '{tmp.as_posix()}' (FORMAT parquet)
            """
        )
        tmp.replace(raw_path)
        record(
            "overture_places",
            raw_path,
            url=s3_path,
            license=meta["license"],
            version=version,
            note=f"bbox extract for region {region.id}",
        )

    df = pd.read_parquet(raw_path)
    pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df["lon"], df["lat"]), crs=WGS84)
    pts = pts[pts.within(study)]
    pd.DataFrame(pts.drop(columns="geometry")).to_parquet(out / "poi_overture.parquet", index=False)
    status = pts["operating_status"].value_counts(dropna=False).to_dict()
    print(f"  Overture places in study area: {len(pts):,} (operating_status: {status})")
