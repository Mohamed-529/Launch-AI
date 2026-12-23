from __future__ import annotations

import json
import logging
import math
from collections.abc import AsyncIterator
from typing import get_args

import numpy as np
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from app import agent, engine, plan
from app.agent import intent, revise
from app.agent.llm import get_chat_llm, get_llm
from app.config import get_settings
from app.schemas import (
    AgentDiscussRequest,
    AgentRunRequest,
    AnchorPoint,
    AnchorType,
    BusinessPlanRequest,
    BusinessType,
    CalibrateRequest,
    CalibrationResult,
    CellLayerResponse,
    CityProfile,
    CompareCitiesRequest,
    CompareCitiesResponse,
    CompareRequest,
    DossierRequest,
    IntentRequest,
    IntentResult,
    PoiPoint,
    RecommendationItem,
    ReviseDocumentRequest,
    SearchPlaceResult,
    SpotFieldContext,
    SpotFieldContextRequest,
)
from app.store import RegionData, get_regions
from pipeline.vocabulary import load_vocabulary, normalized_business_types

settings = get_settings()


def _log_to_console() -> None:
    """Print the app's own log lines next to uvicorn's: one line per agent run saying which LLM
    provider answered, how many tokens it took and whether the narrative was accepted.

    uvicorn sets up only its own loggers, so without a handler here everything below WARNING is dropped.
    """
    logger = logging.getLogger("citylyst")
    if logger.handlers:  # a reload or a second import
        return
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s:     %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


_log_to_console()

app = FastAPI(
    title="Citylyst API",
    version="0.3.0",
    description="Spatial scoring engine and agent for Citylyst. Numbers come from the offline pipeline; "
    "the agent narrates them with an LLM (OpenAI and DeepSeek in turn, OpenRouter as fallback) whose numbers "
    "are checked against the tool outputs, or with template text when no LLM is available.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex or None,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
# The cell layers and dossiers are large JSON; Starlette leaves text/event-stream (the agent) uncompressed.
app.add_middleware(GZipMiddleware, minimum_size=1024)


def _region(city_id: str) -> RegionData:
    region = get_regions().get(city_id)
    if region is None:
        raise HTTPException(404, f"Unknown city '{city_id}'. Available: {', '.join(get_regions()) or 'none'}")
    return region


def _business(region: RegionData, business_id: str) -> dict:
    bt = region.business_types.get(business_id)
    if bt is None:
        raise HTTPException(404, f"Unknown business type '{business_id}'")
    return bt


def _finite_json(value):
    """Non-finite floats as text: JSON has no NaN or Infinity, and the encoder raises on them."""
    if isinstance(value, dict):
        return {k: _finite_json(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_finite_json(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    return value


@app.exception_handler(RequestValidationError)
async def _validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI's default 422 echoes the rejected input, and an echoed NaN turns the 422 into a 500."""
    return JSONResponse(status_code=422, content={"detail": _finite_json(jsonable_encoder(exc.errors()))})


def _jsonable(value):
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    if isinstance(value, np.generic):
        return value.item()
    return value


@app.get("/health")
def health() -> dict:
    regions = get_regions()
    llm = get_llm()
    chat = get_chat_llm()
    return {
        "status": "ok",
        "regions": {rid: r.manifest["artifact_version"] for rid, r in regions.items()},
        "agent": {
            "narration": "llm" if llm else "template",
            "providers": llm.label if llm else None,
            "chat": chat.label if chat else None,  # None: the chat uses `providers`
            "status": (chat or llm).status() if llm else [],
        },
    }


@app.get("/cities")
def cities() -> list[dict]:
    return [{"id": r.id, "name": r.city["name"], "readiness": r.readiness["status"]} for r in get_regions().values()]


@app.get("/cities/{city_id}", response_model=CityProfile)
def city_profile(city_id: str) -> dict:
    region = _region(city_id)
    city = dict(region.city)
    city.pop("citations", None)
    city["featured_areas"] = engine.featured_areas(region)
    return city


@app.get("/business-types", response_model=list[BusinessType])
def business_types() -> list[dict]:
    regions = list(get_regions().values())
    if not regions:
        return []
    return [engine.business_type_out(bt) for bt in regions[0].business_types.values()]


@app.get("/vocabulary")
def vocabulary() -> dict:
    """Controlled vocabulary: sectors, factor groups, drivers, anchor types, enums and unit conventions."""
    return load_vocabulary()


@app.get("/catalog/business-types")
def business_catalog(sector: str | None = None) -> list[dict]:
    """Every configured business type, normalised (canonical drivers, sector labels); `scored` tells whether
    the pipeline produces scores for it yet."""
    served = {bid for region in get_regions().values() for bid in region.business_types}
    items = [dict(bt, scored=bt["business_id"] in served) for bt in normalized_business_types()]
    return [bt for bt in items if sector is None or bt["sector"] == sector]


MAP_ANCHOR_TYPES = set(get_args(AnchorType))


@app.get("/cities/{city_id}/anchors", response_model=list[AnchorPoint])
def anchors(city_id: str) -> list[dict]:
    """The anchors drawn on the map (largest per type). The agent counts every anchor; see engine.anchors_near."""
    region = _region(city_id)
    shown = region.anchors[region.anchors["on_map"] & region.anchors["anchor_type"].isin(MAP_ANCHOR_TYPES)]
    return [
        {
            "id": a.anchor_id,
            "name": a.name if isinstance(a.name, str) else "Unnamed",
            "type": a.anchor_type,
            "position": (round(a.lon, 6), round(a.lat, 6)),
        }
        for a in shown.itertuples(index=False)
    ]


@app.get("/cities/{city_id}/search", response_model=list[SearchPlaceResult])
def search_places(city_id: str, q: str = Query(default=""), limit: int = Query(default=8, ge=1, le=20)) -> list[dict]:
    """Fast local search over districts, kelurahan, kecamatan, campuses, markets, malls, and transit stations."""
    region = _region(city_id)
    return _jsonable(engine.search_places(region, query=q, limit=limit))


@app.post("/compare-cities", response_model=CompareCitiesResponse)
def compare_cities_endpoint(body: CompareCitiesRequest) -> dict:
    """Compare open opportunities and service deserts across all built cities."""
    regions = get_regions()
    if not regions:
        raise HTTPException(404, "No regions loaded.")
    if body.business_id:
        any_region = next(iter(regions.values()))
        _business(any_region, body.business_id)
    return _jsonable(
        engine.compare_cities(regions, body.business_id, body.budget_idr, body.profile, city_ids=body.cities)
    )


@app.get("/cities/{city_id}/cells", response_model=CellLayerResponse)
def cells(city_id: str, business: str = Query(...)) -> dict:
    region = _region(city_id)
    _business(region, business)
    frame = region.scores[business]
    return {
        "city": region.id,
        "business_id": business,
        "feasibility_threshold_pct": engine.FEASIBILITY_THRESHOLD_PCT,
        "cells": [
            {
                "h3_index": cell,
                "area_name": r.area_name,
                "feasibility": engine.demand_score(r.feasibility_percentile),
                "expected_count": round(float(r.expected_count), 2),
                "existing_count": int(round(r.existing_count)),
                "gap": round(float(r.gap), 2),
                "eligible": bool(r.eligible),
                "confidence": r.confidence_level,
            }
            for cell, r in zip(frame.index, frame.itertuples(index=False), strict=True)
        ],
    }


@app.get("/cities/{city_id}/competitors", response_model=list[PoiPoint])
def competitors(city_id: str, business: str = Query(...)) -> list[dict]:
    region = _region(city_id)
    _business(region, business)
    poi = region.poi[region.poi["business_id"] == business]
    return [
        {
            "id": p.poi_id,
            "label": p.name if isinstance(p.name, str) else "Unnamed",
            "position": (round(p.lon, 6), round(p.lat, 6)),
            "h3_index": p.h3_index,
        }
        for p in poi.itertuples(index=False)
    ]


# exclude_none: optional fields such as special_requirements[].source_url are omitted, not null.
@app.post("/cities/{city_id}/dossier", response_model=RecommendationItem | None, response_model_exclude_none=True)
def dossier(city_id: str, body: DossierRequest) -> dict | None:
    region = _region(city_id)
    _business(region, body.business_id)
    item = engine.build_item(region, body.business_id, body.h3_index, body.budget_idr, body.profile, home=body.home)
    if item is not None:  # a spot opened from the map or a shared link explains its index like a ranked one
        item["scores"]["opportunity"] = engine.opportunity_for_item(
            region, item, body.budget_idr, body.profile, engine.ranking_basis(body.profile)
        )
    return item


@app.post("/cities/{city_id}/compare")
def compare(city_id: str, body: CompareRequest) -> dict:
    region = _region(city_id)
    _business(region, body.business_id)
    result = engine.compare(region, body.business_id, body.h3_a, body.h3_b, body.budget_idr, body.profile)
    if result is None:
        raise HTTPException(404, "One of the cells is not scored for this business type.")
    return _jsonable(result)


@app.post("/cities/{city_id}/field-context", response_model=SpotFieldContext, response_model_exclude_none=True)
def field_context(city_id: str, body: SpotFieldContextRequest) -> dict:
    region = _region(city_id)
    _business(region, body.business_id)
    ctx = engine.build_field_context(
        region, body.business_id, body.h3_index, body.budget_idr, body.profile, home=body.home
    )
    if ctx is None:
        raise HTTPException(404, "This cell is not scored for this business type.")
    return _jsonable(ctx)


@app.post("/cities/{city_id}/calibrate", response_model=CalibrationResult)
async def calibrate(city_id: str, body: CalibrateRequest, request: Request) -> dict:
    region = _region(city_id)
    _business(region, body.business_id)
    cal = engine.calibrate_spot(
        region,
        body.business_id,
        body.h3_index,
        body.budget_idr,
        body.profile,
        body.findings,
        overrides=body.break_even_overrides,
        home=body.home,
        language=body.language,
    )
    if cal is None:
        raise HTTPException(404, "This cell is not scored for this business type.")
    cal = await agent.narrate_calibration(region, body, cal, _client_key(request))
    return _jsonable(cal)


@app.post("/cities/{city_id}/business-plan")
def business_plan(city_id: str, body: BusinessPlanRequest) -> dict:
    """Start-up budget, monthly costs, break-even and three customer scenarios for one spot: the same
    arithmetic the chat's business_plan tool uses, so the document and the discussion agree."""
    region = _region(city_id)
    _business(region, body.business_id)
    item = engine.build_item(region, body.business_id, body.h3_index, body.budget_idr, body.profile, home=body.home)
    if item is None:
        raise HTTPException(404, "This cell is not scored for this business type.")
    overrides = body.overrides.model_dump(exclude_none=True) if body.overrides else None
    nearest = engine.nearest_competitors(region, item["business_id"], item["h3_index"], item["catchment_radius_m"])
    return _jsonable(plan.business_plan(region, item, body.budget_idr, body.profile, overrides or None, nearest))


@app.post("/agent/revise-document")
async def revise_document(body: ReviseDocumentRequest, request: Request) -> dict:
    """Apply one plain-language instruction to a business-plan document: change an assumption, show or hide
    a section, or rewrite the strategy. Figures are recomputed, never written by the model."""
    region = _region(body.city)
    _business(region, body.business_id)
    body.overrides = {k: float(v) for k, v in body.overrides.items() if k in revise.PLAN_KEYS and v is not None}
    try:
        out = await revise.revise(region, body, _client_key(request))
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return _jsonable(out)


@app.get("/cities/{city_id}/methodology")
def methodology(city_id: str) -> dict:
    return _region(city_id).methodology


def _client_key(request: Request) -> str | None:
    """Client IP for the per-client LLM limit, read only from what the proxy in front of the app wrote.

    Railway's edge sets X-Real-IP to the address it accepted the connection from. Without it, the last
    X-Forwarded-For entry is the one the nearest proxy appended; every entry before it came from the
    client and can say anything, so the first one is never used. Without either header (local runs) the
    socket peer is the client. uvicorn trusts forwarded headers only from 127.0.0.1 (see the Dockerfile),
    so `request.client` is not rewritten from them either.
    """
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip[:64]
    hops = [hop.strip() for hop in request.headers.get("x-forwarded-for", "").split(",") if hop.strip()]
    if hops:
        return hops[-1][:64]
    return request.client.host if request.client else None


@app.post("/agent/parse-intent", response_model=IntentResult)
def parse_intent_endpoint(body: IntentRequest) -> dict:
    """Read budget, city, area, business wishes, goals and profile hints from one free-text sentence."""
    return intent.parse_intent(body.text, get_regions(), body.city)


@app.post("/agent/run")
async def agent_run(body: AgentRunRequest, request: Request) -> StreamingResponse:
    region = _region(body.city)
    client_key = _client_key(request)

    async def events() -> AsyncIterator[str]:
        try:
            async for event in agent.stream(region, body, client_key):
                yield f"event: {event['type']}\ndata: {json.dumps(_jsonable(event['data']), ensure_ascii=False)}\n\n"
        except Exception as exc:  # surface failures to the timeline instead of a broken stream
            message = {"message": f"The agent hit an internal error: {type(exc).__name__}."}
            yield f"event: error\ndata: {json.dumps(message)}\n\n"
            raise

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )


@app.post("/agent/discuss")
async def agent_discuss(body: AgentDiscussRequest, request: Request) -> StreamingResponse:
    region = _region(body.city)
    client_key = _client_key(request)

    async def events() -> AsyncIterator[str]:
        try:
            async for event in agent.stream_discussion(region, body, client_key):
                yield f"event: {event['type']}\ndata: {json.dumps(_jsonable(event['data']), ensure_ascii=False)}\n\n"
        except Exception as exc:
            message = {"message": f"The advisor hit an internal error: {type(exc).__name__}."}
            yield f"event: error\ndata: {json.dumps(message)}\n\n"
            raise

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    )
