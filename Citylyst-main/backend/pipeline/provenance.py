"""Download helper that logs every raw file: source, URL, retrieval date, size and SHA-256."""

from __future__ import annotations

import hashlib
import json
import os
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

from pipeline.config import RAW_DIR

# Generic client name: no project or personal details go to third-party servers.
USER_AGENT = "open-data-pipeline/0.1 (python-httpx)"
MANIFEST = RAW_DIR / "manifest.json"


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _load_manifest() -> dict[str, Any]:
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    return {}


def record(
    source_id: str,
    path: Path,
    *,
    url: str,
    license: str,
    version: str | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    """Log a raw file in the manifest, keyed by its path relative to data/raw.

    Several regions may run at once, so the read-modify-write happens under a lock file and the new
    manifest is swapped in atomically; no entry written by another process is lost.
    """
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    entry = {
        "source_id": source_id,
        "url": url,
        "license": license,
        "version": version,
        "retrieved_at": datetime.fromtimestamp(path.stat().st_mtime, tz=UTC).isoformat(timespec="seconds"),
        "bytes": path.stat().st_size,
        "sha256": sha256_of(path),
        "note": note,
    }
    with _manifest_lock():
        manifest = _load_manifest()
        manifest[path.relative_to(RAW_DIR).as_posix()] = entry
        tmp = MANIFEST.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
        os.replace(tmp, MANIFEST)
    return entry


@contextmanager
def _manifest_lock(timeout_s: float = 60.0):
    lock = MANIFEST.with_suffix(".lock")
    deadline = time.monotonic() + timeout_s
    while True:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            if time.monotonic() > deadline:
                raise TimeoutError(f"{lock} is held by another pipeline run; delete it if no run is active") from None
            time.sleep(0.05)
    try:
        yield
    finally:
        os.close(fd)
        os.unlink(lock)


def get_json(url: str, *, timeout: float = 60.0) -> Any:
    response = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=timeout, follow_redirects=True)
    response.raise_for_status()
    return response.json()


def download(
    url: str,
    dest: Path,
    *,
    source_id: str,
    license: str,
    version: str | None = None,
    force: bool = False,
) -> Path:
    """Stream `url` to `dest` (skipped if it already exists) and log it in the manifest."""
    if dest.exists() and not force:
        key = dest.relative_to(RAW_DIR).as_posix()
        if key not in _load_manifest():
            record(source_id, dest, url=url, license=license, version=version, note="fetched outside the pipeline")
        print(f"  reuse {key} ({dest.stat().st_size / 1e6:.1f} MB)")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"  download {url}")
    with httpx.stream("GET", url, headers={"User-Agent": USER_AGENT}, timeout=120.0, follow_redirects=True) as response:
        response.raise_for_status()
        with tmp.open("wb") as handle:
            for chunk in response.iter_bytes(1 << 20):
                handle.write(chunk)
    tmp.replace(dest)
    record(source_id, dest, url=url, license=license, version=version)
    print(f"  saved {dest.relative_to(RAW_DIR).as_posix()} ({dest.stat().st_size / 1e6:.1f} MB)")
    return dest
