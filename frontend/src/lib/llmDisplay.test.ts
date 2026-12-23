import assert from "node:assert/strict";
import test from "node:test";
import { formatLatency, formatModelBadge, formatProviderName, summarizeHealthProviders } from "./llmDisplay.ts";

test("formats known LLM providers cleanly", () => {
  assert.equal(formatProviderName("gemini"), "Gemini");
  assert.equal(formatProviderName("google"), "Gemini");
  assert.equal(formatProviderName("openai"), "OpenAI");
  assert.equal(formatProviderName("anthropic"), "Anthropic");
  assert.equal(formatProviderName("deepseek"), "DeepSeek");
  assert.equal(formatModelBadge("gemini", "gemini-helium"), "Gemini · gemini-helium");
  assert.equal(formatModelBadge("openai", "gpt-6-luna"), "OpenAI · gpt-6-luna");
  assert.equal(formatModelBadge("anthropic", "claude-3-5-sonnet-latest"), "Anthropic · claude-3-5-sonnet-latest");
  assert.equal(formatModelBadge(null, null), "");
});

test("summarizes backend health provider chain concisely", () => {
  assert.equal(summarizeHealthProviders("gemini:gemini-helium"), "Gemini");
  assert.equal(
    summarizeHealthProviders(
      "openai:gpt-6-luna → deepseek:deepseek-flash (leads 50% of runs) → openrouter:particle-ai/particle-1:free",
    ),
    "OpenAI / DeepSeek",
  );
  assert.equal(summarizeHealthProviders("anthropic:claude-3-5-sonnet-latest"), "Anthropic");
});

test("formats latency cleanly", () => {
  assert.equal(formatLatency(420), "420ms");
  assert.equal(formatLatency(2140), "2.1s");
  assert.equal(formatLatency(null), "");
});
