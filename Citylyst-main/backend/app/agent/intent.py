"""Free-text intent: budget, city, area, business wishes, goals and profile hints from one sentence.

People type "I have ₹10L, what business fits near Adyar, Chennai?" rather than filling every form field.
This turns such a sentence into the structured inputs the engine takes, with no model call: every value it
returns is read from the text or from the city's own place index, so the person can see (and correct) what
was understood before anything is ranked. Nothing is guessed: a budget that is not in the text stays None
and the caller decides the default.
"""

from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

from app import engine
from app.store import RegionData
from pipeline.config import load_business_types


# --------------------------------------------------------------------------------------------- text
def normalize(text: str) -> str:
    """Lowercase, accents stripped, hyphens and slashes between words turned into spaces."""
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").lower()
    text = re.sub(r"(?<=[a-z])[-/](?=[a-z])", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _has_phrase(text: str, phrase: str) -> bool:
    return re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text) is not None


# ------------------------------------------------------------------------------------------ numbers
SCALE = {
    "crores": 1e7,
    "crore": 1e7,
    "cr": 1e7,
    "lakhs": 1e5,
    "lakh": 1e5,
    "lacs": 1e5,
    "lac": 1e5,
    "l": 1e5,
    "billion": 1e9,
    "bn": 1e9,
    "b": 1e9,
    "million": 1e6,
    "m": 1e6,
    "thousand": 1e3,
    "k": 1e3,
}
UNITS_EN = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
    "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "thirty": 30, "forty": 40,
    "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
}
NUMBER_WORDS = set(UNITS_EN) | {"hundred", "half", "a"}

_SCALE_RE = "|".join(sorted(SCALE, key=len, reverse=True))
DIGIT_MONEY = re.compile(
    rf"(?:(?:rs|inr)\.?\s*)?(\d+(?:,\d{{2,3}})*(?:\.\d+)?)\s*({_SCALE_RE})?(?![a-z])",
)
# Dollar amounts from readers abroad: "$10,000", "US$12k", "15,000 USD".
USD_INR_RATE = 84.0
_USD_NUMBER = r"(\d+(?:[.,]\d+)*)\s*(k|thousand|m|million)?"
USD_MONEY = re.compile(
    rf"(?:us\s*\$|\$|usd\s*){_USD_NUMBER}(?![a-z0-9])|{_USD_NUMBER}\s*(?:usd|us dollars?|dollars?)(?![a-z])"
)


def _parse_digits(raw: str) -> float | None:
    raw = raw.strip(".,")
    try:
        return float(raw.replace(",", ""))
    except ValueError:
        return None


def _scale_value(value: float, unit: str | None, has_currency: bool) -> float | None:
    if unit:
        if unit == "k" and not has_currency and value < 10:
            return None
        return value * SCALE[unit]
    if has_currency:
        return value * 1e5 if value < 1_000 else value
    return None


def _words_to_number(words: list[str]) -> float | None:
    """'ten' -> 10, 'twenty five' -> 25, 'half' -> 0.5."""
    total = 0.0
    pending = 0.0
    seen = False
    for w in words:
        if w in UNITS_EN:
            pending += UNITS_EN[w]
        elif w == "hundred":
            total += (pending or 1) * 100
            pending = 0
        elif w == "half":
            pending += 0.5
        elif w == "a":
            continue
        else:
            return None
        seen = True
    total += pending
    return total if seen and total > 0 else None


def money_mentions(text: str) -> list[dict]:
    """Every amount of money in the normalized text with its span: digits ('10L', '15 lakhs', '1.2Cr',
    'INR 10,00,000') and words ('ten lakhs', 'half crore')."""
    found: list[dict] = []
    for m in USD_MONEY.finditer(text):
        raw, unit = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
        value = _parse_digits(raw)
        if value:
            scale = {"k": 1e3, "thousand": 1e3, "m": 1e6, "million": 1e6}.get(unit or "", 1)
            found.append({"value": value * scale * USD_INR_RATE, "start": m.start(), "end": m.end()})
    dollars = [(f["start"], f["end"]) for f in found]
    for m in DIGIT_MONEY.finditer(text):
        if any(m.start() < e and s < m.end() for s, e in dollars):
            continue
        value = _parse_digits(m.group(1))
        if value is None or value <= 0:
            continue
        has_currency = bool(re.match(r"(rs|inr)", m.group(0)))
        unit = m.group(2)
        tail = text[m.end() : m.end() + 10]
        if not unit and re.match(r"\s*(km|meter|m2|months?|years?|days?|people|hours?|%|percent)", tail):
            continue
        if unit == "m" and not has_currency and re.match(r"\s*(away|radius|from)\b", tail):
            continue
        amount = _scale_value(value, unit, has_currency)
        if amount is None:
            continue
        found.append({"value": amount, "start": m.start(), "end": m.end()})

    tokens = list(re.finditer(r"[a-z]+", text))
    i = 0
    while i < len(tokens):
        word = tokens[i].group(0)
        if word not in NUMBER_WORDS or word == "a":
            i += 1
            continue
        j = i
        while j < len(tokens) and tokens[j].group(0) in NUMBER_WORDS:
            j += 1
        if j < len(tokens) and tokens[j].group(0) in SCALE and tokens[j].group(0) not in ("m", "b", "k", "l", "cr"):
            number = _words_to_number([t.group(0) for t in tokens[i:j]])
            if number:
                found.append(
                    {"value": number * SCALE[tokens[j].group(0)], "start": tokens[i].start(), "end": tokens[j].end()}
                )
            i = j + 1
        else:
            i = j
    found.sort(key=lambda f: f["start"])
    out: list[dict] = []
    for f in found:
        if out and f["start"] < out[-1]["end"]:
            continue
        out.append(f)
    return out


RENT_WORDS = ("rent", "rental", "lease")
INCOME_WORDS = ("income", "profit", "revenue", "turnover", "take home", "earnings")
OTHER_MONEY_WORDS = RENT_WORDS + INCOME_WORDS + ("price", "cost", "fee", "salary", "spend", "deposit", "loan", "emi")
BUDGET_WORDS = ("capital", "budget", "funds", "savings", "severance", "invest", "investment", "have")
PER_MONTH = re.compile(r"^\s*(a\s*month|per\s*month|/\s*month|/mo\b|monthly)")

STAFF_PAY = re.compile(
    r"(?:salary|wages?|pay)\s+(?:for\s+|the\s+|a\s+)?(?:\d+\s+)?"
    r"(?:pharmacist|staff|barista|operator|assistant|cashier|helper|employees?)"
)
RENT_ZERO = re.compile(
    r"(?:rent|rental|lease)\s*(?:=|:|to|is)?\s*(?:rs\.?\s*|inr\s*)?(?:0(?![\d.,]*\d)|zero|free)(?![a-z0-9])|"
    r"no rent|rent.free|zero rent"
)


def _last_position(text: str, words: tuple[str, ...]) -> int:
    ends = [m.end() for w in words for m in re.finditer(rf"(?<![a-z0-9]){re.escape(w)}(?![a-z0-9])", text)]
    return max(ends, default=-1)


def _classify_money(text: str, m: dict) -> str:
    before = text[max(0, m["start"] - 40) : m["start"]]
    after = text[m["end"] : m["end"] + 18]
    near_before = " ".join(before.split()[-5:])
    staff = [s.end() for s in STAFF_PAY.finditer(near_before)]
    kinds = {
        "staff": max(staff, default=-1),
        "rent": _last_position(near_before, RENT_WORDS),
        "income": _last_position(near_before, INCOME_WORDS),
        "budget": _last_position(near_before, BUDGET_WORDS),
        "other": _last_position(near_before, tuple(w for w in OTHER_MONEY_WORDS if w not in RENT_WORDS + INCOME_WORDS)),
    }
    kind, position = max(kinds.items(), key=lambda kv: kv[1])
    if position >= 0 and kind != "budget":
        return kind
    if PER_MONTH.match(after):
        return "budget" if position >= 0 else "income"
    return "budget"


PRICE = re.compile(
    r"(?:price|ticket|avg ticket)(?:(?!rent|lease)\D){0,15}?"
    r"(?:(\d+(?:\.\d+)?)\s*k(?![a-z])|(\d{2,5})(?![\d.,]*\d))"
)


def price_inr(norm: str) -> float | None:
    """The selling price in a sentence, e.g. 'price 250' or 'ticket Rs 450'."""
    m = PRICE.search(norm)
    if not m:
        return None
    return float(m.group(1)) * 1000 if m.group(1) else float(m.group(2))


def parse_money(text: str) -> dict:
    """Budget (with an optional range), monthly income target, rent, and staff pay."""
    mentions = money_mentions(text)
    budget: float | None = None
    budget_range: tuple[float, float] | None = None
    income: float | None = None
    rent: float | None = 0.0 if RENT_ZERO.search(text) else None
    staff: float | None = None
    for idx, m in enumerate(mentions):
        kind = _classify_money(text, m)
        if kind == "budget" and budget is None:
            budget = m["value"]
            if idx + 1 < len(mentions):
                nxt = mentions[idx + 1]
                between = text[m["end"] : nxt["start"]]
                if re.fullmatch(r"\s*(-|to)\s*", between):
                    lo = m["value"]
                    hi = nxt["value"]
                    if hi > lo:
                        budget_range = (lo, hi)
                        budget = hi
        elif kind == "income" and income is None:
            income = m["value"]
        elif kind == "rent" and rent is None:
            rent = m["value"]
        elif kind == "staff" and staff is None:
            staff = m["value"]
    if budget is not None and budget_range is None:
        bare = re.search(r"(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l|crores?|cr)", text)
        if bare:
            lo, hi, unit = float(bare.group(1)), float(bare.group(2)), bare.group(3)
            if hi > lo and abs(hi * SCALE[unit] - budget) < 1:
                budget_range = (lo * SCALE[unit], hi * SCALE[unit])
    return {
        "budget_inr": budget,
        "budget_range": budget_range,
        "income_inr": income,
        "rent_inr": rent,
        "staff_inr": staff,
    }


# --------------------------------------------------------------------------------------------- city
CITY_ALIASES: dict[str, tuple[str, ...]] = {
    "chennai": ("chennai", "madras", "maa"),
    "bengaluru": ("bengaluru", "bangalore", "blr"),
    "hyderabad": ("hyderabad", "hyd", "secunderabad"),
    "delhi": ("delhi", "new delhi", "ncr", "del"),
}
# Indian cities that LaunchGrid does not yet serve: stated plainly instead of silently substituting another metro.
OTHER_CITIES = (
    "mumbai", "pune", "kolkata", "ahmedabad", "kochi", "coimbatore", "jaipur", "chandigarh",
    "indore", "surat", "nagpur", "visakhapatnam", "vizag", "lucknow", "thiruvananthapuram",
    "mysuru", "mysore", "madurai", "bhopal", "patna", "vadodara", "nashik", "guwahati",
    "bhubaneswar", "noida", "gurugram", "gurgaon", "faridabad", "thane", "navi mumbai",
)
TOWARD = ("in", "at", "around", "near", "to", "city", "metro", "area", "zone")
AWAY = ("from", "except", "not", "outside", "excluding")
_EITHER = re.compile(r"(?<![a-z])(or|and|vs|versus)(?![a-z])")


def detect_city(text: str, available: list[str]) -> dict:
    """The supported Indian metro the text points at."""
    scored: list[tuple[float, int, str]] = []
    for cid, aliases in CITY_ALIASES.items():
        if cid not in available:
            continue
        for alias in aliases:
            for m in re.finditer(rf"(?<![a-z]){re.escape(alias)}(?![a-z])", text):
                prev = re.split(r"[,.;!?]", text[max(0, m.start() - 24) : m.start()])[-1].split()[-3:]
                score = 1.0
                if any(w in TOWARD for w in prev):
                    score += 2
                if any(w in AWAY for w in prev):
                    score -= 2
                if prev and prev[-1] in ("zone", "ward", "road", "street", "nagar"):
                    score -= 3
                scored.append((score, m.start(), cid))
    unsupported = None
    for name in OTHER_CITIES:
        m = re.search(rf"(?<![a-z]){re.escape(name)}(?![a-z])", text)
        if m:
            prev = re.split(r"[,.;!?]", text[max(0, m.start() - 24) : m.start()])[-1].split()[-3:]
            if any(w in TOWARD for w in prev) or not scored:
                unsupported = name.title()
                break
    if not scored:
        return {"city_id": None, "unsupported_city": unsupported}
    best = max(scored, key=lambda s: (s[0], s[1]))
    if best[0] <= 0:
        return {"city_id": None, "unsupported_city": unsupported}
    mentions = sorted((s for s in scored if s[0] > 0), key=lambda s: s[1])
    either = []
    for a, b in zip(mentions, mentions[1:], strict=False):
        if a[2] != b[2] and _EITHER.search(text[a[1] : b[1]]):
            either += [a[2], b[2]]
    lead = either[0] if best[2] in either else best[2]
    return {
        "city_id": lead,
        "unsupported_city": unsupported if best[0] < 3 else None,
        "other_city_ids": [c for c in dict.fromkeys(either) if c != lead],
    }


# --------------------------------------------------------------------------------------------- area
AREA_KINDS = {"zone": 0, "ward": 1, "area": 2, "market": 3, "mall": 3, "station": 3, "campus": 3,
              "hospital": 4, "attraction": 3}
GENERIC_NAMES = {
    "market", "city", "new", "central", "north", "south", "east", "west",
    "nagar", "colony", "layout", "sector", "block", "phase", "road", "street",
    "campus", "station", "school", "office", "hospital", "park", "plaza",
}
AMBIGUOUS_NAMES: set[str] = {"central", "park", "fort", "city", "cantonment"}
LOCATION_CUES = ("in", "at", "near", "around", "area", "zone", "ward", "locality", "close to", "next to")


def detect_area(text: str, region: RegionData) -> dict | None:
    """Longest zone / ward / landmark name in the text, from this city's own place index."""
    found = detect_areas(text, region)
    return found[0] if found else None


def detect_areas(text: str, region: RegionData) -> list[dict]:
    """The area the text is about, then every other one it offers as an alternative."""
    city_words = {normalize(a) for aliases in CITY_ALIASES.values() for a in aliases}
    hits: list[tuple[int, int, int, int, dict]] = []
    for entry in engine._place_index(region):
        kind = entry["kind"]
        if kind not in AREA_KINDS:
            continue
        name = normalize(entry["name"])
        if len(name) < 4 or name in GENERIC_NAMES:
            continue
        for m in re.finditer(rf"(?<![a-z]){re.escape(name)}(?![a-z])", text):
            prev = text[max(0, m.start() - 16) : m.start()].split()[-1:]
            explicit = bool(prev) and prev[0] in ("zone", "ward", "locality")
            if name in city_words and not explicit:
                continue
            if name in AMBIGUOUS_NAMES and not (prev and prev[0] in LOCATION_CUES):
                continue
            wants_ward = bool(prev) and prev[0] == "ward"
            rank = AREA_KINDS[kind]
            if wants_ward and kind == "zone":
                rank = 5
            zone = None
            if kind != "zone":
                sub = entry.get("subtitle") or ""
                zone = sub.split("·")[-1].strip() if "·" in sub and kind == "ward" else None
            shown = kind if kind in ("zone", "ward") else ("ward" if kind == "area" else "landmark")
            hits.append(
                (
                    len(name),
                    -rank,
                    m.start(),
                    m.end(),
                    {
                        "name": entry["name"],
                        "kind": shown,
                        "zone": entry["name"] if kind == "zone" else zone,
                        "position": tuple(entry["position"]),
                    },
                )
            )
    if not hits:
        return []
    hits.sort(key=lambda h: (-h[0], -h[1]))
    kept: list[tuple[int, int, int, int, dict]] = []
    for hit in hits:
        if all(hit[3] <= k[2] or k[3] <= hit[2] for k in kept):
            kept.append(hit)
    lead = kept[0]
    others = []
    for hit in sorted(kept[1:], key=lambda h: h[2]):
        between = text[min(hit[3], lead[3]) : max(hit[2], lead[2])]
        if _EITHER.search(between) and hit[4]["name"] != lead[4]["name"]:
            others.append(hit)
    ordered = sorted([lead, *others], key=lambda h: h[2]) if others else [lead]
    return [h[4] for h in ordered][:5]


NEAR_ANCHOR_WORDS: dict[str, tuple[str, ...]] = {
    "campus": ("campus", "campuses", "university", "universities", "college", "colleges", "institute"),
    "school": ("school", "schools"),
    "market": ("market", "markets", "bazaar", "mandi"),
    "mall": ("mall", "malls", "shopping centre", "shopping center"),
    "office": ("office", "offices", "it park", "tech park", "business park"),
    "station": ("station", "stations", "metro", "metro station", "railway station", "bus terminus"),
    "hospital": ("hospital", "hospitals", "medical centre", "medical center"),
}
NEAR_CUES = ("near", "around", "next to", "close to", "by")
_WORD_TO_KIND = {w: kind for kind, words in NEAR_ANCHOR_WORDS.items() for w in words}


def _alternation(words) -> str:
    return "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True))


_NEAR_ANCHOR = re.compile(
    rf"(?<![a-z0-9])(?:{_alternation(NEAR_CUES)})\s+(?:(?:a|an|the)\s+)?({_alternation(_WORD_TO_KIND)})"
    r"(?![a-z0-9])",
    re.IGNORECASE,
)
_FOLLOWERS = {"in", "at", "and", "or", "for", "that", "with", "so", "please", "only", "under", "within"}


def detect_near_anchor(text: str | None) -> str | None:
    """The kind of place the text wants to be near ('near campus' -> 'campus'), or None."""
    if not text:
        return None
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    for m in _NEAR_ANCHOR.finditer(plain):
        nxt = re.match(r"\s+([^\s,.;:!?]+)", plain[m.end() :])
        word = nxt.group(1) if nxt else ""
        if word and word.lower() not in _FOLLOWERS and (word[0].isupper() or word.isdigit()):
            continue
        return _WORD_TO_KIND[m.group(1).lower()]
    return None


def parse_distance_km(text: str) -> float | None:
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:km|kilomet(?:er|re)s?)(?![a-z])", text)
    if not m:
        return None
    value = float(m.group(1))
    return value if 0 < value <= 50 else None


# ----------------------------------------------------------------------------------------- business
BUSINESS_SYNONYMS: dict[str, tuple[str, ...]] = {
    "laundry": ("laundry", "dry cleaning", "dry cleaner", "wash and fold", "wash & fold", "laundromat"),
    "pharmacy": ("pharmacy", "chemist", "chemist shop", "medical store", "drugstore"),
    "coffee_shop": ("coffee shop", "cafe", "coffee", "tea shop", "chai cafe", "specialty coffee"),
    "eatery": ("eatery", "restaurant", "tiffin centre", "tiffin center", "diner", "food outlet", "fast food", "catering"),
    "bakery": ("bakery", "bakehouse", "cake shop", "pastry shop", "patisserie"),
    "grocery": ("kirana", "kirana store", "grocery", "grocery store", "supermarket", "minimarket", "mini market", "provision store"),
    "barbershop": ("barbershop", "barber shop", "barber", "mens salon", "grooming"),
    "print_copy": ("photocopy", "xerox", "print shop", "print copy", "stationery", "copy centre"),
    "moto_repair": ("two wheeler workshop", "two wheeler repair", "bike repair", "bike workshop", "motorcycle workshop", "scooter repair"),
    "phone_counter": ("mobile store", "mobile shop", "phone repair", "mobile accessories", "phone counter", "gadget store"),
    "beauty_salon": ("beauty salon", "beauty parlour", "beauty parlor", "salon", "spa", "nail studio", "makeup studio"),
    "vehicle_wash": ("car wash", "carwash", "bike wash", "vehicle wash", "detailing"),
    "tutoring": ("coaching centre", "coaching center", "tuition centre", "tuition center", "tutoring", "test prep"),
    "pet_shop": ("pet shop", "pet store", "pet grooming", "pet supplies"),
    "building_supply": ("hardware store", "building supply", "building materials", "electrical hardware", "plumbing hardware"),
    "digital_printing": ("digital printing", "flex printing", "signage", "banner printing", "printing press"),
}
SECTORS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "food": (("food", "f&b", "fnb", "culinary", "dining"), ("eatery", "coffee_shop", "bakery")),
    "automotive": (("automotive", "two wheeler", "vehicle"), ("moto_repair", "vehicle_wash")),
    "personal_care": (("personal care", "grooming"), ("beauty_salon", "barbershop")),
    "education": (("education", "coaching", "tuition"), ("tutoring",)),
    "health": (("health", "healthcare", "medical"), ("pharmacy",)),
    "retail": (("retail", "shop", "store"), ("grocery", "phone_counter", "building_supply")),
}
NEGATION = re.compile(r"(?:not|no|except|other than|besides|avoid|excluding)\s+(?:a\s+|an\s+|open\s+)?$")

COVERED_BY: dict[str, str] = {
    **dict.fromkeys(("fast_food_outlet", "healthy_food_bar", "family_restaurant", "seafood_restaurant", "pizza_pasta_bistro"), "eatery"),
    **dict.fromkeys(("scenic_cafe",), "coffee_shop"),
    **dict.fromkeys(("donut_pastry_patisserie",), "bakery"),
    "self_service_laundry": "laundry",
    "nail_lash_studio": "beauty_salon",
    "mua_bridal_studio": "beauty_salon",
    "tire_patch_nitrogen": "moto_repair",
    "exam_prep_academy": "tutoring",
    "pet_grooming_salon": "pet_shop",
}
UNSCORED_WORDS: dict[str, tuple[str, ...]] = {
    "beverage_kiosk": ("juice bar", "bubble tea", "milkshake bar", "smoothie bar"),
    "fresh_produce": ("vegetable stall", "fruit stall", "fresh produce", "greengrocer"),
    "pg_hostel": ("pg hostel", "paying guest", "boarding house", "co living"),
    "medical_clinic": ("dental clinic", "dentist", "medical clinic", "polyclinic", "diagnostic centre"),
    "car_workshop": ("car workshop", "car repair", "auto repair", "car garage"),
    "car_rental": ("car rental", "self drive rental"),
    "motorbike_rental": ("bike rental", "motorbike rental", "scooter rental"),
    "parcel_agent": ("courier franchise", "parcel agent", "shipping centre"),
    "tailor": ("tailor", "boutique tailoring", "alterations"),
    "clothing_shop": ("clothing store", "clothes shop", "boutique", "fashion store", "apparel store"),
    "gym": ("gym", "fitness centre", "fitness center"),
    "daycare": ("daycare", "day care", "creche", "preschool"),
    "frozen_food": ("frozen food", "cold storage retail"),
    "homestay": ("homestay", "guest house", "guesthouse"),
    "hotel_budget": ("budget hotel", "open a hotel", "hotel business"),
    "computer_shop": ("computer shop", "laptop repair", "pc store"),
    "furniture_shop": ("furniture store", "furniture shop"),
    "photo_studio": ("photo studio", "photography studio"),
    "flower_gift": ("florist", "flower shop", "gift shop"),
    "sport_court": ("turf arena", "badminton court", "pickleball court", "futsal"),
    "shoe_laundry": ("shoe cleaning", "shoe laundry"),
    "optical_shop": ("optical shop", "eyewear store"),
    "vet_clinic": ("vet clinic", "veterinary clinic"),
    "coworking_space": ("coworking", "coworking space"),
}
_VAGUE = {"bakery", "eatery", "coffee shop", "bank agent", "food workshop", "meeting space", "main roads"}
_NEAR_BEFORE = re.compile(r"(?<![a-z])(?:near|around|next to|close to|by)\s+(?:(?:a|an|the)\s+)?$")


@lru_cache
def _unscored_phrases() -> list[tuple[str, str]]:
    out: dict[str, str] = {}
    for bt in load_business_types():
        if bt.get("in_hackathon_scope"):
            continue
        for part in re.split(r"[()/&,;—–]| - ", bt["name"]):
            phrase = normalize(part)
            if len(phrase.split()) >= 2 and len(phrase) >= 8 and phrase not in _VAGUE:
                out.setdefault(phrase, bt["id"])
        for word in UNSCORED_WORDS.get(bt["id"], ()):
            out[normalize(word)] = bt["id"]
    return sorted(out.items(), key=lambda kv: len(kv[0]), reverse=True)


def detect_unscored(text: str, available: set[str]) -> dict | None:
    skip = [
        (m.start(), m.end())
        for bid, words in BUSINESS_SYNONYMS.items()
        if bid in available
        for w in words
        for m in re.finditer(rf"(?<![a-z]){re.escape(normalize(w))}(?![a-z])", text)
    ]
    best: tuple[int, int, str, str] | None = None
    for phrase, bid in _unscored_phrases():
        if bid in available:
            continue
        for m in re.finditer(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text):
            if any(s <= m.start() and m.end() <= e for s, e in skip):
                continue
            if _NEAR_BEFORE.search(text[: m.start()]) or NEGATION.search(text[max(0, m.start() - 28) : m.start()]):
                skip.append((m.start(), m.end()))
                continue
            if best is None or m.start() < best[0]:
                best = (m.start(), m.end(), phrase, bid)
            break
    if best is None:
        return None
    covered = COVERED_BY.get(best[3])
    return {
        "term": best[2],
        "business_type_id": best[3],
        "covered_by": covered if covered in available else None,
        "span": (best[0], best[1]),
    }


def detect_business(text: str, available: set[str]) -> dict:
    unscored = detect_unscored(text, available)
    phrases: list[tuple[str, tuple[str, ...], str]] = []
    for bid, words in BUSINESS_SYNONYMS.items():
        if bid in available:
            phrases.extend((normalize(w), (bid,), "type") for w in words)
    for sector, (words, bids) in SECTORS.items():
        ids = tuple(b for b in bids if b in available)
        if ids:
            phrases.extend((normalize(w), ids, sector) for w in words)
    phrases.sort(key=lambda p: len(p[0]), reverse=True)
    taken: list[tuple[int, int]] = [unscored.pop("span")] if unscored else []
    wanted: list[str] = []
    excluded: list[str] = []
    sectors: list[str] = []
    for phrase, ids, tag in phrases:
        for m in re.finditer(rf"(?<![a-z]){re.escape(phrase)}(?![a-z])", text):
            if any(m.start() < e and s < m.end() for s, e in taken):
                continue
            taken.append((m.start(), m.end()))
            before = text[max(0, m.start() - 28) : m.start()]
            target = excluded if NEGATION.search(before) else wanted
            for bid in ids:
                if bid not in target:
                    target.append(bid)
            if tag != "type" and target is wanted and tag not in sectors:
                sectors.append(tag)
    if unscored:
        if unscored["covered_by"] and unscored["covered_by"] not in wanted:
            wanted.append(unscored["covered_by"])
        if sectors:
            wanted = [b for b in wanted if b == unscored["covered_by"]]
            sectors = []
    wanted = [b for b in wanted if b not in excluded]
    return {
        "business_ids": wanted,
        "excluded_business_ids": excluded,
        "sectors": sectors,
        "unscored_business": unscored,
    }


# ------------------------------------------------------------------------------------ goals, profile
GOALS: dict[str, tuple[str, ...]] = {
    "long_term": ("long term", "sustainable", "lasting"),
    "fast_payback": ("quick payback", "fast payback", "fast break even", "quick roi"),
    "side_income": ("side hustle", "side business", "part time", "after work", "evenings only", "weekends only"),
    "passive": ("passive", "autopilot", "hands off", "managed by staff"),
    "full_time": ("full time", "main business", "primary income"),
    "beginner": ("first time", "beginner", "no experience", "new founder"),
    "low_risk": ("low risk", "safe", "conservative", "minimal risk"),
    "high_risk": ("high risk", "aggressive", "high growth"),
}
SKILLS: dict[str, tuple[str, ...]] = {
    "cooking": ("can cook", "chef", "cooking", "culinary", "baker"),
    "beauty": ("hairdresser", "stylist", "makeup artist", "beautician", "barber"),
    "teaching": ("teacher", "tutor", "lecturer", "educator", "teaching"),
    "service": ("mechanic", "technician", "repair experience"),
    "retail": ("retail experience", "sales", "shopkeeper", "merchant"),
    "health": ("pharmacist", "pharmacy degree", "nurse", "healthcare"),
    "admin": ("graphic designer", "designer", "admin", "accountant", "operations"),
}
ASSETS: dict[str, tuple[str, ...]] = {
    "owns_space": ("own space", "own shop", "own premises", "own storefront", "rent free", "no rent"),
    "owns_motorbike": ("own a motorbike", "own motorbike", "own two wheeler", "own scooter"),
    "owns_car": ("own a car", "own car"),
}


def detect_profile(text: str, money: dict) -> tuple[dict, list[str]]:
    goals = [g for g, words in GOALS.items() if any(_has_phrase(text, w) for w in words)]
    profile: dict = {}
    skills = [s for s, words in SKILLS.items() if any(_has_phrase(text, w) for w in words)]
    if skills:
        profile["skills"] = skills
    assets = [a for a, words in ASSETS.items() if any(_has_phrase(text, w) for w in words)]
    rent = money.get("rent_inr")
    if rent == 0 and "owns_space" not in assets:
        assets.append("owns_space")
    elif rent and "owns_space" not in assets:
        profile["monthly_rent_inr"] = rent
    if assets:
        profile["assets"] = assets
    if "passive" in goals:
        profile["time"] = "passive"
    elif "side_income" in goals:
        profile["time"] = "part_time"
    elif "full_time" in goals:
        profile["time"] = "full_time"
    if "high_risk" in goals:
        profile["risk"] = "high"
    elif {"low_risk", "beginner", "long_term"} & set(goals):
        profile["risk"] = "low"
    payback = re.search(r"(?:payback|break even|bep)\D{0,20}?(\d{1,2})\s*(months?|years?)", text)
    if payback:
        months = int(payback.group(1)) * (12 if payback.group(2).startswith("year") else 1)
        profile["payback_months"] = max(6, min(48, months))
    elif "fast_payback" in goals:
        profile["payback_months"] = 12
    if money.get("income_inr"):
        profile["income_target_inr"] = money["income_inr"]
    return profile, goals


def detect_language(text: str) -> str:
    """LaunchGrid operates in English across Indian metropolitan regions."""
    _ = text
    return "en"


FIND_WORDS = re.compile(r"\b(where|location|spot|best area|best locality)\b")
WHAT_WORDS = re.compile(r"\b(what business|which business|business idea|what should i open)\b")


def parse_intent(text: str, regions: dict[str, RegionData], default_city: str | None = None) -> dict:
    """Structured inputs from one free-text sentence. Fields the text does not mention stay empty."""
    norm = normalize(text or "")
    available = list(regions)
    city = detect_city(norm, available)
    city_id = city["city_id"]
    city_source = "text" if city_id else "default"
    if not city_id:
        city_id = default_city if default_city in regions else (available[0] if available else None)
    region = regions.get(city_id) if city_id else None

    money = parse_money(norm)
    areas = detect_areas(norm, region) if region else []
    area = areas[0] if areas else None
    business = detect_business(norm, set(region.business_types) if region else set())
    profile, goals = detect_profile(norm, money)

    mode_hint = None
    if len(business["business_ids"]) == 1 and FIND_WORDS.search(norm) and not WHAT_WORDS.search(norm):
        mode_hint = "find_location"
    elif WHAT_WORDS.search(norm) or money["budget_inr"]:
        mode_hint = "recommend"

    budget = money["budget_inr"]
    if budget is not None and not (1e5 <= budget <= 5e8):
        budget = None
    return {
        "city_id": city_id,
        "city_source": city_source,
        "other_city_ids": city.get("other_city_ids", []),
        "unsupported_city": city["unsupported_city"],
        "budget_inr": budget,
        "budget_range": list(money["budget_range"]) if money["budget_range"] and budget else None,
        "rent_inr": money["rent_inr"],
        "area": {**area, "position": list(area["position"])} if area else None,
        "other_areas": [{**a, "position": list(a["position"])} for a in areas[1:]],
        "max_distance_km": parse_distance_km(norm),
        "near_anchor_type": detect_near_anchor(text),
        "business_ids": business["business_ids"],
        "excluded_business_ids": business["excluded_business_ids"],
        "unscored_business": business["unscored_business"],
        "language": detect_language(norm),
        "sectors": business["sectors"],
        "goals": goals,
        "profile": profile,
        "mode_hint": mode_hint,
    }
