"""Startup download of packaged artefacts (scripts/package_artifacts.py → LAUNCHGRID_ARTIFACTS_URL)."""

import hashlib
import io
import json
import tarfile

import pytest

from app.artifacts import ensure_artifacts, has_artifacts


def _tarball(tmp_path, members: dict[str, bytes]):
    path = tmp_path / "bundle.tar.gz"
    with tarfile.open(path, "w:gz") as tar:
        for name, data in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return path, hashlib.sha256(path.read_bytes()).hexdigest()


def test_downloads_and_extracts_when_empty(tmp_path):
    bundle, digest = _tarball(tmp_path, {"bengaluru/api/manifest.json": json.dumps({"region": "bengaluru"}).encode()})
    target = tmp_path / "processed"
    ensure_artifacts(target, bundle.as_uri(), digest)
    assert has_artifacts(target)


def test_existing_artefacts_are_left_alone(tmp_path):
    target = tmp_path / "processed"
    (target / "chennai" / "api").mkdir(parents=True)
    (target / "chennai" / "api" / "manifest.json").write_text("{}")
    ensure_artifacts(target, "file:///does/not/exist.tar.gz")  # never touched
    assert has_artifacts(target)


def test_checksum_mismatch_is_refused(tmp_path):
    bundle, _ = _tarball(tmp_path, {"bengaluru/api/manifest.json": b"{}"})
    with pytest.raises(RuntimeError, match="checksum"):
        ensure_artifacts(tmp_path / "processed", bundle.as_uri(), "0" * 64)


def test_path_traversal_is_refused(tmp_path):
    bundle, digest = _tarball(tmp_path, {"../escape.txt": b"x", "bengaluru/api/manifest.json": b"{}"})
    with pytest.raises(tarfile.TarError):
        ensure_artifacts(tmp_path / "processed", bundle.as_uri(), digest)
    assert not (tmp_path / "escape.txt").exists()
