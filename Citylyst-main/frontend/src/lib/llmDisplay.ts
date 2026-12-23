/** Human-friendly display helpers for live LLM provider & model provenance. */

const PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  openrouter: "OpenRouter",
  google: "Gemini",
  gemini: "Gemini",
};

export function formatProviderName(provider?: string | null): string {
  if (!provider) return "AI";
  const key = provider.trim().toLowerCase();
  return PROVIDER_LABELS[key] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}

export function formatModelBadge(provider?: string | null, model?: string | null): string {
  const p = provider?.trim();
  const m = model?.trim();
  if (p && m) return `${formatProviderName(p)} · ${m}`;
  if (p) return formatProviderName(p);
  if (m) return m;
  return "";
}

/**
 * Turns backend `/health` label such as
 * `"openai:gpt-6-luna → deepseek:deepseek-flash (leads 50% of runs) → openrouter:..."`
 * into a crisp badge such as `"OpenAI · DeepSeek"`.
 */
export function summarizeHealthProviders(providers?: string | null): string {
  if (!providers) return "";
  const names: string[] = [];
  for (const part of providers.split("→")) {
    const token = part.trim().split(":")[0]?.trim().toLowerCase();
    if (!token) continue;
    const label = formatProviderName(token);
    if (!names.includes(label)) names.push(label);
  }
  if (names.length > 2 && names[names.length - 1] === "OpenRouter") {
    return names.slice(0, 2).join(" / ");
  }
  return names.join(" / ");
}

export function formatLatency(ms?: number | null): string {
  if (ms === null || ms === undefined || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
