"""S07b: LLM check of the rule labels that the Phase 0 audit found weak (kirana store ~50 % and photocopy
~10–70 % precise), plus the vehicle-repair and hair places the rules could not split.

Reads and rewrites interim/<region>/poi_classified.parquet. The rule result is kept in rule_* columns, so the
step can run again (from the cache, free) and `classify` resets it. Outputs for review:

  processed/<region>/audit/llm_classify.csv          every decision (rule label, LLM label, confidence)
  processed/<region>/audit/llm_classify_review.csv   a stratified sample of up to 300 to check by hand

Needs GEMINI_API_KEY or OPENAI_API_KEY; skipped otherwise. LLM_CLASSIFY_MODEL (default LLM_PRIMARY_MODEL or
"gemini-helium" for Gemini) and LLM_CLASSIFY_REASONING_EFFORT (default "low") pick the model.
CLASSIFY_LLM_MAX_POIS (default 6000) stops a run that would send more uncached places than that.
"""

from __future__ import annotations

import json
import time

import pandas as pd

from pipeline import llm_classify
from pipeline.config import BACKEND_DIR, Region, interim_dir, load_poi_mapping, processed_dir
from pipeline.env import get_secret

CACHE_PATH = BACKEND_DIR / "data" / "interim" / "_llm" / "classify_cache.jsonl"
REVIEW_SIZE = 300
RULE_COLUMNS = ("business_id", "substitute", "basis")
LLM_COLUMNS = ("llm_group", "llm_label", "llm_confidence")


GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"
DEFAULT_GEMINI_MODEL = "gemini-helium"


def _client(model: str, effort: str, use_gemini: bool):
    from openai import OpenAI  # imported here so the rest of the pipeline never needs the key

    if use_gemini:
        client = OpenAI(
            api_key=get_secret("GEMINI_API_KEY"),
            base_url=GEMINI_BASE_URL,
            max_retries=3,
            timeout=120,
            default_headers={"User-Agent": "aistudio-build"},
        )
    else:
        client = OpenAI(api_key=get_secret("OPENAI_API_KEY"), max_retries=3, timeout=120)

    def complete(messages: list[dict], schema: dict) -> tuple[dict, tuple[int, int]]:
        kwargs = {"reasoning_effort": effort} if effort else {}
        response = client.chat.completions.create(
            model=model, messages=messages, response_format={"type": "json_schema", "json_schema": schema}, **kwargs
        )
        usage = response.usage
        tokens = (getattr(usage, "prompt_tokens", 0) or 0, getattr(usage, "completion_tokens", 0) or 0)
        return json.loads(response.choices[0].message.content or "{}"), tokens

    return complete


def _reset(df: pd.DataFrame) -> pd.DataFrame:
    """Back to the rule output, whether or not this step ran before."""
    if "rule_business_id" in df:
        for c in RULE_COLUMNS:
            df[c] = df[f"rule_{c}"]
    else:
        for c in RULE_COLUMNS:
            df[f"rule_{c}"] = df[c]
    for c in LLM_COLUMNS:
        df[c] = None
    return df


def _review_sample(decided: pd.DataFrame) -> pd.DataFrame:
    """Up to REVIEW_SIZE rows, at least 30 per group where possible, the rest proportional to group size."""
    parts = []
    sizes = decided["llm_group"].value_counts()
    for group, n in sizes.items():
        take = min(n, max(30, round(REVIEW_SIZE * n / len(decided))))
        parts.append(decided[decided["llm_group"] == group].sample(take, random_state=7))
    sample = pd.concat(parts).head(REVIEW_SIZE)
    sample = sample.assign(your_label="", note="")
    return sample


def run(region: Region) -> None:
    out = interim_dir(region.id)
    path = out / "poi_classified.parquet"
    df = _reset(pd.read_parquet(path))
    mapping = load_poi_mapping()
    groups = llm_classify.load_groups(mapping)
    substitutes = set(mapping.get("substitutes", {}))

    gemini_key = get_secret("GEMINI_API_KEY")
    openai_key = get_secret("OPENAI_API_KEY")
    if not gemini_key and not openai_key:
        df.to_parquet(path, index=False)
        print("  skipped: GEMINI_API_KEY and OPENAI_API_KEY are not set (rule labels kept)")
        return
    use_gemini = bool(gemini_key) and (not openai_key or (get_secret("LLM_PRIMARY") or "").lower() in ("", "gemini", "google"))
    model = get_secret("LLM_CLASSIFY_MODEL") or get_secret("LLM_PRIMARY_MODEL") or (DEFAULT_GEMINI_MODEL if use_gemini else "")
    if not model:
        raise SystemExit("Set LLM_CLASSIFY_MODEL or LLM_PRIMARY_MODEL in backend/.env")
    effort = get_secret("LLM_CLASSIFY_REASONING_EFFORT") or "low"
    effort = "" if effort == "default" else effort
    cache = llm_classify.Cache(CACHE_PATH)

    # Budget guard before any call.
    uncached = 0
    for g in groups:
        cand = df[g.mask(df)]
        keys = {llm_classify.cache_key(model, g, r.name, r.brand, r.raw_category) for r in cand.itertuples(index=False)}
        uncached += sum(1 for k in keys if cache.get(k) is None)
    limit = int(get_secret("CLASSIFY_LLM_MAX_POIS") or 6000)
    if uncached > limit:
        raise SystemExit(f"{uncached:,} uncached places exceed CLASSIFY_LLM_MAX_POIS={limit:,}; raise it to proceed")

    complete = _client(model, effort, use_gemini=use_gemini)
    started = time.perf_counter()
    total = llm_classify.Usage()
    for g in groups:
        cand = df[g.mask(df)]
        if cand.empty:
            continue
        decisions, usage = llm_classify.label(cand, g, complete, model, cache)
        changed = llm_classify.apply(df, g, decisions, model, substitutes)
        total.requests += usage.requests
        total.input_tokens += usage.input_tokens
        total.output_tokens += usage.output_tokens
        total.missing += usage.missing
        got = df[df["llm_group"] == g.name]
        flow = (
            got.assign(rule=got["rule_business_id"].fillna("—"), to=got["llm_label"])
            .groupby(["rule", "to"])
            .size()
            .sort_values(ascending=False)
            .head(6)
        )
        flow_text = ", ".join(f"{a}→{b} {n}" for (a, b), n in flow.items())
        low = int((got["llm_confidence"] == "low").sum())
        print(
            f"  {g.name:14s} {len(cand):5,} candidates, {len(got):5,} labelled, {changed:5,} changed class, "
            f"{low:4,} low-confidence kept as rules · {flow_text}"
        )

    df.to_parquet(path, index=False)
    audit = processed_dir(region.id, "audit")
    audit.mkdir(parents=True, exist_ok=True)
    decided = df[df["llm_group"].notna()]
    cols = [
        "llm_group",
        "source",
        "id",
        "name",
        "brand",
        "raw_category",
        "rule_business_id",
        "rule_substitute",
        "llm_label",
        "llm_confidence",
        "business_id",
        "substitute",
    ]
    decided[cols].to_csv(audit / "llm_classify.csv", index=False)
    if len(decided):
        _review_sample(decided)[[*cols, "your_label", "note"]].to_csv(audit / "llm_classify_review.csv", index=False)
    print(
        f"  {model} (reasoning {effort or 'default'}): {total.requests} requests, {total.input_tokens:,} input + "
        f"{total.output_tokens:,} output tokens, {total.missing} unanswered, {time.perf_counter() - started:,.1f}s"
    )
