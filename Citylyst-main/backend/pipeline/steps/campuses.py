"""Campus registry: candidate higher-education institutions and campus locations for manual verification.

Writes two related tables under configs/manual/ (shared by all regions):

  higher_education_institutions.csv   one row per institution (key: institution_id; PDDikti code to fill)
  campus_locations.csv                one row per physical campus (institution_id → institutions)

Candidates come from the campus anchors (OSM + Overture). They are not complete and not authoritative:
PDDikti is. The step only ever *adds* candidate rows; values you typed are never overwritten, so it is
safe to rerun after new data arrives. Student counts in PDDikti are per institution (all campuses and
cities together), so each campus row carries its own `students_at_campus` or `students_share_pct`.
"""

from __future__ import annotations

import re

import numpy as np
import pandas as pd
import yaml
from rapidfuzz import fuzz
from scipy.spatial import cKDTree

from pipeline.config import CONFIG_DIR, DATA_DIR, Region
from pipeline.matching import norm_name

MANUAL = CONFIG_DIR / "manual"
INSTITUTIONS = MANUAL / "higher_education_institutions.csv"
CAMPUSES = MANUAL / "campus_locations.csv"

INSTITUTION_COLUMNS = [
    "institution_id", "name", "short_name", "pddikti_code", "institution_type", "ownership",
    "students_total", "students_period", "lecturers_total", "accreditation", "website",
    "source_url", "verified", "note",
]  # fmt: skip
CAMPUS_COLUMNS = [
    "campus_id", "institution_id", "region_id", "campus_name", "lat", "lon", "area_ha", "anchor_id",
    "is_main_campus", "students_at_campus", "students_share_pct", "on_campus_housing_capacity",
    "verified", "note",
]  # fmt: skip

# Where an institution name starts. The *last* occurrence is used, so "Fakultas Peternakan Universitas X"
# and the mislabelled "Universitas Peternakan Universitas X" both resolve to "Universitas X".
INSTITUTION_WORD = re.compile(
    r"\b(universitas|institut|politeknik|poltekkes|sekolah tinggi|akademi|stiki|stt|it ?telkom)\b"
)
# Official abbreviations expanded before grouping, so "STIE Perbanas" and "Sekolah Tinggi Ilmu Ekonomi
# Perbanas" meet. STT is left alone: it can mean Teknik, Teknologi or Teologi.
ABBREVIATIONS = {
    "univ": "universitas",
    "uin": "universitas islam negeri",
    "iain": "institut agama islam negeri",
    "stie": "sekolah tinggi ilmu ekonomi",
    "stikes": "sekolah tinggi ilmu kesehatan",
    "stkip": "sekolah tinggi keguruan dan ilmu pendidikan",
    "stmik": "sekolah tinggi manajemen informatika dan komputer",
    "stai": "sekolah tinggi agama islam",
    "ikip": "institut keguruan dan ilmu pendidikan",
}
ENGLISH = re.compile(r"\b(university|institute|polytechnic)\b")
DEPARTMENT_WORDS = {
    "software", "engineering", "faculty", "fakultas", "school", "department", "departemen", "jurusan", "prodi",
    "program", "lab", "laboratory", "gedung", "building", "kampus", "campus", "informatics", "business",
    "science", "medicine", "law", "economics", "psychology", "nursing", "dentistry", "pharmacy", "graduate",
    "postgraduate", "the", "of", "and",
}  # fmt: skip
TRAILING_NOISE = re.compile(r"\s+(kampus|campus|gedung|building|lantai|gkb)\s+[a-z0-9]+.*$|\s+-\s+.*$")
# Language courses, tutoring franchises, kindergartens, boarding schools and corporate academies use words
# such as "institute" or "akademi" but are not higher-education institutions.
NOT_HIGHER_EDUCATION = re.compile(
    r"\b(kumon|english|british|kursus|course|tk|kb|paud|pondok pesantren|corporate university|motivation|"
    r"beauty institute|fashion institute|music|yamaha|balai besar|badan kendali|badan usaha|bem|pmb|ruang|"
    r"gerbang|neuroscience|teacher institute|wisdom institute|ikaido|dna institute|sages institute|"
    r"raffles institute|pr institute|dian institute|adi gunawan|boston institute|pacific international)\b"
)


def _expand(text: str) -> str:
    text = norm_name(text)
    for short, full in ABBREVIATIONS.items():
        text = re.sub(rf"\b{short}\b", full, text)
    return re.sub(r"\s+", " ", text).strip()


def _alias_config() -> tuple[dict[str, str], set[str]]:
    raw = yaml.safe_load((CONFIG_DIR / "campus_aliases.yaml").read_text(encoding="utf-8")) or {}
    aliases = {_expand(k): _expand(v) for k, v in (raw.get("aliases") or {}).items()}
    return aliases, {_expand(x) for x in raw.get("exclude") or []}


def institution_key(name: str, aliases: dict[str, str]) -> str:
    """Best-effort institution name from a campus or faculty label, normalised for grouping.

    Order: an acronym or alias anywhere in the label wins ("Fakultas Kedokteran Unair" → Universitas
    Airlangga); otherwise the text from the *last* Indonesian institution word ("Fakultas Peternakan
    Universitas X" → Universitas X), or "<Name> University" for English labels; finally building and floor
    suffixes are dropped.
    """
    text = _expand(name)
    padded = f" {text} "
    for alias, canonical in sorted(aliases.items(), key=lambda kv: -len(kv[0])):
        if f" {alias} " in padded:
            return canonical
    matches = list(INSTITUTION_WORD.finditer(text))
    if matches:
        text = text[matches[-1].start() :]
        for alias, canonical in aliases.items():
            if text == alias or text.startswith(alias + " "):
                return canonical
    else:
        english = ENGLISH.search(text)
        if english:
            before = text[: english.start()].split()[-2:]
            while before and before[0] in DEPARTMENT_WORDS:
                before = before[1:]
            after = text[english.end() :].split()[:1]
            text = " ".join([*before, english.group(1), *after])
            for alias, canonical in aliases.items():
                if text == alias or text.startswith(alias + " "):
                    return canonical
    return TRAILING_NOISE.sub("", text).strip()


def _resolve_keys(keys: pd.Series, known: set[str]) -> pd.Series:
    """Unify key variants across all regions.

    1. Trailing words are dropped when the shorter key is also known ("universitas brawijaya malang" →
       "universitas brawijaya"); at least two words remain, so "universitas surabaya" stays as it is.
    2. Near-identical spellings merge into the more common one ("muhhamadiyah" → "muhammadiyah",
       "wisnu wardhana" → "wisnuwardhana"): ratio ≥ 93 on the space-free string.
    """
    counts = keys.value_counts()
    pool = set(keys) | known
    resolved = {}
    for key in pool:
        words = key.split()
        target = key
        for cut in range(len(words) - 1, 1, -1):
            shorter = " ".join(words[:cut])
            if shorter in pool:
                target = shorter
        resolved[key] = target
    targets = sorted(set(resolved.values()), key=lambda k: (-counts.get(k, 0), -len(k), k))
    canonical: dict[str, str] = {}
    for key in targets:
        squashed = key.replace(" ", "")
        match = next((c for c in canonical.values() if fuzz.ratio(squashed, c.replace(" ", "")) >= 93), None)
        canonical[key] = match or key
    return keys.map(lambda k: canonical[resolved[k]])


def _attribute_faculties(campus: pd.DataFrame) -> pd.DataFrame:
    """Faculty buildings named without their institution ("Fakultas Pertanian") join the nearest campus
    of at least 5 ha within 700 m; the rest cannot be attributed and are dropped."""
    orphan = campus["key"].str.match(r"^(fakultas|faculty|program|prodi|pasca)\b")
    anchors = campus[~orphan & (campus["area_m2"].fillna(0) >= 50_000)]
    if not orphan.any() or anchors.empty:
        return campus[~orphan]
    tree = cKDTree(np.column_stack([anchors["lon"], anchors["lat"]]))
    dist, idx = tree.query(np.column_stack([campus.loc[orphan, "lon"], campus.loc[orphan, "lat"]]))
    near = dist * 111_000 <= 700
    keep = campus.loc[orphan].copy()
    keep["key"] = anchors["key"].to_numpy()[idx]
    keep["note"] = "faculty attributed to the nearest large campus (≤700 m)"
    return pd.concat([campus[~orphan], keep[near]])


def _institution_type(key: str) -> str:
    for pattern, kind in (
        (r"^universitas|university", "universitas"),
        (r"^institut|institute|it ?telkom", "institut"),
        (r"^politeknik|^poltekkes|polytechnic", "politeknik"),
        (r"^akademi komunitas", "akademi_komunitas"),
        (r"^akademi|academy", "akademi"),
        (r"^sekolah tinggi|^stiki|^stt|^seminari", "sekolah_tinggi"),
    ):
        if re.search(pattern, key):
            return kind
    return ""


def _ownership(key: str) -> str:
    if re.search(r"\bnegeri\b|^uin|^iain|sepuluh nopember|airlangga|brawijaya", key):
        return "negeri"
    if re.search(r"^poltekkes|kemenkes|angkatan laut|kedinasan|pelayaran|penerbangan", key):
        return "kedinasan"
    return ""


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text).strip("_")


def _merge(path, columns, new: pd.DataFrame, key: str) -> tuple[pd.DataFrame, int]:
    """Append candidate rows whose key is new; keep every existing row and value untouched."""
    if path.exists():
        old = pd.read_csv(path, dtype=str, keep_default_na=False)
        for column in columns:
            if column not in old:
                old[column] = ""
        fresh = new[~new[key].isin(set(old[key]))]
        return pd.concat([old[columns], fresh[columns].astype(str)], ignore_index=True), len(fresh)
    return new[columns].astype(str), len(new)


def _campus_anchors() -> pd.DataFrame:
    """Campus anchors of every region built so far: grouping must see all regions at once, otherwise a
    stray "Universitas Brawijaya Malang" point inside Surabaya would become its own institution."""
    frames = []
    for path in sorted((DATA_DIR / "interim").glob("*/anchors.parquet")):
        anchors = pd.read_parquet(path)
        frame = anchors[(anchors["type"] == "campus") & anchors["name"].notna()].copy()
        frame["region_id"] = path.parent.name
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)


def run(region: Region) -> None:
    del region  # the registry is shared; every region with anchors is processed together
    aliases, excluded = _alias_config()
    campus = _campus_anchors()
    campus["key"] = [institution_key(n, aliases) for n in campus["name"]]
    lower = campus["name"].map(norm_name)
    campus = campus[
        (campus["key"].str.split().str.len() >= 2)
        & ~campus["key"].str.endswith(" of")
        & ~lower.str.contains(NOT_HIGHER_EDUCATION)
        & ~campus["key"].str.contains(NOT_HIGHER_EDUCATION)
        & ~campus["key"].isin(excluded)
    ].copy()
    campus["note"] = ""
    campus = _attribute_faculties(campus)
    known = set()
    if INSTITUTIONS.exists():
        known = {norm_name(n) for n in pd.read_csv(INSTITUTIONS, dtype=str, keep_default_na=False)["name"]}
    campus["key"] = _resolve_keys(campus["key"], known)

    institutions = campus.groupby("key").agg(name=("name", lambda s: s.loc[s.str.len().idxmin()])).reset_index()
    institutions["institution_id"] = institutions["key"].map(_slug)
    institutions["name"] = institutions["key"].str.title()
    institutions["institution_type"] = institutions["key"].map(_institution_type)
    institutions["ownership"] = institutions["key"].map(_ownership)
    institutions["verified"] = "false"
    institutions["note"] = "candidate from OSM/Overture; verify name and code in PDDikti"
    for column in INSTITUTION_COLUMNS:
        if column not in institutions:
            institutions[column] = ""

    campus["institution_id"] = campus["key"].map(_slug)
    # "<region>:<source ref>", e.g. "surabaya:w194591959" (OSM way) — stable across pipeline reruns.
    campus["campus_id"] = campus["region_id"] + ":" + campus["id"].astype(str).str.removeprefix("campus:")
    campus["campus_name"] = campus["name"]
    campus["lat"] = campus["lat"].round(5)
    campus["lon"] = campus["lon"].round(5)
    campus["area_ha"] = (campus["area_m2"] / 10_000).round(2)
    campus["anchor_id"] = campus["id"]
    largest = campus.sort_values("area_m2", ascending=False, na_position="last").groupby("institution_id").head(1)
    campus["is_main_campus"] = pd.Series(campus.index.isin(largest.index), index=campus.index).map(
        {True: "true", False: "false"}
    )
    campus["verified"] = "false"
    for column in CAMPUS_COLUMNS:
        if column not in campus:
            campus[column] = ""
    campus["area_ha"] = campus["area_ha"].fillna("").astype(str).replace("nan", "")

    MANUAL.mkdir(parents=True, exist_ok=True)
    inst_table, inst_added = _merge(INSTITUTIONS, INSTITUTION_COLUMNS, institutions, "institution_id")
    camp_table, camp_added = _merge(CAMPUSES, CAMPUS_COLUMNS, campus, "campus_id")
    inst_table.sort_values("institution_id").to_csv(INSTITUTIONS, index=False)
    camp_table.sort_values(["region_id", "institution_id", "campus_id"]).to_csv(CAMPUSES, index=False)
    per_region = campus.groupby("region_id")["institution_id"].nunique().to_dict()
    print(
        f"  all regions: {len(campus)} campus locations → {campus['institution_id'].nunique()} candidate "
        f"institutions {per_region} (added {inst_added} institutions, {camp_added} locations; existing rows kept)"
    )
