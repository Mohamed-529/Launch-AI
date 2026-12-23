import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMockBlockedDiscussMessage,
  buildMockBlockedRunResult,
  ensureDemoPrefix,
  isMockCustomBlocked,
} from "./mockGate.ts";
import type { AgentDiscussRequest, AgentRunRequest } from "../../types/launchgrid.ts";

const BASE_PROFILE = { skills: [], time: null, risk: null };

describe("frontend mock gate (Agent System Prompt v2)", () => {
  it("blocks custom queries in mock mode and allows Arjun demo or live mode", () => {
    assert.equal(isMockCustomBlocked("mock", false), true);
    assert.equal(isMockCustomBlocked("mock", undefined), true);
    assert.equal(isMockCustomBlocked("mock", true), false);
    assert.equal(isMockCustomBlocked("live", false), false);
    assert.equal(isMockCustomBlocked("live", true), false);
  });

  it("returns zero scores, counts, or break-even numbers for blocked mock runs", () => {
    const req: AgentRunRequest = {
      mode: "recommend",
      city: "chennai",
      budget_inr: 1_000_000,
      profile: BASE_PROFILE,
      locale: "en",
      data_mode: "mock",
      demo_preset: false,
    };
    const res = buildMockBlockedRunResult(req);
    assert.deepEqual(res.recommendations, []);
    assert.deepEqual(res.avoid, []);
    assert.equal(res.synthesis, null);
    assert.equal(res.empty?.code, "mock_gate");
    assert.equal(/\d/.test(res.empty?.reason ?? ""), false);
    assert.ok((res.empty?.suggestions.length ?? 0) >= 2);
  });

  it("returns zero scores or counts for blocked mock discussion turns", () => {
    const req: AgentDiscussRequest = {
      city: "chennai",
      message: "What if rent is ₹35k?",
      mode: "recommend",
      budget_inr: 1_000_000,
      profile: BASE_PROFILE,
      history: [],
      recommendations: [],
      locale: "en",
      data_mode: "mock",
      demo_preset: false,
    };
    const msg = buildMockBlockedDiscussMessage(req);
    assert.equal(msg.origin, "template");
    assert.deepEqual(msg.citations, []);
    assert.deepEqual(msg.flagged_numbers, []);
    assert.equal(/\d/.test(msg.text), false);
  });

  it("prepends the Arjun demo disclaimer once without duplicating it", () => {
    const prefixed = ensureDemoPrefix("The strongest lead is laundry in Adyar.", "en");
    assert.ok(prefixed.startsWith("This is the Arjun demo example, not measured live results."));
    assert.equal(ensureDemoPrefix(prefixed, "en"), prefixed);
  });
});
