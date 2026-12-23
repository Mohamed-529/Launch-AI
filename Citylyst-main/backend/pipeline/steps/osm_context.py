"""S09 (Phase 1 version): OSM context per H3 cell. Road length by class, industrial land, and anchor
candidates (campuses, schools, hospitals, markets, malls, offices, stations, hotels) with their areas.

Catchments in Phase 1 are H3 rings, not network isochrones; pandana travel-time catchments are Phase 3.
"""

from __future__ import annotations

import duckdb
import geopandas as gpd
import pandas as pd
from pyproj import Geod
from shapely.geometry import LineString
from shapely.ops import polygonize, unary_union

from pipeline.config import WGS84, Region, interim_dir, raw_dir

ROAD_CLASSES = {
    "arterial": ("motorway", "trunk", "primary", "secondary", "motorway_link", "trunk_link", "primary_link"),
    "collector": ("tertiary", "secondary_link", "tertiary_link"),
    "local": ("residential", "unclassified", "living_street"),
}

# (tag key, tag value) → anchor type. Order matters only for readability.
ANCHOR_TAGS = {
    ("amenity", "university"): "campus",
    ("amenity", "college"): "campus",
    ("amenity", "school"): "school",
    ("amenity", "kindergarten"): "school",
    ("amenity", "hospital"): "hospital",
    ("healthcare", "hospital"): "hospital",
    ("amenity", "clinic"): "clinic",
    ("healthcare", "clinic"): "clinic",
    ("healthcare", "centre"): "clinic",
    ("amenity", "doctors"): "clinic",
    ("amenity", "marketplace"): "market",
    ("shop", "mall"): "mall",
    ("shop", "department_store"): "mall",
    ("office", "government"): "office",
    ("office", "company"): "office",
    ("railway", "station"): "station",
    ("railway", "halt"): "station",
    ("public_transport", "station"): "station",
    ("amenity", "bus_station"): "station",
    ("tourism", "hotel"): "hotel",
    ("tourism", "attraction"): "attraction",
    ("landuse", "industrial"): "industrial",
}


def _multipolygons(con: duckdb.DuckDBPyConnection, src: str, conds: str, key_cols: str) -> pd.DataFrame:
    """Anchors mapped as multipolygon relations (large campuses such as Universitas Brawijaya, big hospitals,
    industrial estates): outer member ways are merged and polygonised, then measured on the ellipsoid."""
    rel_filter = f"kind = 'relation' AND tags['type'] = 'multipolygon' AND ({conds})"
    tags = con.execute(f"SELECT id, tags['name'] AS name, {key_cols} FROM {src} WHERE {rel_filter}").df()
    if tags.empty:
        return pd.DataFrame()
    members = con.execute(
        f"""
        WITH r AS (SELECT id, refs, ref_types, ref_roles FROM {src} WHERE {rel_filter}),
        m AS (SELECT id AS rel_id, unnest(refs) AS way_id, unnest(ref_types) AS rtype, unnest(ref_roles) AS role
              FROM r)
        SELECT rel_id, way_id FROM m WHERE CAST(rtype AS VARCHAR) = 'way' AND coalesce(role, '') IN ('outer', '')
        """
    ).df()
    con.register("rel_members", members)
    lines = con.execute(
        f"""
        WITH w AS (SELECT id, refs FROM {src} WHERE kind = 'way' AND id IN (SELECT way_id FROM rel_members)),
        r AS (SELECT id, unnest(refs) AS ref, unnest(generate_series(1, len(refs))) AS pos FROM w)
        SELECT r.id AS way_id, list([n.lon, n.lat] ORDER BY r.pos) AS coords
        FROM r JOIN nodes_bbox n ON n.id = r.ref GROUP BY r.id
        """
    ).df()
    by_way = {w: LineString(c) for w, c in zip(lines["way_id"], lines["coords"], strict=True) if len(c) >= 2}
    geod = Geod(ellps="WGS84")
    rows = []
    for rel_id, group in members.groupby("rel_id"):
        parts = [by_way[w] for w in group["way_id"] if w in by_way]
        noded = unary_union(parts) if parts else None  # nodes the member ways where they touch
        polys = list(polygonize(list(getattr(noded, "geoms", [noded])))) if noded is not None else []
        if not polys:
            continue  # relation reaches outside the study bbox or is broken
        geom = unary_union(polys)
        point = geom.representative_point()
        rows.append(
            {
                "rel_id": rel_id,
                "lat": point.y,
                "lon": point.x,
                "area_m2": abs(geod.geometry_area_perimeter(geom)[0]),
                "wkb": geom.wkb,
            }
        )
    if not rows:
        return pd.DataFrame()
    shapes = pd.DataFrame(rows).merge(tags.rename(columns={"id": "rel_id"}), on="rel_id")
    shapes.insert(0, "id", "r" + shapes.pop("rel_id").astype(str))
    return shapes


def _haversine_sql(lat1: str, lon1: str, lat2: str, lon2: str) -> str:
    return (
        f"2 * 6371000 * asin(sqrt(pow(sin(radians({lat2} - {lat1}) / 2), 2) + "
        f"cos(radians({lat1})) * cos(radians({lat2})) * pow(sin(radians({lon2} - {lon1}) / 2), 2)))"
    )


def run(region: Region) -> None:
    out = interim_dir(region.id)
    pbf = (raw_dir("osm") / "java-latest.osm.pbf").as_posix()
    areas = gpd.read_parquet(out / "areas.parquet")
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    minx, miny, maxx, maxy = study.bounds
    res = region.h3_resolution

    con = duckdb.connect()
    con.execute("LOAD spatial; INSTALL h3 FROM community; LOAD h3; SET geometry_always_xy = true;")
    src = f"ST_ReadOSM('{pbf}')"
    con.execute(
        f"CREATE TEMP TABLE nodes_bbox AS SELECT id, lat, lon, tags FROM {src} "
        f"WHERE kind = 'node' AND lat BETWEEN {miny} AND {maxy} AND lon BETWEEN {minx} AND {maxx}"
    )

    # --- road length per cell and class (segment midpoints assigned to cells)
    case = " ".join(
        f"WHEN hw IN ({', '.join(repr(v) for v in values)}) THEN '{name}'" for name, values in ROAD_CLASSES.items()
    )
    all_hw = ", ".join(repr(v) for values in ROAD_CLASSES.values() for v in values)
    roads = con.execute(
        f"""
        WITH w AS (
          SELECT id, tags['highway'] AS hw, refs FROM {src} WHERE kind = 'way' AND tags['highway'] IN ({all_hw})
        ),
        r AS (SELECT id, hw, unnest(refs) AS ref, unnest(generate_series(1, len(refs))) AS pos FROM w),
        p AS (SELECT r.id, r.hw, r.pos, n.lat, n.lon FROM r JOIN nodes_bbox n ON n.id = r.ref),
        s AS (
          SELECT hw, lat, lon,
                 lead(lat) OVER (PARTITION BY id ORDER BY pos) AS lat2,
                 lead(lon) OVER (PARTITION BY id ORDER BY pos) AS lon2
          FROM p
        )
        SELECT h3_h3_to_string(h3_latlng_to_cell((lat + lat2) / 2, (lon + lon2) / 2, {res})) AS h3_index,
               CASE {case} END AS road_class,
               sum({_haversine_sql("lat", "lon", "lat2", "lon2")}) AS length_m
        FROM s WHERE lat2 IS NOT NULL
        GROUP BY ALL
        """
    ).df()
    roads_hex = roads.pivot_table(index="h3_index", columns="road_class", values="length_m", aggfunc="sum")
    roads_hex = roads_hex.add_suffix("_road_m").reset_index()

    # --- anchor candidates: nodes and closed ways, with polygon area for ways
    conds = " OR ".join(f"tags['{k}'] = '{v}'" for (k, v) in ANCHOR_TAGS)
    keys = sorted({k for k, _ in ANCHOR_TAGS})
    key_cols = ", ".join(f"tags['{k}'] AS \"{k}\"" for k in keys)
    nodes = con.execute(
        f"SELECT 'n' || id AS id, tags['name'] AS name, {key_cols}, lat, lon, NULL::DOUBLE AS area_m2 "
        f"FROM nodes_bbox WHERE {conds}"
    ).df()
    ways = con.execute(
        f"""
        WITH w AS (SELECT id, tags, refs FROM {src} WHERE kind = 'way' AND ({conds})),
        r AS (SELECT id, unnest(refs) AS ref, unnest(generate_series(1, len(refs))) AS pos FROM w),
        p AS (SELECT r.id, list(ST_Point(n.lon, n.lat) ORDER BY r.pos) AS pts, count(*) AS n_pts,
                     max(len(w.refs)) AS n_refs
              FROM r JOIN nodes_bbox n ON n.id = r.ref JOIN w ON w.id = r.id GROUP BY r.id),
        g AS (
          SELECT id, CASE WHEN n_pts = n_refs AND n_pts >= 4 AND ST_Equals(pts[1], pts[n_pts])
                          THEN ST_MakePolygon(ST_MakeLine(pts)) ELSE ST_MakeLine(pts) END AS geom
          FROM p WHERE n_pts >= 2
        )
        SELECT 'w' || w.id AS id, w.tags['name'] AS name, {key_cols.replace("tags[", "w.tags[")},
               ST_Y(ST_Centroid(g.geom)) AS lat, ST_X(ST_Centroid(g.geom)) AS lon,
               CASE WHEN ST_GeometryType(g.geom) = 'POLYGON' THEN ST_Area_Spheroid(g.geom) END AS area_m2,
               ST_AsWKB(g.geom) AS wkb
        FROM w JOIN g USING (id)
        """
    ).df()

    ways = pd.concat([ways, _multipolygons(con, src, conds, key_cols)], ignore_index=True)

    def anchor_type(row: pd.Series) -> str | None:
        for (key, value), kind in ANCHOR_TAGS.items():
            if row.get(key) == value:
                return kind
        return None

    candidates = pd.concat([nodes, ways.drop(columns="wkb")], ignore_index=True)
    candidates["type"] = candidates.apply(anchor_type, axis=1)
    pts = gpd.GeoDataFrame(candidates, geometry=gpd.points_from_xy(candidates["lon"], candidates["lat"]), crs=WGS84)
    candidates = pd.DataFrame(pts[pts.within(study)].drop(columns="geometry"))
    candidates["source"] = "osm"
    candidates[["id", "name", "type", "lat", "lon", "area_m2", "source"]].to_parquet(
        out / "osm_anchor_candidates.parquet", index=False
    )

    # --- industrial land: share of each cell's centre covered by an industrial polygon
    industrial = ways[ways["landuse"] == "industrial"].dropna(subset=["area_m2"])
    grid = pd.read_parquet(out / "grid.parquet")[["h3_index", "lat", "lng"]]
    centres = gpd.GeoDataFrame(grid, geometry=gpd.points_from_xy(grid["lng"], grid["lat"]), crs=WGS84)
    if len(industrial):
        wkb = industrial["wkb"].map(bytes)  # DuckDB returns bytearray; shapely wants bytes
        polys = gpd.GeoDataFrame(industrial[["id"]], geometry=gpd.GeoSeries.from_wkb(wkb), crs=WGS84)
        hits = gpd.sjoin(centres, polys, predicate="within", how="inner")["h3_index"].unique()
    else:
        hits = []
    context = grid[["h3_index"]].merge(roads_hex, on="h3_index", how="left").fillna(0.0)
    context["industrial_cell"] = context["h3_index"].isin(set(hits)).astype(int)
    context.to_parquet(out / "osm_context_hex.parquet", index=False)

    by_type = candidates["type"].value_counts().to_dict()
    print(f"  road km by class: {(context.filter(like='_road_m').sum() / 1000).round(0).to_dict()}")
    print(f"  industrial cells: {int(context['industrial_cell'].sum())}; anchor candidates: {by_type}")
