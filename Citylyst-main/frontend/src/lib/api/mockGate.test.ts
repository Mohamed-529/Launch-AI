import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMockBlockedDiscussMessage,
  buildMockBlockedRunResult,
  ensureDemoPrefix,
  isMockCustomBlocked,
} from "./mockGate.ts";
import type { AgentDiscussRequest, AgentRunRequest } from "../../types/citylyst.ts";

const BASE_PROFILE = { skills: [], time: null, risk: null };

describe("frontend mock gate (Agent System Prompt v2)", () => {
  it("blocks custom queries in mock mode and allows Mr. A demo or live mode", () => {
    assert.equal(isMockCustomBlocked("mock", false), true);
    assert.equal(isMockCustomBlocked("mock", undefined), true);
    assert.equal(isMockCustomBlocked("mock", true), false);
    assert.equal(isMockCustomBlocked("live", false), false);
    assert.equal(isMockCustomBlocked("live", true), false);
  });

  it("returns zero scores, counts, or break-even numbers for blocked mock runs (EN & ID)", () => {
    for (const locale of ["en", "id"] as const) {
      const req: AgentRunRequest = {
        mode: "recommend",
        city: "surabaya",
        budget_idr: 50_000_000,
        profile: BASE_PROFILE,
        locale,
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
    }
  });

  it("returns zero scores or counts for blocked mock discussion turns (EN & ID)", () => {
    for (const locale of ["en", "id"] as const) {
      const req: AgentDiscussRequest = {
        city: "surabaya",
        message: "What if rent is Rp3M?",
        mode: "recommend",
        budget_idr: 50_000_000,
        profile: BASE_PROFILE,
        history: [],
        recommendations: [],
        locale,
        data_mode: "mock",
        demo_preset: false,
      };
      const msg = buildMockBlockedDiscussMessage(req);
      assert.equal(msg.origin, "template");
      assert.deepEqual(msg.citations, []);
      assert.deepEqual(msg.flagged_numbers, []);
      assert.equal(/\d/.test(msg.text), false);
    }
  });

  it("prepends the Mr. A demo disclaimer once and handles 'Mr.' without splitting early", () => {
    const idPrefixed = ensureDemoPrefix("Peluang terkuat adalah laundry di Keputih.", "id");
    assert.ok(idPrefixed.startsWith("Ini contoh demo Mr A, bukan hasil terukur."));
    assert.equal(ensureDemoPrefix(idPrefixed, "id"), idPrefixed);

    const enPrefixed = ensureDemoPrefix("The strongest lead is laundry in Keputih.", "en");
    assert.ok(enPrefixed.startsWith("This is the Mr. A demo example, not measured live results."));
    assert.equal(ensureDemoPrefix(enPrefixed, "en"), enPrefixed);
  });
});
