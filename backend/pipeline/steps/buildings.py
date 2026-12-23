"""S03: Overture building footprints per H3 cell: count, total footprint, median footprint, floors.

Overture's building theme already merges OSM, Microsoft and Google Open Buildings footprints, so one
query covers all three. Footprint size is a rough wealth proxy (larger houses in richer areas) until
night lights and the Relative Wealth Index are added.
"""

from __future__ import annotations

import duckdb
import geopandas as gpd
import pandas as pd

from pipeline.config import Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import record


def run(region: Region) -> None:
    meta = load_sources()["overture_buildings"]
    version = meta["version"]
    out = interim_dir(region.id)
    areas = gpd.read_parquet(out / "areas.parquet")
    minx, miny, maxx, maxy = areas.loc[areas["area"] == "study"].total_bounds

    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; INSTALL h3 FROM community; LOAD h3;")
    con.execute(f"SET s3_region='{meta['s3_region']}';")
    con.execute("SET geometry_always_xy = true;")  # lon/lat axis order, the DuckDB 2.1 default

    raw_path = raw_dir("overture") / f"buildings_{region.id}_{version}.parquet"
    if raw_path.exists():
        print(f"  reuse {raw_path.name}")
    else:
        s3_path = meta["s3_path"].format(version=version)
        print(f"  querying {s3_path} (takes a few minutes)")
        tmp = raw_path.with_suffix(".part")
        con.execute(
            f"""
            COPY (
              SELECT
                id,
                subtype,
                class,
                height,
                num_floors,
                ST_Area_Spheroid(geometry::GEOMETRY) AS area_m2,
                ST_X(ST_Centroid(geometry::GEOMETRY)) AS lon,
                ST_Y(ST_Centroid(geometry::GEOMETRY)) AS lat
              FROM read_parquet('{s3_path}', hive_partitioning = 1)
              WHERE bbox.xmin >= {minx} AND bbox.xmax <= {maxx}
                AND bbox.ymin >= {miny} AND bbox.ymax <= {maxy}
                AND NOT coalesce(is_underground, false)
            ) TO '{tmp.as_posix()}' (FORMAT parquet)
            """
        )
        tmp.replace(raw_path)
        record(
            "overture_buildings",
            raw_path,
            url=s3_path,
            license=meta["license"],
            version=version,
            note=f"bbox extract for region {region.id}",
        )

    res = region.h3_resolution
    hex_stats = con.execute(
        f"""
        SELECT
          h3_h3_to_string(h3_latlng_to_cell(lat, lon, {res})) AS h3_index,
          count(*)                                       AS n_buildings,
          sum(area_m2)                                   AS footprint_m2,
          median(area_m2)                                AS footprint_median_m2,
          sum(area_m2 * coalesce(num_floors, 1))         AS floor_area_m2,
          avg(CASE WHEN area_m2 >= 300 THEN 1 ELSE 0 END) AS large_building_share
        FROM read_parquet('{raw_path.as_posix()}')
        WHERE area_m2 BETWEEN 8 AND 200000
        GROUP BY 1
        """
    ).df()
    grid = pd.read_parquet(out / "grid.parquet")[["h3_index"]]
    hex_stats = grid.merge(hex_stats, on="h3_index", how="left").fillna(
        {"n_buildings": 0, "footprint_m2": 0.0, "floor_area_m2": 0.0, "large_building_share": 0.0}
    )
    hex_stats.to_parquet(out / "buildings_hex.parquet", index=False)
    total = int(hex_stats["n_buildings"].sum())
    print(
        f"  buildings in study grid: {total:,}; cells with ≥3 buildings: "
        f"{int((hex_stats['n_buildings'] >= 3).sum()):,} of {len(hex_stats):,}; "
        f"median footprint {hex_stats['footprint_median_m2'].median():.0f} m²"
    )
