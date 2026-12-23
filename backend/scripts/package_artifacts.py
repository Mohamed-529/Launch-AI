"""Bundle the API artefacts of every built region into one tarball for deploys.

    uv run python scripts/package_artifacts.py            # → dist/launchgrid-artifacts-<versions>.tar.gz

The archive holds `<region>/api/*` only (no raw data, no interim files) and the script prints its SHA-256
for LAUNCHGRID_ARTIFACTS_SHA256. Upload it somewhere the API can download it (a GitHub Release asset) and
set LAUNCHGRID_ARTIFACTS_URL, or copy data/processed into the image instead.
"""

from __future__ import annotations

import hashlib
import json
import tarfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
PROCESSED = BACKEND / "data" / "processed"


def main() -> None:
    regions = sorted(p.parent for p in PROCESSED.glob("*/api/manifest.json"))
    if not regions:
        raise SystemExit("no built regions under data/processed; run the pipeline first")
    versions = {
        r.parent.name: json.loads((r / "manifest.json").read_text(encoding="utf-8"))["artifact_version"]
        for r in regions
    }
    latest = max(versions.values())
    out = BACKEND / "dist" / f"launchgrid-artifacts-{latest}.tar.gz"
    out.parent.mkdir(exist_ok=True)
    with tarfile.open(out, "w:gz") as tar:
        for api in regions:
            for f in sorted(api.iterdir()):
                if f.is_file():
                    tar.add(f, arcname=f"{api.parent.name}/api/{f.name}")
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    print(f"{out}  ({out.stat().st_size / 1e6:.1f} MB)")
    print(f"regions: {versions}")
    print(f"LAUNCHGRID_ARTIFACTS_SHA256={digest}")


if __name__ == "__main__":
    main()
