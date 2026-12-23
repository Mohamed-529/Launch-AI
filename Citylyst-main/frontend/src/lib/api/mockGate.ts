import type {
  AgentDiscussRequest,
  AgentRunRequest,
  AgentRunResult,
  DataMode,
  DiscussionMessagePayload,
  Locale,
} from "@/types/citylyst";

/**
 * Frontend enforcement of Agent System Prompt v2 (Rule 8):
 * In mock mode (`dataMode !== "live"`), example/fixture figures may ONLY run for
 * the explicit Mr. A demo preset (`demoPreset === true`). Custom user queries never
 * receive synthetic scores, counts, or break-even numbers.
 */
export function isMockCustomBlocked(dataMode: DataMode, demoPreset?: boolean): boolean {
  return dataMode !== "live" && !demoPreset;
}

export function demoPrefix(locale?: Locale): string {
  return locale === "id"
    ? "Ini contoh demo Mr A, bukan hasil terukur."
    : "This is the Mr. A demo example, not measured live results.";
}

const DEMO_LABEL_RE = /\b(demo|contoh|example|simulasi|illustrative|not measured|bukan hasil terukur)\b/i;

export function ensureDemoPrefix(text: string, locale?: Locale): string {
  const firstSentence = text.trim().split(/(?<!\bMr)(?<!\bMrs)(?<!\bMs)(?<!\bDr)[.!?\n]/)[0] ?? "";
  if (DEMO_LABEL_RE.test(firstSentence)) return text;
  return `${demoPrefix(locale)} ${text}`.trim();
}

export function buildMockBlockedRunResult(req: AgentRunRequest): AgentRunResult {
  const isId = req.locale === "id";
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
      reason: isId
        ? "Mode demo offline hanya menyediakan angka contoh untuk skenario Mr A, bukan hasil terukur untuk pencarian kustom."
        : "Offline demo mode only carries example figures for the Mr. A walkthrough — never measured results for custom queries.",
      suggestions: isId
        ? [
            "Klik 'Coba contoh Mr A' untuk melihat simulasi alur lengkap.",
            "Pindah ke mode live (NEXT_PUBLIC_DATA_MODE=live) untuk analisis data kota nyata.",
          ]
        : [
            "Click 'Try Mr. A's example' to explore the full demo workflow.",
            "Switch to live mode (NEXT_PUBLIC_DATA_MODE=live) to score custom queries on real city data.",
          ],
    },
  };
}

export function buildMockBlockedDiscussMessage(req: AgentDiscussRequest): DiscussionMessagePayload {
  const isId = req.locale === "id";
  return {
    turn_id: `mock-gate-chat-${Date.now().toString(36)}`,
    text: isId
      ? "Mode demo offline tidak terhubung ke data kota live, sehingga angka contoh hanya tersedia untuk skenario demo Mr A (bukan hasil terukur untuk pertanyaan kustom). Coba contoh Mr A atau pindah ke mode live untuk analisis berbasis data nyata."
      : "Offline demo mode is not connected to live city data, so example figures are only available for the Mr. A walkthrough (never measured results for custom queries). Try Mr. A's example or switch to live mode for measured city data.",
    citations: [],
    flagged_numbers: [],
    origin: "template",
    provider: null,
    model: null,
    latency_ms: null,
    suggested_prompts: [],
  };
}
