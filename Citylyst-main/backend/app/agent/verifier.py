"""Number checker for LLM narratives.

Every number in the narrative must match a number in the run's tool outputs, allowing for the
rounding a writer does ("61.14" → "61.1" or "61", "2,912" → "2,900") but not for new arithmetic.
Indian and standard English number formats are read ("10,00,000", "1,000,000", "10L", "1.5Cr").
Scale words (k/thousand, L/lakh/lakhs, Cr/crore/crores, M/million, B/billion) and units (%, km, m)
are normalised before matching.
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable

SCALE = {
    "k": 1e3,
    "thousand": 1e3,
    "l": 1e5,
    "lac": 1e5,
    "lacs": 1e5,
    "lakh": 1e5,
    "lakhs": 1e5,
    "m": 1e6,  # "₹10M" / "10M"; a lower-case "m" without a currency marker is metres (see extract)
    "million": 1e6,
    "cr": 1e7,
    "crore": 1e7,
    "crores": 1e7,
    "b": 1e9,
    "bn": 1e9,
    "billion": 1e9,
}
PERCENT = {"%", "percent", "pct"}

NUMBER = re.compile(
    r"""
    (?<![\w.,])                                     # not inside a word, id or another number
    (?P<cur>(?:₹|rs\.?|inr)\s?)?
    (?P<num>\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)
    (?:\s?(?P<unit>%|(?:percent|pct|thousand|lakhs|lakh|lacs|lac|million|crores|crore|billion|bn|cr|km|k|l|m|b)\b))?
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

    def integer(text: str) -> tuple[float, float]:
        value = float(text)
        trailing = len(text) - len(text.rstrip("0")) if value >= 1000 else 0
        return value, max(0.5, min(10**trailing / 2, 0.05 * value))

    clean = raw.replace(",", "")
    if "." not in clean:
        out.append(integer(clean))
        return out
    whole, frac = clean.split(".", 1)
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
        elif unit == "l" and not currency and written == "l":
            scales = [1.0, 1e5]  # could be "L" for lakhs or litres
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
            # Band thresholds live in key names ("elderly_60_plus_800m"): "residents 60+" quotes the band.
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


# A number can match a tool output and still sit in a promise ("you will earn ₹5L a month"). No tool
# forecasts income, so any sentence that promises it is rejected whatever its numbers are.
_FORECASTS = tuple(
    re.compile(pattern, re.IGNORECASE)
    for pattern in (
        r"\b(?:you|your (?:shop|store|business))\s+"
        r"(?:will|are sure to|are guaranteed to)\s+(?:\w+\s+){0,2}"
        r"(?:earn|make|profit|generate)\b[^.!?\n]*",
        r"\b(?:revenue|profits?|sales|income|turnover)\s+(?:will|is sure to)\s+"
        r"(?:\w+\s+){0,2}(?:grow|rise|increase|reach|hit)\b[^.!?\n]*",
        r"(?<!not )(?<!never )(?<!no )"
        r"\b(?:guaranteed)\b[^.!?\n]*",
    )
)


# "12 of 12 similar areas have more" retold as "12 in each of the 12 areas": every digit is in the data, so the number
# check passes, and the meaning is wrong. The same number on both sides of "each" gives it away.
_COUNT_IN_EACH = re.compile(
    r"\b(\d+)\b[^.!?\n]{0,24}\b(?:in each|at each)\b[^.!?\n]{0,18}\b\1\b",
    re.IGNORECASE,
)


def misread_counts(text: str) -> list[str]:
    """Phrases that turn "N of N areas have more" into N shops in each area."""
    return [m.group(0).strip()[:80] for m in _COUNT_IN_EACH.finditer(CITATION.sub(" ", text))]


def forecast_claims(text: str) -> list[str]:
    """Phrases that promise income or sales, which no tool output can support."""
    clean = CITATION.sub(" ", text)
    return [m.group(0).strip()[:80] for pattern in _FORECASTS for m in pattern.finditer(clean)]
