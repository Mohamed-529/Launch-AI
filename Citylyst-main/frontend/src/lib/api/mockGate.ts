import type {
  AgentDiscussRequest,
  AgentRunRequest,
  AgentRunResult,
  DataMode,
  DiscussionMessagePayload,
  Locale,
} from "@/types/launchgrid";

/**
 * Frontend enforcement of fixture-mode honesty:
 * In mock mode (`dataMode !== "live"`), example/fixture figures only run for
 * the explicit Arjun demo preset (`demoPreset === true`). Custom user queries
 * never receive synthetic scores, counts, or break-even numbers.
 */
export function isMockCustomBlocked(dataMode: DataMode, demoPreset?: boolean): boolean {
  return dataMode !== "live" && !demoPreset;
}

export function demoPrefix(_locale?: Locale): string {
  return "This is the Arjun demo example, not measured live results.";
}

const DEMO_LABEL_RE = /\b(demo|example|illustrative|not measured|sample)\b/i;

export function ensureDemoPrefix(text: string, locale?: Locale): string {
  const firstSentence = text.trim().split(/(?<!\bMr)(?<!\bMrs)(?<!\bMs)(?<!\bDr)[.!?\n]/)[0] ?? "";
  if (DEMO_LABEL_RE.test(firstSentence)) return text;
  return `${demoPrefix(locale)} ${text}`.trim();
}

export function buildMockBlockedRunResult(req: AgentRunRequest): AgentRunResult {
  return {
    run_id: `mock-gate-${Date.now().toString(36)}`,
    mode: req.mode,
    city: req.city,
    request: { ...req, data_mode: "mock", demo_preset: false },
    heatmap_business_id: null,
    recommendations: [],
    avoid: [],
    synthesis: null,
    empty: {
      code: "mock_gate",
      reason:
        "Offline demo mode only carries example figures for the Arjun walkthrough — never measured results for custom queries.",
      suggestions: [
        "Click 'Try Arjun's example' to explore the full demo workflow.",
        "Switch to live mode (NEXT_PUBLIC_DATA_MODE=live) to score custom queries on real city data.",
      ],
    },
  };
}

export function buildMockBlockedDiscussMessage(_req: AgentDiscussRequest): DiscussionMessagePayload {
  return {
    turn_id: `mock-gate-chat-${Date.now().toString(36)}`,
    text: "Offline demo mode is not connected to live city data, so example figures are only available for the Arjun walkthrough (never measured results for custom queries). Try Arjun's example or switch to live mode for measured city data.",
    citations: [],
    flagged_numbers: [],
    origin: "template",
    provider: null,
    model: null,
    latency_ms: null,
    suggested_prompts: [],
  };
}
