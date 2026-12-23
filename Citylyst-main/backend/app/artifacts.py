"""Fetch the pipeline artefacts at startup when the data folder is empty (e.g. a fresh container).

The pipeline runs on a laptop; the API only reads `data/processed/<region>/api/`. A deploy either ships
those folders in the image, or points LAUNCHGRID_ARTIFACTS_URL at a tarball made by
`scripts/package_artifacts.py` (for example a GitHub Release asset). LAUNCHGRID_ARTIFACTS_SHA256, when set,
must match the download.
"""

from __future__ import annotations

import hashlib
import logging
import tarfile
import tempfile
import urllib.request
from pathlib import Path

log = logging.getLogger("launchgrid.artifacts")


def has_artifacts(data_dir: Path) -> bool:
    return any(data_dir.glob("*/api/manifest.json"))


def ensure_artifacts(data_dir: Path, url: str, sha256: str = "") -> None:
    if has_artifacts(data_dir) or not url:
        return
    data_dir.mkdir(parents=True, exist_ok=True)
    log.info("no artefacts in %s; downloading %s", data_dir, url)
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / "artifacts.tar.gz"
        with urllib.request.urlopen(url, timeout=300) as response, archive.open("wb") as out:  # noqa: S310
            digest = hashlib.sha256()
            while chunk := response.read(1 << 20):
                digest.update(chunk)
                out.write(chunk)
        if sha256 and digest.hexdigest() != sha256.lower():
            raise RuntimeError(f"artefact checksum mismatch: got {digest.hexdigest()}, expected {sha256}")
        with tarfile.open(archive, "r:gz") as tar:
            tar.extractall(data_dir, filter="data")  # refuses absolute paths, links out of the folder, devices
    if not has_artifacts(data_dir):
        raise RuntimeError(f"{url} did not contain <region>/api/manifest.json")
    log.info("artefacts ready in %s", data_dir)
