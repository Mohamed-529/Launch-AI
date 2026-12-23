"""Number checker for LLM narratives (backend-plan §11.2, step 6).

Every number in the narrative must match a number in the run's tool outputs, allowing for the
rounding a writer does ("61.14" → "61.1" or "61", "2,912" → "2,900") but not for new arithmetic.
Both Indonesian and English formats are read: "1.234" and "1,234" can each mean 1234 or 1.234, so
an ambiguous number passes if any reading matches. Scale words (ribu/rb/k, juta/jt/M/million,
miliar/B/billion) and units (%, km, m) are normalised before matching.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable

SCALE = {
    "ribu": 1e3,
    "rb": 1e3,
    "k": 1e3,
    "thousand": 1e3,
    "juta": 1e6,
    "jt": 1e6,
    "m": 1e6,  # "Rp50M" / "50M"; a lower-case "m" without a currency marker is metres (see extract)
    "million": 1e6,
    "mio": 1e6,
    "miliar": 1e9,
    "milyar": 1e9,
    "b": 1e9,
    "bn": 1e9,
    "billion": 1e9,
}
PERCENT = {"%", "persen", "percent", "pct"}

NUMBER = re.compile(
    r"""
    (?<![\w.,])                                     # not inside a word, id or another number
    (?P<cur>(?:rp|idr)\.?\s?)?
    (?P<num>\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)
    (?:\s?(?P<unit>%|(?:persen|percent|pct|ribu|rb|thousand|juta|jt|million|mio|miliar|milyar|billion|bn|km|k|m|b)\b))?
    (?![\w]|[.,]\d)
    """,
    re.IGNORECASE | re.VERBOSE,
)
CITATION = re.compile(r"\[\s*S\d+(?:\s*[,;/]\s*S?\d+)*\s*\]", re.IGNORECASE)

# Scale constants a writer may use without a tool output: "0 businesses", "87/100".
ALWAYS_ALLOWED = (0.0, 100.0)
# An age or size band named in a field key: "elderly_60_plus_800m" → 60.
_KEY_BAND = re.compile(r"(?<![a-z0-9])(\d{1,3})_plus(?![a-z0-9])")


def _readings(raw: str) -> list[tuple[float, float]]:
    """(value, precision) for every plausible reading of a digit string. Precision is the half-width of
    the rounding interval the writer implied, e.g. "61.1" → 0.05, "2,900" → 50 (trailing zeros)."""
    out: list[tuple[float, float]] = []
    seps = re.findall(r"[.,]", raw)
    digits = re.sub(r"[.,]", "", raw)

    def integer(text: str) -> tuple[float, float]:
        value = float(text)
        trailing = len(text) - len(text.rstrip("0")) if value >= 1000 else 0
        return value, max(0.5, min(10**trailing / 2, 0.05 * value))

    if not seps:
        out.append(integer(raw))
        return out
    parts = re.split(r"[.,]", raw)
    # Thousands grouping: all middle groups have 3 digits, one kind of separator (optional decimal at end).
    if len(set(seps)) == 1 and all(len(p) == 3 for p in parts[1:]):
        out.append(integer(digits))
        if len(parts) == 2:  # "1.234" / "2,500" may also be a decimal
            out.append((float(f"{parts[0]}.{parts[1]}"), 0.5 * 10 ** -len(parts[1])))
        return out
    if len(set(seps)) == 2 and all(len(p) == 3 for p in parts[1:-1]):
        whole, frac = "".join(parts[:-1]), parts[-1]
        out.append((float(f"{whole}.{frac}"), 0.5 * 10 ** -len(frac)))
        return out
    if len(seps) == 1:  # "61.1" / "61,1"
        whole, frac = parts
        out.append((float(f"{whole}.{frac}"), 0.5 * 10 ** -len(frac)))
    return out


def extract(text: str) -> list[dict]:
    """Numbers in a narrative as {raw, candidates: [(value, tolerance)], percent: bool}."""
    found = []
    for m in NUMBER.finditer(text):
        written = m.group("unit") or ""
        unit = written.lower()
        currency = bool(m.group("cur"))
        if unit == "m" and not currency and written == "m":
            scales = [1.0]  # lower-case "m" without a currency marker is metres; "50M" is million
        elif unit == "km":
            scales = [1.0, 1000.0]  # compare with *_km fields and with metre fields
        elif unit in SCALE:
            scales = [SCALE[unit]]
        else:
            scales = [1.0]
        candidates = [(v * s, tol * s) for v, tol in _readings(m.group("num")) for s in scales]
        found.append({"raw": m.group(0).strip(), "candidates": candidates, "percent": unit in PERCENT})
    return found


def _walk(value, out: list[float]) -> None:
    if isinstance(value, bool) or value is None:
        return
    if isinstance(value, int | float):
        if math.isfinite(float(value)):
            out.append(abs(float(value)))
    elif isinstance(value, str):
        for item in extract(value):
            out.extend(v for v, _ in item["candidates"])
    elif isinstance(value, dict):
        for k, v in value.items():
            # Band thresholds live in key names ("elderly_60_plus_800m"): "warga 60+" quotes the band.
            if isinstance(k, str):
                out.extend(float(n) for n in _KEY_BAND.findall(k))
            _walk(v, out)
    elif isinstance(value, list | tuple):
        for v in value:
            _walk(v, out)


def allowed_values(sources: Iterable) -> list[float]:
    """Every number in the given tool outputs, summaries, labels and request fields."""
    out: list[float] = list(ALWAYS_ALLOWED)
    for source in sources:
        _walk(source, out)
    return sorted(set(out))


def _matches(item: dict, allowed: list[float]) -> bool:
    for value, tol in item["candidates"]:
        targets = [value]
        if item["percent"]:
            # "12%" may come from 12, from a 0.12 share, or from a 1.12 (or 0.88) growth ratio.
            targets += [value / 100, 1 + value / 100, 1 - value / 100]
        for target in targets:
            scale = 100 if item["percent"] and target != value else 1
            t = tol / scale
            if any(abs(a - abs(target)) <= t + 1e-9 for a in allowed):
                return True
    return False


def check(text: str, allowed: list[float]) -> list[str]:
    """Numbers written in `text` (citation markers removed) that match no allowed value."""
    clean = CITATION.sub(" ", text)
    return [item["raw"] for item in extract(clean) if not _matches(item, allowed)]


# A number can match a tool output and still sit in a promise ("you will earn Rp50 million a month"). No tool
# forecasts income, so any sentence that promises it is rejected whatever its numbers are.
_FORECASTS = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        r"\b(?:you|your (?:shop|store|business)|kamu|anda|usaha(?:mu| kamu)?|toko(?:mu| kamu)?)\s+"
        r"(?:will|akan|bakal|pasti)\s+(?:\w+\s+){0,2}"
        r"(?:earn|make|profit|untung|meraup|menghasilkan|mendapat(?:kan)? (?:untung|laba|omzet))\b[^.!?\n]*",
        r"\b(?:revenue|profits?|sales|income|omzet|laba|keuntungan|pendapatan|penjualan)\s+(?:will|akan|bakal|pasti)\s+"
        r"(?:\w+\s+){0,2}(?:grow|rise|increase|reach|hit|naik|tumbuh|meningkat|mencapai|tembus)\b[^.!?\n]*",
        r"(?<!not )(?<!never )(?<!no )(?<!tidak )(?<!bukan )(?<!belum )"
        r"\b(?:guaranteed|dijamin|pasti (?:untung|laris|balik modal))\b[^.!?\n]*",
    )
)


# "12 of 12 similar areas have more" retold as "12 in each of the 12 areas": every digit is in the data, so the number
# check passes, and the meaning is wrong. The same number on both sides of "each" gives it away.
_COUNT_IN_EACH = re.compile(
    r"\b(\d+)\b[^.!?\n]{0,24}\b(?:di (?:masing-masing|setiap|tiap)|in each|at each)\b[^.!?\n]{0,18}\b\1\b",
    re.IGNORECASE,
)


def misread_counts(text: str) -> list[str]:
    """Phrases that turn "N of N areas have more" into N shops in each area."""
    return [m.group(0).strip()[:80] for m in _COUNT_IN_EACH.finditer(CITATION.sub(" ", text))]


def forecast_claims(text: str) -> list[str]:
    """Phrases that promise income or sales, which no tool output can support."""
    clean = CITATION.sub(" ", text)
    return [m.group(0).strip()[:80] for pattern in _FORECASTS for m in pattern.finditer(clean)]
