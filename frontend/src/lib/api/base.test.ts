import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LOCAL_API_BASE, isLocalHostname, pickApiBase } from "./base.ts";

const RAILWAY = "https://api-production-c82346af.up.railway.app";

test("recognises local page hosts and nothing else", () => {
  for (const host of ["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "::1", "[::1]", "launchgrid.localhost"]) {
    assert.equal(isLocalHostname(host), true, host);
  }
  for (const host of ["launchgrid.vercel.app", "launchgrid-abc-team.vercel.app", "192.168.1.5", "localhost.example.com", ""]) {
    assert.equal(isLocalHostname(host), false, host);
  }
});

test("a local page talks to the local backend even when the hosted API is configured", () => {
  assert.equal(pickApiBase("localhost", { online: RAILWAY }), DEFAULT_LOCAL_API_BASE);
  assert.equal(pickApiBase("127.0.0.1", { online: RAILWAY }), DEFAULT_LOCAL_API_BASE);
  assert.equal(pickApiBase("localhost", {}), DEFAULT_LOCAL_API_BASE);
});

test("an online page talks to the hosted API", () => {
  assert.equal(pickApiBase("launchgrid.vercel.app", { online: `${RAILWAY}/` }), RAILWAY);
  assert.equal(pickApiBase("launchgrid-git-feat-x-team.vercel.app", { online: RAILWAY, local: "http://localhost:9000" }), RAILWAY);
  // Not configured: empty, so the client reports the missing variable instead of guessing.
  assert.equal(pickApiBase("launchgrid.vercel.app", {}), "");
});

test("the local backend follows NEXT_PUBLIC_LOCAL_API_BASE_URL, then a local NEXT_PUBLIC_API_BASE_URL", () => {
  assert.equal(pickApiBase("localhost", { online: RAILWAY, local: "http://localhost:8010/" }), "http://localhost:8010");
  assert.equal(pickApiBase("localhost", { online: "http://localhost:8010" }), "http://localhost:8010");
});

test("without a page, the caller's localPage flag decides", () => {
  assert.equal(pickApiBase(null, { online: RAILWAY }, true), DEFAULT_LOCAL_API_BASE);
  assert.equal(pickApiBase(null, { online: RAILWAY }, false), RAILWAY);
});
