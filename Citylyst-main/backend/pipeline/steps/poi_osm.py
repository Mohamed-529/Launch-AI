"""S05b: OpenStreetMap POIs from the Geofabrik Java extract, read with DuckDB's OSM reader.

Nodes and ways carrying any business-like key are kept; ways get the mean position of their nodes.
Businesses are almost never mapped as relations; large anchors that are (campuses such as Universitas
Brawijaya, industrial estates) are assembled from their multipolygon relations in `osm_context`.
"""

from __future__ import annotations

import json

import duckdb
import geopandas as gpd
import pandas as pd

from pipeline.config import WGS84, Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import download

POI_KEYS = ("shop", "amenity", "craft", "office", "leisure", "tourism", "healthcare")
EXTRA_TAGS = ("name", "brand", "cuisine", "hairdresser", "sport", "service:vehicle:car_repair")


def run(region: Region) -> None:
    meta = load_sources()["osm"]
    pbf = raw_dir("osm") / "java-latest.osm.pbf"
    download(meta["download_url"], pbf, source_id="osm", license=meta["license"], version=meta["version"])

    out = interim_dir(region.id)
    areas = gpd.read_parquet(out / "areas.parquet")
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    minx, miny, maxx, maxy = study.bounds

    con = duckdb.connect()
    con.execute("LOAD spatial;")
    src = f"ST_ReadOSM('{pbf.as_posix()}')"
    has_key = " OR ".join(f"map_contains(tags, '{k}')" for k in POI_KEYS)
    bbox = f"lat BETWEEN {miny} AND {maxy} AND lon BETWEEN {minx} AND {maxx}"

    con.execute(f"CREATE TEMP TABLE nodes_bbox AS SELECT id, lat, lon, tags FROM {src} WHERE kind = 'node' AND {bbox}")
    con.execute(f"CREATE TEMP TABLE ways_poi AS SELECT id, tags, refs FROM {src} WHERE kind = 'way' AND ({has_key})")
    tag_cols = ", ".join(f"tags['{t}'] AS \"{t}\"" for t in POI_KEYS + EXTRA_TAGS)
    df = con.execute(
        f"""
        WITH way_pos AS (
          SELECT w.id, avg(n.lat) AS lat, avg(n.lon) AS lon
          FROM (SELECT id, unnest(refs) AS ref FROM ways_poi) w
          JOIN nodes_bbox n ON n.id = w.ref
          GROUP BY w.id
        )
        SELECT 'node' AS osm_type, id AS osm_id, lat, lon, {tag_cols}, tags
        FROM nodes_bbox WHERE ({has_key})
        UNION ALL
        SELECT 'way' AS osm_type, w.id AS osm_id, p.lat, p.lon, {tag_cols}, w.tags
        FROM ways_poi w JOIN way_pos p USING (id)
        """
    ).df()

    df["tags"] = df["tags"].map(lambda m: json.dumps(dict(m), ensure_ascii=False))
    df["id"] = df["osm_type"].str[0] + df["osm_id"].astype(str)
    pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df["lon"], df["lat"]), crs=WGS84)
    pts = pts[pts.within(study)]
    pd.DataFrame(pts.drop(columns="geometry")).to_parquet(out / "poi_osm.parquet", index=False)
    print(
        f"  OSM POIs in study area: {len(pts):,} "
        f"({(pts['osm_type'] == 'node').sum():,} nodes, {(pts['osm_type'] == 'way').sum():,} ways, "
        f"{pts['name'].notna().mean():.0%} named)"
    )
