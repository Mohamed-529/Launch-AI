"""Pipeline entry point: `uv run citylyst-pipeline run --region surabaya --steps all`."""

from __future__ import annotations

import argparse
import importlib
import sys
import time

from pipeline.config import load_region

# Order matters: each step reads what the previous ones wrote to data/interim/<region>/.
STEPS: dict[str, str] = {
    "boundaries": "pipeline.steps.boundaries",
    "grid": "pipeline.steps.grid",
    "poi_overture": "pipeline.steps.poi_overture",
    "overture_archive": "pipeline.steps.overture_archive",
    "poi_osm": "pipeline.steps.poi_osm",
    "poi_fsq": "pipeline.steps.poi_fsq",
    "classify": "pipeline.steps.classify",
    "classify_llm": "pipeline.steps.classify_llm",
    "audit": "pipeline.steps.audit",
    "buildings": "pipeline.steps.buildings",
    "population": "pipeline.steps.population",
    "osm_context": "pipeline.steps.osm_context",
    "anchors": "pipeline.steps.anchors",
    "campuses": "pipeline.steps.campuses",
    "context_layers": "pipeline.steps.context_layers",
    "features": "pipeline.steps.features",
    "model": "pipeline.steps.model",
    "spatial_cv": "pipeline.steps.spatial_cv",
    "export": "pipeline.steps.export",
}


def _parse_steps(value: str) -> list[str]:
    if value == "all":
        return list(STEPS)
    steps = [s.strip() for s in value.split(",") if s.strip()]
    unknown = [s for s in steps if s not in STEPS]
    if unknown:
        raise SystemExit(f"Unknown steps: {', '.join(unknown)}. Choose from: {', '.join(STEPS)}")
    return [s for s in STEPS if s in steps]


def main(argv: list[str] | None = None) -> None:
    # Windows consoles default to a legacy code page; keep Indonesian place names printable.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(prog="citylyst-pipeline")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="Run pipeline steps for one region")
    run.add_argument("--region", required=True, help="Region id from configs/regions/")
    run.add_argument("--steps", default="all", help=f"'all' or a comma list of: {', '.join(STEPS)}")
    sub.add_parser("validate", help="Check configs, vocabulary references and hand-entered data")
    args = parser.parse_args(argv)

    if args.command == "validate":
        from pipeline.validate import main as validate_main

        raise SystemExit(validate_main())

    region = load_region(args.region)
    for step in _parse_steps(args.steps):
        print(f"[{region.id}] {step}")
        started = time.perf_counter()
        importlib.import_module(STEPS[step]).run(region)
        print(f"[{region.id}] {step} done in {time.perf_counter() - started:,.1f}s\n")


if __name__ == "__main__":
    main()
