"""One agent run: step numbering, pacing, and the record of every finished step."""

from __future__ import annotations

import asyncio
import hashlib
import time
from collections.abc import AsyncIterator

from app import engine
from app.agent.tools import Step
from app.schemas import AgentRunRequest
from app.store import RegionData

STEP_PACING_S = 0.35  # minimum visible duration of a step, so the timeline and map choreography can play


class Run:
    def __init__(self, region: RegionData, req: AgentRunRequest, pacing_s: float | None = None):
        self.region = region
        self.req = req
        self.pacing_s = STEP_PACING_S if pacing_s is None else pacing_s
        digest = hashlib.sha1(f"{req.model_dump_json()}{time.time()}".encode()).hexdigest()[:10]
        self.run_id = f"run-{digest}"
        self.index = 0
        self.steps: list[dict] = []  # every "done" step event, in order
        self.last: dict | None = None
        # Which gap orders the lists: set by the profile's risk tolerance (engine.RISK_BASIS).
        self.basis = engine.ranking_basis(req.profile)

    async def step(self, spec: Step) -> AsyncIterator[dict]:
        self.index += 1
        base = {"step_id": f"{self.run_id}-s{self.index}", "index": self.index, "tool": spec.tool, "label": spec.label}
        yield {"type": "step", "data": {**base, "status": "running"}}
        started = time.perf_counter()
        output = spec.compute()
        elapsed = time.perf_counter() - started  # the real work; the pause below is only for the eye
        if elapsed < self.pacing_s:
            await asyncio.sleep(self.pacing_s - elapsed)
        done = {
            **base,
            "status": "done",
            "summary": output["summary"],
            "duration_ms": max(1, round(elapsed * 1000)),
            "raw_output": output["raw_output"],
        }
        if output.get("map_action"):
            done["map_action"] = output["map_action"]
        self.last = done
        self.steps.append(done)
        yield {"type": "step", "data": done}

    def base_result(self) -> dict:
        # Optional request fields are omitted, not null (the frontend marks them `.optional()`), while the
        # profile keeps its explicit nulls (`time` and `risk` are `.nullable()` there).
        request = {k: v for k, v in self.req.model_dump().items() if v is not None}
        return {
            "run_id": self.run_id,
            "mode": self.req.mode,
            "city": self.region.id,
            "request": request,
            "ranking": engine.ranking_info(self.basis, self.req.mode),
        }
