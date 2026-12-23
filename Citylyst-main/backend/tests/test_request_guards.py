"""Request guards that keep LLM spend and malformed input in check: the client key behind a proxy, the
per-client and daily LLM caps, request validation and response compression. None of them needs data."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.agent.orchestrator import _RateLimiter
from app.main import _client_key, app


def _request(headers: dict[str, str], peer: str = "10.0.0.9") -> Request:
    scope = {
        "type": "http",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        "client": (peer, 40000),
    }
    return Request(scope)


# ------------------------------------------------------------------------------------- client key
def test_client_key_prefers_the_ip_railway_wrote():
    req = _request({"X-Real-IP": "203.0.113.7", "X-Forwarded-For": "1.2.3.4, 203.0.113.7"})
    assert _client_key(req) == "203.0.113.7"


def test_client_key_ignores_the_forwarded_hops_a_client_can_write():
    # A client sends "X-Forwarded-For: 1.2.3.4"; the proxy appends the address it saw.
    spoofed = _request({"X-Forwarded-For": "1.2.3.4, 203.0.113.7"})
    assert _client_key(spoofed) == "203.0.113.7"
    rotated = _request({"X-Forwarded-For": "5.6.7.8, 203.0.113.7"})
    assert _client_key(rotated) == _client_key(spoofed)


def test_client_key_falls_back_to_the_socket_peer():
    assert _client_key(_request({}, peer="127.0.0.1")) == "127.0.0.1"


# ------------------------------------------------------------------------------------- LLM limits
def test_per_client_limit_counts_each_client_apart():
    limiter = _RateLimiter(per_hour=2)
    assert limiter.allow("a") and limiter.allow("a")
    assert not limiter.allow("a")
    assert limiter.allow("b")


def test_daily_cap_holds_across_clients_and_without_a_key():
    limiter = _RateLimiter(per_hour=100, per_day=3)
    assert limiter.allow("a") and limiter.allow("b") and limiter.allow(None)
    assert not limiter.allow("c")
    assert not limiter.allow(None)


def test_refused_runs_do_not_use_up_the_daily_cap():
    limiter = _RateLimiter(per_hour=1, per_day=2)
    assert limiter.allow("a")
    assert not limiter.allow("a")  # over the client's hour, so not counted for the day
    assert limiter.allow("b")
    assert not limiter.allow("c")


def test_daily_cap_off_at_zero():
    limiter = _RateLimiter(per_hour=0, per_day=0)
    assert all(limiter.allow(None) for _ in range(50))


def test_rotating_client_keys_do_not_grow_the_table_without_end(monkeypatch):
    monkeypatch.setattr(_RateLimiter, "MAX_TRACKED_CLIENTS", 50)
    limiter = _RateLimiter(per_hour=5)
    for i in range(500):
        limiter.allow(f"forged-{i}")
    assert len(limiter.hits) <= 50


# ------------------------------------------------------------------------------- request validation
@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.mark.parametrize("budget", ["NaN", "Infinity", "-Infinity", "-1", "1e20"])
def test_budget_out_of_range_is_a_422_not_a_500(client, budget):
    body = f'{{"h3_index": "x", "business_id": "y", "budget_idr": {budget}}}'
    response = client.post("/cities/surabaya/dossier", content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422


def test_text_sent_to_the_llm_is_capped(client):
    body = {"mode": "recommend", "city": "surabaya", "budget_idr": 50_000_000, "query_text": "x" * 5000}
    assert client.post("/agent/run", json=body).status_code == 422
    body = {
        "city": "surabaya",
        "message": "hi",
        "budget_idr": 50_000_000,
        "history": [{"role": "user", "content": "x"}] * 21,
    }
    assert client.post("/agent/discuss", json=body).status_code == 422
    body = {"city": "surabaya", "message": "hi", "budget_idr": 50_000_000, "profile": {"skills": ["x" * 500]}}
    assert client.post("/agent/discuss", json=body).status_code == 422


def test_large_json_is_gzipped(client):
    response = client.get("/vocabulary", headers={"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == "gzip"
