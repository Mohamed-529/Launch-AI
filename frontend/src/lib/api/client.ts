import type { z } from "zod";
import type {
  AgentDiscussRequest,
  AgentDiscussStreamEvent,
  AgentHealthStatus,
  AgentRunRequest,
  AgentStreamEvent,
  AnchorPoint,
  BusinessPlan,
  BusinessType,
  CalibrateRequest,
  CalibrationResult,
  CellLayerResponse,
  CityProfile,
  CitySummary,
  CompareCitiesResponse,
  DataMode,
  IntentResult,
  LngLat,
  MethodologyReport,
  PlanOverrides,
  PoiPoint,
  RecommendationItem,
  ReviseDocumentRequest,
  ReviseDocumentResult,
  SearchPlaceResult,
  SpotFieldContext,
  UserProfile,
} from "@/types/launchgrid";
import {
  agentDiscussStreamEventSchema,
  agentStreamEventSchema,
  anchorPointSchema,
  businessPlanSchema,
  businessTypeSchema,
  calibrationResultSchema,
  cellLayerResponseSchema,
  cityProfileSchema,
  citySummarySchema,
  compareCitiesResponseSchema,
  healthResponseSchema,
  intentResultSchema,
  methodologyReportSchema,
  poiPointSchema,
  recommendationItemSchema,
  reviseDocumentResultSchema,
  searchPlaceResultSchema,
  spotFieldContextSchema,
} from "./schemas";
import { CITIES, currentCity } from "@/lib/city";
import { pickApiBase } from "./base";
import {
  buildMockBlockedDiscussMessage,
  buildMockBlockedRunResult,
  ensureDemoPrefix,
  isMockCustomBlocked,
} from "./mockGate";

/**
 * Single data boundary for LaunchGrid.
 *
 *   NEXT_PUBLIC_DATA_MODE=mock  → seeded Indian metro fixtures in `src/lib/mock` (default)
 *   NEXT_PUBLIC_DATA_MODE=live  → FastAPI: the local backend when the page runs on localhost, otherwise
 *                                 NEXT_PUBLIC_API_BASE_URL (see `./base.ts`)
 *
 * Both paths return the same contract, and live responses are Zod-parsed
 * before the UI sees them. Components never branch on the data mode — only the
 * `DEV FIXTURE` badge does.
 */
export const DATA_MODE: DataMode = process.env.NEXT_PUBLIC_DATA_MODE === "live" ? "live" : "mock";
export const IS_FIXTURE = DATA_MODE === "mock";

/** Resolved per call: the page's own hostname picks the local or the hosted backend. */
function apiBase(): string {
  const env = {
    online: process.env.NEXT_PUBLIC_API_BASE_URL,
    local: process.env.NEXT_PUBLIC_LOCAL_API_BASE_URL,
  };
  const hostname = typeof window === "undefined" ? null : window.location.hostname;
  return pickApiBase(hostname, env, process.env.NODE_ENV !== "production");
}

const MISSING_API_BASE = "Live mode is on but NEXT_PUBLIC_API_BASE_URL is not set.";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const base = apiBase();
  if (!base) throw new ApiError(MISSING_API_BASE);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Could not reach the LaunchGrid API. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new ApiError(`The LaunchGrid API answered with an error (${response.status}).`, response.status);
  }
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) {
    throw new ApiError("The API response did not match the expected contract.");
  }
  return parsed.data;
}

const engine = () => import("@/lib/mock/engine");

const cellLayerCache = new Map<string, Promise<CellLayerResponse>>();
const competitorCache = new Map<string, Promise<PoiPoint[]>>();

function cached<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let hit = cache.get(key);
  if (!hit) {
    hit = load().catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, hit);
  }
  return hit;
}

export interface DossierParams {
  h3_index: string;
  business_id: string;
  budget_inr: number;
  profile: UserProfile;
  /** Home pin: with `owns_space`, the home cell's break-even assumes no rent. */
  home?: LngLat;
}

let healthPromise: Promise<AgentHealthStatus | null> | null = null;

export const api = {
  /** Active backend LLM status (`GET /health`). Returns null in fixture mode or when unreachable. */
  agentHealth(): Promise<AgentHealthStatus | null> {
    if (IS_FIXTURE) return Promise.resolve(null);
    if (!healthPromise) {
      healthPromise = request(`/health`, healthResponseSchema)
        .then((res) => res.agent)
        .catch(() => {
          healthPromise = null;
          return null;
        });
    }
    return healthPromise;
  },

  /** Cities available in LaunchGrid: Chennai, Bengaluru, Hyderabad, and Delhi. */
  async cities(): Promise<CitySummary[]> {
    if (IS_FIXTURE) {
      return Object.values(CITIES).map((c) => ({
        id: c.id,
        name: c.label,
        readiness: "ready" as const,
      }));
    }
    return request(`/cities`, citySummarySchema.array());
  },

  async cityProfile(): Promise<CityProfile> {
    if (IS_FIXTURE) return (await engine()).mockCityProfile(currentCity());
    return request(`/cities/${currentCity()}`, cityProfileSchema);
  },

  async businessTypes(): Promise<BusinessType[]> {
    if (IS_FIXTURE) return (await engine()).mockBusinessTypes();
    return request(`/business-types`, businessTypeSchema.array());
  },

  async anchors(): Promise<AnchorPoint[]> {
    if (IS_FIXTURE) return (await engine()).mockAnchors(currentCity());
    return request(`/cities/${currentCity()}/anchors`, anchorPointSchema.array());
  },

  /** Fast local search over zones, wards, campuses, markets, malls, and transit hubs. */
  async searchPlaces(query: string, limit = 8, signal?: AbortSignal): Promise<SearchPlaceResult[]> {
    if (IS_FIXTURE) return (await engine()).mockSearchPlaces(query, limit, currentCity());
    const qs = new URLSearchParams({ q: query, limit: String(limit) });
    return request(`/cities/${currentCity()}/search?${qs.toString()}`, searchPlaceResultSchema.array(), { signal });
  },

  /** Budget, city, area, business wishes, goals and profile hints read from one free-text sentence. */
  async parseIntent(text: string, city: string, signal?: AbortSignal): Promise<IntentResult> {
    return request(`/agent/parse-intent`, intentResultSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, city }),
      signal,
    });
  },

  /** Compare opportunities and service deserts across Indian metros. */
  async compareCities(
    params: { business_id?: string | null; budget_inr: number; profile: UserProfile; cities?: string[] },
    signal?: AbortSignal,
  ): Promise<CompareCitiesResponse> {
    if (IS_FIXTURE) return (await engine()).mockCompareCities(params);
    return request(`/compare-cities`, compareCitiesResponseSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal,
    });
  },

  cellLayer(businessId: string): Promise<CellLayerResponse> {
    const city = currentCity();
    return cached(cellLayerCache, `${city}:${businessId}`, async () => {
      if (IS_FIXTURE) return (await engine()).mockCellLayer(businessId, city);
      return request(`/cities/${city}/cells?business=${encodeURIComponent(businessId)}`, cellLayerResponseSchema);
    });
  },

  competitors(businessId: string): Promise<PoiPoint[]> {
    const city = currentCity();
    return cached(competitorCache, `${city}:${businessId}`, async () => {
      if (IS_FIXTURE) return (await engine()).mockCompetitors(businessId, city);
      return request(
        `/cities/${city}/competitors?business=${encodeURIComponent(businessId)}`,
        poiPointSchema.array(),
      );
    });
  },

  /** Full dossier for any hexagon × business — used when a cell is clicked on the map. */
  async dossier(params: DossierParams, signal?: AbortSignal): Promise<RecommendationItem | null> {
    if (IS_FIXTURE) return (await engine()).mockDossier(params, currentCity());
    return request(`/cities/${currentCity()}/dossier`, recommendationItemSchema.nullable(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal,
    });
  },

  async methodology(): Promise<MethodologyReport> {
    if (IS_FIXTURE) return (await engine()).mockMethodology(currentCity());
    return request(`/cities/${currentCity()}/methodology`, methodologyReportSchema);
  },

  /** Spot-specific competitors, nearby anchors, and tailored field-survey checklist. */
  async fieldContext(params: DossierParams, signal?: AbortSignal): Promise<SpotFieldContext | null> {
    if (IS_FIXTURE) return (await engine()).mockFieldContext(params, currentCity());
    return request(`/cities/${currentCity()}/field-context`, spotFieldContextSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal,
    });
  },

  /**
   * Start-up budget, monthly costs, break-even and three customer scenarios for one spot — the same
   * arithmetic as the chat's business_plan tool. Null in fixture mode (no plan endpoint offline).
   */
  async businessPlan(
    city: string,
    params: DossierParams & { overrides?: PlanOverrides },
    signal?: AbortSignal,
  ): Promise<BusinessPlan | null> {
    if (IS_FIXTURE) return null;
    return request(`/cities/${city}/business-plan`, businessPlanSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal,
    });
  },

  /** Apply one plain-language revision to a business-plan document. Null in fixture mode. */
  async reviseDocument(body: ReviseDocumentRequest, signal?: AbortSignal): Promise<ReviseDocumentResult | null> {
    if (IS_FIXTURE) return null;
    return request(`/agent/revise-document`, reviseDocumentResultSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  },

  /** Deterministic ground-truth recalibration (plus verified LLM summary in live mode). */
  async calibrate(body: CalibrateRequest, signal?: AbortSignal): Promise<CalibrationResult | null> {
    if (IS_FIXTURE) return (await engine()).mockCalibrate(body, currentCity());
    return request(`/cities/${currentCity()}/calibrate`, calibrationResultSchema, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  },

  /** Grounded multi-turn discussion stream (`POST /agent/discuss`). */
  async streamDiscuss(
    req: AgentDiscussRequest,
    onEvent: (event: AgentDiscussStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const wiredReq: AgentDiscussRequest = {
      ...req,
      data_mode: DATA_MODE,
      demo_preset: Boolean(req.demo_preset),
    };

    if (IS_FIXTURE) {
      if (isMockCustomBlocked(DATA_MODE, wiredReq.demo_preset)) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        onEvent({ type: "message", data: buildMockBlockedDiscussMessage(wiredReq) });
        return;
      }
      const { mockDiscussStream } = await engine();
      for await (const event of mockDiscussStream(wiredReq, signal)) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (event.type === "message") {
          onEvent({
            ...event,
            data: { ...event.data, text: ensureDemoPrefix(event.data.text, wiredReq.locale) },
          });
        } else {
          onEvent(event);
        }
      }
      return;
    }

    const base = apiBase();
    if (!base) throw new ApiError(MISSING_API_BASE);
    let response: Response;
    try {
      response = await fetch(`${base}/agent/discuss`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify(wiredReq),
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new ApiError("Could not reach the advisor service. Check your connection and try again.");
    }
    if (!response.ok || !response.body) {
      throw new ApiError(`The advisor service answered with an error (${response.status}).`, response.status);
    }
    for await (const message of readSse(response.body)) {
      let payload: unknown;
      try {
        payload = JSON.parse(message.data);
      } catch {
        throw new ApiError("The advisor stream sent malformed JSON.");
      }
      const parsed = agentDiscussStreamEventSchema.safeParse({ type: message.event, data: payload });
      if (!parsed.success) throw new ApiError("An advisor event did not match the expected contract.");
      onEvent(parsed.data);
    }
  },

  /**
   * Runs the agent and streams its tool calls. Resolves once the stream ends;
   * rejects with `AbortError` if cancelled, or `ApiError` on transport failure.
   */
  async streamAgentRun(
    req: AgentRunRequest,
    onEvent: (event: AgentStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const wiredReq: AgentRunRequest = {
      ...req,
      data_mode: DATA_MODE,
      demo_preset: Boolean(req.demo_preset),
    };

    if (IS_FIXTURE) {
      if (isMockCustomBlocked(DATA_MODE, wiredReq.demo_preset)) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        onEvent({ type: "result", data: buildMockBlockedRunResult(wiredReq) });
        return;
      }
      const { mockAgentStream } = await engine();
      for await (const event of mockAgentStream(wiredReq, signal)) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        if (event.type === "result" && event.data.synthesis) {
          onEvent({
            ...event,
            data: {
              ...event.data,
              synthesis: {
                ...event.data.synthesis,
                text: ensureDemoPrefix(event.data.synthesis.text, wiredReq.locale),
              },
            },
          });
        } else {
          onEvent(event);
        }
      }
      return;
    }

    const base = apiBase();
    if (!base) throw new ApiError(MISSING_API_BASE);
    let response: Response;
    try {
      response = await fetch(`${base}/agent/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify(wiredReq),
        signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new ApiError("Could not reach the agent service. Check your connection and try again.");
    }
    if (!response.ok || !response.body) {
      throw new ApiError(`The agent service answered with an error (${response.status}).`, response.status);
    }
    for await (const message of readSse(response.body)) {
      let payload: unknown;
      try {
        payload = JSON.parse(message.data);
      } catch {
        throw new ApiError("The agent stream sent malformed JSON.");
      }
      const parsed = agentStreamEventSchema.safeParse({ type: message.event, data: payload });
      if (!parsed.success) throw new ApiError("An agent event did not match the expected contract.");
      onEvent(parsed.data);
    }
  },
};

/** Minimal Server-Sent Events reader over a fetch `ReadableStream`. */
async function* readSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<{ event: string; data: string }, void, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (data.length > 0) yield { event, data: data.join("\n") };
        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
