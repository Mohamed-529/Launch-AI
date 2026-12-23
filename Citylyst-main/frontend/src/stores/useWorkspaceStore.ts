import { create } from "zustand";
import type { Basemap } from "@/components/map/BlueprintMap";
import { ApiError, DATA_MODE, api } from "@/lib/api/client";
import { EMPTY_FIELD_FINDINGS, spotStorageKey } from "@/lib/calibration";
import { formatInr, setFormatLocale } from "@/lib/format";
import { cityMeta, currentCity } from "@/lib/city";
import { arjunQueryForCity, localizeBusinessName } from "@/lib/i18n";
import { actionSpecificity, cellCenter } from "@/lib/mapFocus";
import { expandFieldFindings, type ShareSpotPayload } from "@/lib/shareSpot";
import { loadScenario, saveScenario, type StoredScenario } from "@/lib/scenario";
import { playSfx, setSfxEnabled } from "@/lib/sound/sfx";
import type {
  AgentDiscussRequest,
  AgentRunRequest,
  AgentRunResult,
  AgentStepEvent,
  AppMode,
  Asset,
  BreakEvenOverrides,
  CalibrationResult,
  CapitalAllocationOverrides,
  DiscussionMessage,
  FieldFindings,
  IntentResult,
  LngLat,
  Locale,
  MapAction,
  NearAnchorType,
  RecommendationItem,
  RiskTolerance,
  ShortlistEntry,
  SpotFieldContext,
  TimeAvailability,
  UserProfile,
} from "@/types/launchgrid";

export interface CameraCommand {
  center: LngLat;
  zoom: number;
  /** Extra bearing applied on top of the current 2D/3D pose. */
  bearing?: number;
  /** Places to frame: the map works out centre and zoom from its own size (see fitView). */
  fit?: LngLat[];
  nonce: number;
}

export type RunStatus = "idle" | "running" | "done" | "error";
export type InspectorTab = "overview" | "finance" | "permits" | "verify";

export const ARJUN_PRESET = {
  label: "Arjun — ₹10L",
  queryText: "I have ₹10L in capital and want to open a small business in Chennai. What should I open?",
  budgetInr: 1_000_000,
} as const;

/** The demo scenario's question, phrased for the metro being viewed. */
export function arjunQueryText(): string {
  return arjunQueryForCity(cityMeta().label);
}

interface WorkspaceState {
  locale: Locale;
  mode: AppMode;
  view3d: boolean;
  sfxEnabled: boolean;
  /** The coloured hexagon layer; turned off to read the street map underneath. */
  showCells: boolean;
  showCompetitors: boolean;
  showAnchors: boolean;
  showPeers: boolean;
  /** What is drawn under the data layers: the street atlas or aerial imagery. */
  basemap: Basemap;

  // Composer
  queryText: string;
  budgetInr: number;
  home: LngLat | null;
  homeLabel: string | null;
  /** More places to search around ("Adyar or Velachery"), next to `home`. */
  alsoNear: LngLat[];
  /** "near campus": only spots near one of the city's main places of this kind; null for no such condition. */
  nearAnchorType: NearAnchorType | null;
  maxDistanceKm: number;
  pinMode: boolean;
  profile: UserProfile;
  findBusinessId: string | null;
  desertBusinessId: string | null;
  /** Recommend mode: types the prompt asked for ("food") or ruled out ("not laundry"). */
  preferredBusinessIds: string[];
  excludedBusinessIds: string[];
  /** True ONLY when explicitly activated via the Arjun preset; resets on any user input edit. */
  demoPreset: boolean;

  // Agent run
  runStatus: RunStatus;
  steps: AgentStepEvent[];
  runError: string | null;
  lastRequest: AgentRunRequest | null;
  result: AgentRunResult | null;
  relocalizing: boolean;
  resultNonce: number;
  notice: string | null;
  lastIntent: IntentResult | null;
  openStepId: string | null;

  // Map + selection
  heatmapBusinessId: string | null;
  cellRevealNonce: number;
  selected: RecommendationItem | null;
  inspectorTab: InspectorTab;
  selecting: boolean;
  hoveredRecId: string | null;
  peerFlash: { origin: LngLat; cells: string[] } | null;
  inspectPoint: LngLat | null;
  camera: CameraCommand | null;
  compare: [RecommendationItem, RecommendationItem] | null;

  // Per-spot persistence: break-even sliders, capital allocation, field verification, shortlist
  breakEvenOverrides: Record<string, BreakEvenOverrides>;
  capitalAllocations: Record<string, CapitalAllocationOverrides>;
  fieldContexts: Record<string, SpotFieldContext>;
  fieldFindings: Record<string, FieldFindings>;
  calibrationResults: Record<string, CalibrationResult>;
  shortlist: ShortlistEntry[];
  shortlistOpen: boolean;
  cityBenchmarkOpen: boolean;

  // Grounded multi-turn discussion
  discussionOpen: boolean;
  chatWide: boolean;
  discussionStatus: "idle" | "streaming" | "error";
  discussionError: string | null;
  discussionMessages: DiscussionMessage[];
  discussionLiveSteps: AgentStepEvent[];
  discussionSuggestions: string[];

  setMode: (mode: AppMode) => void;
  toggle3d: () => void;
  toggleSfx: () => void;
  setLayer: (layer: "showCells" | "showCompetitors" | "showAnchors" | "showPeers", value: boolean) => void;
  setBasemap: (basemap: Basemap) => void;

  setQueryText: (text: string) => void;
  setBudget: (inr: number) => void;
  setHome: (home: LngLat | null, label?: string | null) => void;
  setMaxDistance: (km: number) => void;
  setPinMode: (on: boolean) => void;
  toggleSkill: (skill: string) => void;
  setTime: (time: TimeAvailability | null) => void;
  setRisk: (risk: RiskTolerance | null) => void;
  toggleAsset: (asset: Asset) => void;
  setPaybackMonths: (months: number | null) => void;
  setIncomeTarget: (inr: number | null) => void;
  applyArjunPreset: () => void;

  run: (overrides?: Partial<AgentRunRequest>) => Promise<void>;
  retry: () => Promise<void>;
  cancelRun: () => void;
  inspectAt: (point: LngLat) => Promise<void>;
  findLocationsFor: (businessId: string) => Promise<void>;
  setDesertBusinessId: (businessId: string | null) => void;
  applyIntent: (intent: IntentResult, opts?: { switchMode?: boolean }) => boolean;
  setNearAnchorType: (kind: NearAnchorType | null) => void;
  clearBusinessPreference: () => void;
  runServiceDeserts: (businessId?: string | null) => Promise<void>;
  setCityBenchmarkOpen: (open: boolean) => void;

  selectRecommendation: (item: RecommendationItem | null, tab?: InspectorTab) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  selectCell: (h3Index: string, businessOverride?: string) => Promise<void>;
  setHoveredRec: (id: string | null) => void;
  flyTo: (center: LngLat, zoom: number, bearing?: number) => void;
  frameResults: (points: LngLat[]) => void;
  resetCamera: () => void;
  openCompare: (a: RecommendationItem, b: RecommendationItem) => void;
  closeCompare: () => void;
  setNotice: (notice: string | null) => void;
  toggleStep: (stepId: string) => void;
  focusStep: (stepId: string) => void;

  // Calibration, break-even overrides & shortlist actions
  hydrateLocalWorkspace: () => void;
  setBreakEvenOverride: (spotKey: string, patch: Partial<BreakEvenOverrides>) => void;
  resetBreakEvenOverrides: (spotKey: string) => void;
  syncPlanOverrides: (spotKey: string, overrides: BreakEvenOverrides) => void;
  applyRentEverywhere: (inr: number) => void;
  setCapitalAllocation: (spotKey: string, patch: Partial<CapitalAllocationOverrides>) => void;
  resetCapitalAllocation: (spotKey: string) => void;
  openSharedSpot: (payload: ShareSpotPayload) => Promise<void>;
  setFieldContext: (spotKey: string, ctx: SpotFieldContext) => void;
  updateFieldFindings: (spotKey: string, patch: Partial<FieldFindings>) => void;
  resetFieldFindings: (spotKey: string) => void;
  setCalibrationResult: (spotKey: string, result: CalibrationResult | null) => void;
  toggleShortlist: (item: RecommendationItem) => void;
  removeShortlist: (spotKey: string) => void;
  setShortlistOpen: (open: boolean) => void;

  // Discussion actions
  setDiscussionOpen: (open: boolean) => void;
  setChatWide: (wide: boolean) => void;
  sendDiscussion: (message: string) => Promise<void>;
  clearDiscussion: () => void;
  retryDiscussion: (assistantId: string) => Promise<void>;
  applyStepMapAction: (action: MapAction | undefined) => void;
}

let controller: AbortController | null = null;
let discussController: AbortController | null = null;
let cameraNonce = 0;

const PERSIST_KEY = "launchgrid.workspace.v1";

interface PersistedWorkspace {
  breakEvenOverrides: Record<string, BreakEvenOverrides>;
  capitalAllocations: Record<string, CapitalAllocationOverrides>;
  fieldFindings: Record<string, FieldFindings>;
  shortlist: ShortlistEntry[];
}

function loadPersisted(): PersistedWorkspace {
  if (typeof window === "undefined") {
    return { breakEvenOverrides: {}, capitalAllocations: {}, fieldFindings: {}, shortlist: [] };
  }
  try {
    const raw = window.localStorage.getItem(PERSIST_KEY);
    if (!raw) return { breakEvenOverrides: {}, capitalAllocations: {}, fieldFindings: {}, shortlist: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspace>;
    return {
      breakEvenOverrides: parsed.breakEvenOverrides ?? {},
      capitalAllocations: parsed.capitalAllocations ?? {},
      fieldFindings: parsed.fieldFindings ?? {},
      shortlist: Array.isArray(parsed.shortlist) ? parsed.shortlist : [],
    };
  } catch {
    return { breakEvenOverrides: {}, capitalAllocations: {}, fieldFindings: {}, shortlist: [] };
  }
}

function savePersisted(data: PersistedWorkspace): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PERSIST_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota/private-mode storage failures.
  }
}

let localHydrated = false;

function scenarioOf(s: WorkspaceState): StoredScenario {
  return {
    city: currentCity(),
    budgetInr: s.budgetInr,
    queryText: s.queryText,
    profile: s.profile,
    maxDistanceKm: s.maxDistanceKm,
    nearAnchorType: s.nearAnchorType,
    home: s.home,
    homeLabel: s.homeLabel,
    alsoNear: s.alsoNear,
    preferredBusinessIds: s.preferredBusinessIds,
    excludedBusinessIds: s.excludedBusinessIds,
    findBusinessId: s.findBusinessId,
    desertBusinessId: s.desertBusinessId,
  };
}

const emptyProfile: UserProfile = {
  skills: [],
  time: null,
  risk: null,
  assets: [],
  payback_months: null,
  income_target_inr: null,
  monthly_rent_inr: null,
};

function withDivider(messages: DiscussionMessage[], request: AgentRunRequest): DiscussionMessage[] {
  const last = messages[messages.length - 1];
  if (!last) return messages;
  const where = `${formatInr(request.budget_inr)} · ${cityMeta(request.city).label}`;
  const divider: DiscussionMessage = {
    id: `d-${Date.now()}`,
    role: "divider",
    text: `New search: ${where}`,
    createdAt: new Date().toISOString(),
  };
  return [...(last.role === "divider" ? messages.slice(0, -1) : messages), divider];
}

function currentThread(messages: DiscussionMessage[]): DiscussionMessage[] {
  const cut = messages.map((m) => m.role).lastIndexOf("divider");
  return messages.slice(cut + 1);
}

function withRent(item: RecommendationItem, inr: number): RecommendationItem {
  const d = item.break_even_defaults;
  const source = inr === 0 ? "your own premises" : "your rent";
  return {
    ...item,
    break_even_defaults: {
      ...d,
      monthly_rent_inr: inr,
      assumptions_meta: { ...d.assumptions_meta, monthly_rent_inr: source },
    },
  };
}

export const useWorkspaceStore = create<WorkspaceState>()((set, get) => {
  function applyMapAction(action: MapAction | undefined, context: "run" | "discuss" | "user" = "run"): void {
    if (!action) return;
    if (context === "discuss" && actionSpecificity(action, cityMeta().zoom) <= 0) return;
    if (action.type === "fly_to" && action.target) {
      if (action.business_id && action.business_id !== get().heatmapBusinessId) {
        set((state) => ({
          heatmapBusinessId: action.business_id,
          cellRevealNonce: state.cellRevealNonce + 1,
        }));
      }
      get().flyTo(action.target, action.zoom ?? cityMeta().zoom);
    } else if (action.type === "highlight_cells") {
      if (action.business_id && action.business_id !== get().heatmapBusinessId) {
        set((state) => ({
          heatmapBusinessId: action.business_id,
          cellRevealNonce: state.cellRevealNonce + 1,
        }));
      }
      const cells = action.h3_cells ?? [];
      if (context !== "run" && cells.length > 0) {
        const points = cells.slice(0, 12).map(cellCenter);
        if (points.length === 1) get().flyTo(points[0], 14.4);
        else get().frameResults(points);
      }
    } else if (action.type === "show_peers" && action.target && action.h3_cells) {
      set({ peerFlash: { origin: action.target, cells: action.h3_cells } });
    }
  }

  function persistCurrent(): void {
    const s = get();
    savePersisted({
      breakEvenOverrides: s.breakEvenOverrides,
      capitalAllocations: s.capitalAllocations,
      fieldFindings: s.fieldFindings,
      shortlist: s.shortlist,
    });
  }

  async function execute(request: AgentRunRequest): Promise<void> {
    controller?.abort();
    discussController?.abort();
    const local = new AbortController();
    controller = local;
    set({
      runStatus: "running",
      steps: [],
      runError: null,
      lastRequest: request,
      result: null,
      relocalizing: false,
      selected: null,
      inspectorTab: "overview",
      peerFlash: null,
      notice: null,
      compare: null,
      pinMode: false,
      openStepId: null,
      discussionOpen: false,
      discussionStatus: "idle",
      discussionError: null,
      discussionMessages: withDivider(get().discussionMessages, request),
      discussionLiveSteps: [],
      discussionSuggestions: [],
    });

    try {
      await api.streamAgentRun(
        request,
        (event) => {
          if (local.signal.aborted) return;
          if (event.type === "step") {
            const step = event.data;
            set((state) => {
              const existing = state.steps.findIndex((s) => s.step_id === step.step_id);
              const steps = [...state.steps];
              if (existing === -1) steps.push(step);
              else steps[existing] = step;
              return { steps };
            });
            if (step.status === "done") {
              playSfx("step");
              applyMapAction(step.map_action);
            }
          } else if (event.type === "result") {
            const result = event.data;
            set((state) => ({
              result,
              runStatus: "done",
              resultNonce: state.resultNonce + 1,
              peerFlash: null,
              heatmapBusinessId: result.heatmap_business_id ?? state.heatmapBusinessId,
            }));
            if (request.mode !== "inspect_point") get().frameResults(result.recommendations.map((r) => r.centroid));
            playSfx("ready");
          } else {
            set({
              runStatus: "error",
              runError: `${event.data.message} Your map and inputs are untouched.`,
            });
          }
        },
        local.signal,
      );
      if (!local.signal.aborted && get().runStatus === "running") {
        set({
          runStatus: "error",
          runError: "The agent stopped before returning a result.",
        });
      }
    } catch (error) {
      if (local.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      set({
        runStatus: "error",
        runError:
          error instanceof ApiError
            ? `${error.message} Your map and inputs are untouched.`
            : "Something went wrong while running the analysis. Your map and inputs are untouched.",
      });
    }
  }

  return {
    locale: "en",
    mode: "recommend",
    view3d: false,
    sfxEnabled: false,
    showCells: true,
    showCompetitors: true,
    showAnchors: true,
    showPeers: false,
    basemap: "map",

    queryText: "",
    budgetInr: 1_000_000,
    home: null,
    homeLabel: null,
    alsoNear: [],
    nearAnchorType: null,
    maxDistanceKm: 3,
    pinMode: false,
    profile: emptyProfile,
    findBusinessId: null,
    preferredBusinessIds: [],
    excludedBusinessIds: [],
    desertBusinessId: null,
    demoPreset: false,

    runStatus: "idle",
    steps: [],
    runError: null,
    lastRequest: null,
    result: null,
    relocalizing: false,
    resultNonce: 0,
    notice: null,
    lastIntent: null,
    openStepId: null,

    heatmapBusinessId: null,
    cellRevealNonce: 0,
    selected: null,
    inspectorTab: "overview",
    selecting: false,
    hoveredRecId: null,
    peerFlash: null,
    inspectPoint: null,
    camera: null,
    compare: null,

    breakEvenOverrides: {},
    capitalAllocations: {},
    fieldContexts: {},
    fieldFindings: {},
    calibrationResults: {},
    shortlist: [],
    shortlistOpen: false,
    cityBenchmarkOpen: false,

    discussionOpen: false,
    chatWide: false,
    discussionStatus: "idle",
    discussionError: null,
    discussionMessages: [],
    discussionLiveSteps: [],
    discussionSuggestions: [],

    setMode: (mode) => {
      if (mode === get().mode) return;
      controller?.abort();
      discussController?.abort();
      playSfx("tick");
      set({
        mode,
        demoPreset: false,
        pinMode: false,
        runStatus: "idle",
        steps: [],
        runError: null,
        result: null,
        selected: null,
        inspectorTab: "overview",
        peerFlash: null,
        notice: null,
        lastIntent: null,
        compare: null,
        inspectPoint: null,
        showPeers: false,
        discussionOpen: false,
        discussionStatus: "idle",
        discussionError: null,
        discussionLiveSteps: [],
        discussionSuggestions: [],
        heatmapBusinessId:
          mode === "find_location"
            ? get().findBusinessId
            : mode === "service_desert"
              ? get().desertBusinessId
              : null,
      });
    },
    toggle3d: () => {
      playSfx("tick");
      set((state) => ({ view3d: !state.view3d }));
    },
    toggleSfx: () => {
      const next = !get().sfxEnabled;
      setSfxEnabled(next);
      set({ sfxEnabled: next });
      playSfx("tick");
    },
    setLayer: (layer, value) => set({ [layer]: value } as Pick<WorkspaceState, typeof layer>),
    setBasemap: (basemap) => {
      if (basemap === get().basemap) return;
      playSfx("tick");
      set({ basemap });
    },

    setQueryText: (queryText) => set({ queryText, demoPreset: false }),
    setBudget: (budgetInr) =>
      set((state) => ({
        budgetInr,
        demoPreset: false,
        lastIntent: state.lastIntent && { ...state.lastIntent, budget_inr: budgetInr },
      })),
    setHome: (home, label = null) =>
      set({ home, homeLabel: home ? label : null, alsoNear: [], pinMode: false, demoPreset: false }),
    setMaxDistance: (maxDistanceKm) => set({ maxDistanceKm, demoPreset: false }),
    setPinMode: (pinMode) => set({ pinMode }),
    toggleSkill: (skill) =>
      set((state) => {
        const has = state.profile.skills.includes(skill);
        return {
          demoPreset: false,
          profile: {
            ...state.profile,
            skills: has ? state.profile.skills.filter((s) => s !== skill) : [...state.profile.skills, skill],
          },
        };
      }),
    setTime: (time) => set((state) => ({ demoPreset: false, profile: { ...state.profile, time } })),
    setRisk: (risk) => set((state) => ({ demoPreset: false, profile: { ...state.profile, risk } })),
    toggleAsset: (asset) =>
      set((state) => {
        const assets = state.profile.assets ?? [];
        return {
          demoPreset: false,
          profile: {
            ...state.profile,
            assets: assets.includes(asset) ? assets.filter((a) => a !== asset) : [...assets, asset],
          },
        };
      }),
    setPaybackMonths: (payback_months) =>
      set((state) => ({ demoPreset: false, profile: { ...state.profile, payback_months } })),
    setIncomeTarget: (income_target_inr) =>
      set((state) => ({ demoPreset: false, profile: { ...state.profile, income_target_inr } })),
    applyArjunPreset: () =>
      set({
        mode: "recommend",
        lastIntent: null,
        queryText: arjunQueryForCity(cityMeta().label),
        budgetInr: ARJUN_PRESET.budgetInr,
        home: null,
        homeLabel: null,
        alsoNear: [],
        nearAnchorType: null,
        preferredBusinessIds: [],
        excludedBusinessIds: [],
        profile: emptyProfile,
        demoPreset: true,
      }),

    run: async (overrides) => {
      const state = get();
      const overridesChangeQuery = Boolean(
        overrides &&
          (overrides.budget_inr !== undefined ||
            overrides.query_text !== undefined ||
            overrides.business_id !== undefined ||
            overrides.point !== undefined ||
            overrides.home !== undefined ||
            (overrides.mode !== undefined && overrides.mode !== "recommend")),
      );
      const isDemoPreset =
        overrides?.demo_preset !== undefined ? overrides.demo_preset : overridesChangeQuery ? false : state.demoPreset;
      if (overridesChangeQuery && overrides?.demo_preset === undefined && state.demoPreset) {
        set({ demoPreset: false });
      }
      const request: AgentRunRequest = {
        mode: state.mode,
        city: currentCity(),
        query_text: state.queryText.trim() || undefined,
        budget_inr: state.budgetInr,
        home: state.home ?? undefined,
        also_near: state.mode !== "inspect_point" && state.home && state.alsoNear.length ? state.alsoNear : undefined,
        max_distance_km: state.mode !== "inspect_point" && state.home ? state.maxDistanceKm : undefined,
        near_anchor_type:
          state.mode === "recommend" || state.mode === "find_location" ? state.nearAnchorType : null,
        business_id:
          state.mode === "find_location"
            ? (state.findBusinessId ?? undefined)
            : state.mode === "service_desert"
              ? (state.desertBusinessId ?? undefined)
              : undefined,
        preferred_business_ids:
          state.mode === "recommend" && state.preferredBusinessIds.length ? state.preferredBusinessIds : undefined,
        excluded_business_ids:
          state.mode === "recommend" && state.excludedBusinessIds.length ? state.excludedBusinessIds : undefined,
        point: state.mode === "inspect_point" ? (state.inspectPoint ?? undefined) : undefined,
        profile: state.profile,
        locale: "en",
        data_mode: DATA_MODE,
        demo_preset: isDemoPreset,
        ...overrides,
      };
      await execute(request);
    },
    retry: async () => {
      const last = get().lastRequest;
      if (last) await execute(last);
    },
    cancelRun: () => {
      controller?.abort();
      if (get().runStatus === "running") set({ runStatus: "idle", steps: [] });
    },
    inspectAt: async (point) => {
      playSfx("tick");
      set({ inspectPoint: point, demoPreset: false });
      await get().run({ mode: "inspect_point", point, demo_preset: false });
    },
    findLocationsFor: async (businessId) => {
      playSfx("tick");
      set({ findBusinessId: businessId, heatmapBusinessId: businessId, demoPreset: false });
      await get().run({ mode: "find_location", business_id: businessId, demo_preset: false });
    },
    setDesertBusinessId: (desertBusinessId) => set({ desertBusinessId, demoPreset: false }),
    applyIntent: (intent, opts) => {
      const state = get();
      const areas = intent.area ? [intent.area, ...(intent.other_areas ?? [])] : [];
      const names = areas.map((a) => a.name).join(", ");
      const label = areas.length ? `near ${names}` : null;
      const hints = intent.profile ?? {};
      const profile: UserProfile = {
        ...state.profile,
        skills: [...new Set([...state.profile.skills, ...(hints.skills ?? [])])],
        time: hints.time ?? state.profile.time,
        risk: hints.risk ?? state.profile.risk,
        assets: [...new Set([...(state.profile.assets ?? []), ...(hints.assets ?? [])])].filter(
          (a) => !(a === "owns_space" && hints.monthly_rent_inr),
        ),
        monthly_rent_inr: hints.monthly_rent_inr ?? state.profile.monthly_rent_inr ?? null,
        payback_months: hints.payback_months ?? state.profile.payback_months,
        income_target_inr: hints.income_target_inr ?? state.profile.income_target_inr,
      };
      const findOne =
        (opts?.switchMode ?? true) && intent.mode_hint === "find_location" && intent.business_ids.length === 1;
      set({
        demoPreset: false,
        lastIntent:
          opts?.switchMode === false ? { ...intent, budget_inr: intent.budget_inr ?? state.budgetInr } : intent,
        budgetInr: intent.budget_inr ?? state.budgetInr,
        ...(intent.area
          ? {
              home: intent.area.position,
              homeLabel: label,
              alsoNear: areas.slice(1).map((a) => a.position),
              pinMode: false,
            }
          : {}),
        ...(intent.max_distance_km ? { maxDistanceKm: Math.min(10, Math.max(1, intent.max_distance_km)) } : {}),
        nearAnchorType: intent.near_anchor_type ?? null,
        profile,
        preferredBusinessIds: findOne ? [] : intent.business_ids,
        excludedBusinessIds: intent.excluded_business_ids,
        ...(findOne ? { mode: "find_location" as AppMode, findBusinessId: intent.business_ids[0] } : {}),
      });
      return Boolean(intent.budget_inr);
    },
    clearBusinessPreference: () => set({ preferredBusinessIds: [], excludedBusinessIds: [], lastIntent: null }),
    setNearAnchorType: (nearAnchorType) => set({ nearAnchorType, demoPreset: false }),
    runServiceDeserts: async (businessId) => {
      playSfx("tick");
      const nextBiz = businessId === undefined ? get().desertBusinessId : businessId;
      set({ desertBusinessId: nextBiz, heatmapBusinessId: nextBiz, demoPreset: false });
      await get().run({ mode: "service_desert", business_id: nextBiz ?? undefined, demo_preset: false });
    },
    setCityBenchmarkOpen: (cityBenchmarkOpen) => set({ cityBenchmarkOpen }),

    selectRecommendation: (item, tab = "overview") => {
      if (!item) {
        set({ selected: null, inspectorTab: "overview", showPeers: false });
        return;
      }
      playSfx("tick");
      set({
        selected: item,
        inspectorTab: tab,
        heatmapBusinessId: item.business_id,
        showPeers: false,
        peerFlash: null,
        discussionOpen: false,
      });
      get().flyTo(item.centroid, 14.4, 15);
    },
    setInspectorTab: (inspectorTab) => set({ inspectorTab }),
    selectCell: async (h3Index, businessOverride) => {
      const state = get();
      const businessId = businessOverride ?? state.heatmapBusinessId;
      if (!businessId) return;
      if (businessOverride) set({ heatmapBusinessId: businessOverride });
      const ranked = state.result?.recommendations.find(
        (r) => r.h3_index === h3Index && r.business_id === businessId,
      );
      if (ranked) {
        state.selectRecommendation(ranked);
        return;
      }
      set({ selecting: true });
      try {
        const item = await api.dossier({
          h3_index: h3Index,
          business_id: businessId,
          budget_inr: state.budgetInr,
          profile: state.profile,
          home: state.home ?? undefined,
        });
        if (item) {
          playSfx("tick");
          set({ selected: item, inspectorTab: "overview", showPeers: false, peerFlash: null });
          if (businessOverride) get().flyTo(item.centroid, 14.4, 15);
        }
      } catch {
        set({ notice: "Could not load that locality. Try again." });
      } finally {
        set({ selecting: false });
      }
    },
    setHoveredRec: (hoveredRecId) => set({ hoveredRecId }),
    flyTo: (center, zoom, bearing) => set({ camera: { center, zoom, bearing, nonce: ++cameraNonce } }),
    frameResults: (points) => {
      if (points.length > 0) set({ camera: { center: points[0], zoom: cityMeta().zoom, fit: points, nonce: ++cameraNonce } });
    },
    resetCamera: () => get().flyTo(cityMeta().center, cityMeta().zoom),
    openCompare: (a, b) => set({ compare: [a, b] }),
    closeCompare: () => set({ compare: null }),
    setNotice: (notice) => set({ notice }),
    toggleStep: (stepId) => set((state) => ({ openStepId: state.openStepId === stepId ? null : stepId })),
    focusStep: (stepId) => {
      set({ openStepId: stepId });
      if (typeof document !== "undefined") {
        requestAnimationFrame(() =>
          document.getElementById(`step-${stepId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
        );
      }
    },

    hydrateLocalWorkspace: () => {
      if (localHydrated) return;
      localHydrated = true;
      const persisted = loadPersisted();
      const scenario = loadScenario(currentCity());
      if (typeof document !== "undefined") document.documentElement.lang = "en";
      set({
        locale: "en",
        breakEvenOverrides: persisted.breakEvenOverrides,
        capitalAllocations: persisted.capitalAllocations,
        fieldFindings: persisted.fieldFindings,
        shortlist: persisted.shortlist,
        ...(scenario ?? {}),
      });
    },

    setBreakEvenOverride: (spotKey, patch) => {
      set((state) => {
        const next = { ...(state.breakEvenOverrides[spotKey] ?? {}), ...patch };
        return {
          breakEvenOverrides: { ...state.breakEvenOverrides, [spotKey]: next },
        };
      });
      persistCurrent();
    },

    resetBreakEvenOverrides: (spotKey) => {
      set((state) => {
        const next = { ...state.breakEvenOverrides };
        delete next[spotKey];
        return { breakEvenOverrides: next };
      });
      persistCurrent();
    },

    syncPlanOverrides: (spotKey, overrides) => {
      get().hydrateLocalWorkspace();
      set((state) => {
        const findings = state.fieldFindings[spotKey];
        const rent = overrides.monthly_rent_inr;
        const calibrationResults = { ...state.calibrationResults };
        delete calibrationResults[spotKey];
        return {
          breakEvenOverrides: { ...state.breakEvenOverrides, [spotKey]: { ...overrides } },
          calibrationResults,
          ...(findings && findings.actual_monthly_rent_inr !== null && typeof rent === "number"
            ? { fieldFindings: { ...state.fieldFindings, [spotKey]: { ...findings, actual_monthly_rent_inr: rent } } }
            : {}),
        };
      });
      persistCurrent();
    },

    applyRentEverywhere: (inr) => {
      set((state) => {
        const assets = (state.profile.assets ?? []).filter((a) => a !== "owns_space");
        const own = inr === 0;
        return {
          demoPreset: false,
          profile: {
            ...state.profile,
            assets: own ? [...assets, "owns_space" as Asset] : assets,
            monthly_rent_inr: own ? null : inr,
          },
          result: state.result
            ? { ...state.result, recommendations: state.result.recommendations.map((r) => withRent(r, inr)) }
            : null,
          selected: state.selected ? withRent(state.selected, inr) : null,
          notice: own
            ? "No rent (own premises) is now used for every spot."
            : `A rent of ${formatInr(inr)} a month is now used for every spot.`,
        };
      });
    },

    setCapitalAllocation: (spotKey, patch) => {
      set((state) => ({
        capitalAllocations: {
          ...state.capitalAllocations,
          [spotKey]: { ...(state.capitalAllocations[spotKey] ?? {}), ...patch },
        },
      }));
      persistCurrent();
    },

    resetCapitalAllocation: (spotKey) => {
      set((state) => {
        const next = { ...state.capitalAllocations };
        delete next[spotKey];
        return { capitalAllocations: next };
      });
      persistCurrent();
    },

    openSharedSpot: async (payload) => {
      const city = currentCity();
      const profile: UserProfile = payload.p ? { ...emptyProfile, ...payload.p } : get().profile;
      set({ budgetInr: payload.cap, profile, heatmapBusinessId: payload.b, selecting: true });
      try {
        const item = await api.dossier({
          h3_index: payload.h,
          business_id: payload.b,
          budget_inr: payload.cap,
          profile,
        });
        if (!item) {
          set({ notice: "That shared spot could not be found in this metro." });
          return;
        }
        const spotKey = spotStorageKey(city, item.id);
        const expandedField = expandFieldFindings(payload.ff);
        const bizLabel = localizeBusinessName(item.business_id, item.business_name);
        const shown: RecommendationItem = { ...item, rank: 1 };
        const request: AgentRunRequest = {
          mode: "recommend",
          city,
          budget_inr: payload.cap,
          profile,
          locale: "en",
          data_mode: DATA_MODE,
        };
        set((state) => ({
          mode: "recommend",
          runStatus: "done",
          steps: [],
          runError: null,
          lastRequest: request,
          result: {
            run_id: `shared-${item.id}`,
            mode: "recommend",
            city,
            request,
            heatmap_business_id: item.business_id,
            recommendations: [shown],
            avoid: [],
            ranking: payload.rb ? { basis: payload.rb, label: "shared spot", note: "" } : undefined,
            synthesis: null,
          },
          resultNonce: state.resultNonce + 1,
          selected: shown,
          inspectorTab: expandedField ? "verify" : "overview",
          heatmapBusinessId: item.business_id,
          breakEvenOverrides: payload.ov
            ? { ...state.breakEvenOverrides, [spotKey]: payload.ov }
            : state.breakEvenOverrides,
          capitalAllocations: payload.alloc
            ? { ...state.capitalAllocations, [spotKey]: payload.alloc }
            : state.capitalAllocations,
          fieldFindings: expandedField
            ? { ...state.fieldFindings, [spotKey]: expandedField }
            : state.fieldFindings,
          notice: `Opened shared analysis for ${bizLabel} in ${item.area_name}${expandedField ? " (includes sender's field verification)" : ""}.`,
        }));
        persistCurrent();
        get().flyTo(item.centroid, 14.4, 15);
      } catch {
        set({ notice: "Could not load the shared spot link. Try again." });
      } finally {
        set({ selecting: false });
      }
    },

    setFieldContext: (spotKey, ctx) =>
      set((state) => ({ fieldContexts: { ...state.fieldContexts, [spotKey]: ctx } })),

    updateFieldFindings: (spotKey, patch) => {
      set((state) => {
        const current = state.fieldFindings[spotKey] ?? EMPTY_FIELD_FINDINGS;
        const updated: FieldFindings = { ...current, ...patch };
        const nextOverrides = { ...state.breakEvenOverrides };
        if (patch.actual_monthly_rent_inr !== undefined) {
          const ov = { ...(nextOverrides[spotKey] ?? {}) };
          if (patch.actual_monthly_rent_inr === null) delete ov.monthly_rent_inr;
          else ov.monthly_rent_inr = patch.actual_monthly_rent_inr;
          nextOverrides[spotKey] = ov;
        }
        const nextCals = { ...state.calibrationResults };
        delete nextCals[spotKey];
        return {
          fieldFindings: { ...state.fieldFindings, [spotKey]: updated },
          breakEvenOverrides: nextOverrides,
          calibrationResults: nextCals,
        };
      });
      persistCurrent();
    },

    resetFieldFindings: (spotKey) => {
      set((state) => {
        const next = { ...state.fieldFindings };
        const surveyedRent = next[spotKey]?.actual_monthly_rent_inr;
        delete next[spotKey];
        const nextCals = { ...state.calibrationResults };
        delete nextCals[spotKey];
        const breakEvenOverrides = { ...state.breakEvenOverrides };
        if (surveyedRent !== null && surveyedRent !== undefined && breakEvenOverrides[spotKey]) {
          const rest = { ...breakEvenOverrides[spotKey] };
          delete rest.monthly_rent_inr;
          breakEvenOverrides[spotKey] = rest;
        }
        return { fieldFindings: next, calibrationResults: nextCals, breakEvenOverrides };
      });
      persistCurrent();
    },

    setCalibrationResult: (spotKey, result) =>
      set((state) => {
        const next = { ...state.calibrationResults };
        if (result) next[spotKey] = result;
        else delete next[spotKey];
        return { calibrationResults: next };
      }),

    toggleShortlist: (item) => {
      const city = currentCity();
      const key = spotStorageKey(city, item.id);
      const exists = get().shortlist.some((e) => e.spotKey === key);
      const bizLabel = localizeBusinessName(item.business_id, item.business_name);
      playSfx("tick");
      if (exists) {
        set((state) => ({
          shortlist: state.shortlist.filter((e) => e.spotKey !== key),
          notice: `Removed ${bizLabel} · ${item.area_name} from shortlist.`,
        }));
      } else {
        const entry: ShortlistEntry = {
          spotKey: key,
          city,
          cityLabel: cityMeta(city).label,
          savedAt: new Date().toISOString(),
          item,
          rankingBasis: get().result?.ranking?.basis,
        };
        set((state) => ({
          shortlist: [entry, ...state.shortlist].slice(0, 6),
          notice: `Saved ${bizLabel} · ${item.area_name} to shortlist.`,
        }));
      }
      persistCurrent();
    },

    removeShortlist: (spotKey) => {
      set((state) => ({
        shortlist: state.shortlist.filter((e) => e.spotKey !== spotKey),
        notice: null,
      }));
      persistCurrent();
    },

    setShortlistOpen: (shortlistOpen) => set({ shortlistOpen }),

    setDiscussionOpen: (discussionOpen) => set({ discussionOpen }),
    setChatWide: (chatWide) => set({ chatWide }),

    clearDiscussion: () => {
      discussController?.abort();
      set({
        discussionStatus: "idle",
        discussionError: null,
        discussionMessages: [],
        discussionLiveSteps: [],
        discussionSuggestions: [],
      });
    },

    retryDiscussion: async (assistantId) => {
      const messages = get().discussionMessages;
      const at = messages.findIndex((m) => m.id === assistantId);
      const question = messages[at - 1];
      if (at < 1 || question?.role !== "user") return;
      set({ discussionMessages: messages.filter((_, i) => i !== at && i !== at - 1) });
      await get().sendDiscussion(question.text);
    },

    applyStepMapAction: (action) => applyMapAction(action, "user"),

    sendDiscussion: async (rawMessage) => {
      const text = rawMessage.trim();
      if (!text) return;
      discussController?.abort();
      const local = new AbortController();
      discussController = local;

      const state = get();
      const city = currentCity();
      const selectedKey = state.selected ? spotStorageKey(city, state.selected.id) : undefined;
      const userMsg: DiscussionMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        text,
        spotKey: selectedKey,
        createdAt: new Date().toISOString(),
      };

      const history = currentThread(state.discussionMessages)
        .slice(-10)
        .flatMap((m) => (m.role === "divider" ? [] : [{ role: m.role, content: m.text }]));
      const scenarioAt = (itemId: string) => {
        const key = spotStorageKey(city, itemId);
        return { break_even_overrides: state.breakEvenOverrides[key], field_findings: state.fieldFindings[key] };
      };
      const req: AgentDiscussRequest = {
        city,
        message: text,
        mode: state.mode,
        budget_inr: state.budgetInr,
        home: state.home ?? undefined,
        max_distance_km: state.mode !== "inspect_point" && state.home ? state.maxDistanceKm : undefined,
        business_id: state.mode === "find_location" ? (state.findBusinessId ?? undefined) : undefined,
        profile: state.profile,
        history,
        recommendations: (state.result?.recommendations ?? []).map((r) => ({
          rank: r.rank,
          id: r.id,
          business_id: r.business_id,
          business_name: r.business_name,
          area_name: r.area_name,
          h3_index: r.h3_index,
          ...scenarioAt(r.id),
        })),
        selected: state.selected
          ? {
              business_id: state.selected.business_id,
              h3_index: state.selected.h3_index,
              area_name: state.selected.area_name,
              ...scenarioAt(state.selected.id),
            }
          : undefined,
        locale: "en",
        data_mode: DATA_MODE,
        demo_preset: state.demoPreset,
      };

      set((s) => ({
        discussionOpen: true,
        discussionStatus: "streaming",
        discussionError: null,
        discussionLiveSteps: [],
        discussionMessages: [...s.discussionMessages, userMsg],
      }));

      const turnSteps: AgentStepEvent[] = [];
      let receivedMessage = false;

      try {
        await api.streamDiscuss(
          req,
          (event) => {
            if (local.signal.aborted) return;
            if (event.type === "step") {
              const step = event.data;
              const idx = turnSteps.findIndex((x) => x.step_id === step.step_id);
              if (idx === -1) turnSteps.push(step);
              else turnSteps[idx] = step;
              set({ discussionLiveSteps: [...turnSteps] });
              if (step.status === "done") {
                playSfx("step");
                applyMapAction(step.map_action, "discuss");
              }
            } else if (event.type === "message") {
              receivedMessage = true;
              const payload = event.data;
              const assistantMsg: DiscussionMessage = {
                id: payload.turn_id,
                role: "assistant",
                text: payload.text,
                steps: [...turnSteps],
                citations: payload.citations,
                flagged_numbers: payload.flagged_numbers,
                origin: payload.origin,
                provider: payload.provider ?? null,
                model: payload.model ?? null,
                latency_ms: payload.latency_ms ?? null,
                spotKey: selectedKey,
                createdAt: new Date().toISOString(),
              };
              set((s) => ({
                discussionStatus: "idle",
                discussionLiveSteps: [],
                discussionSuggestions: payload.suggested_prompts,
                discussionMessages: [...s.discussionMessages, assistantMsg],
              }));
              playSfx("ready");
            } else {
              set({ discussionStatus: "error", discussionError: event.data.message, discussionLiveSteps: [] });
            }
          },
          local.signal,
        );
        if (!local.signal.aborted && !receivedMessage && get().discussionStatus === "streaming") {
          set({
            discussionStatus: "error",
            discussionError: "The advisor stopped before answering. Try asking again.",
            discussionLiveSteps: [],
          });
        }
      } catch (error) {
        if (local.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        set({
          discussionStatus: "error",
          discussionError:
            error instanceof ApiError ? error.message : "Could not reach the advisor right now. Try again.",
          discussionLiveSteps: [],
        });
      }
    },
  };
});

setFormatLocale("en");
useWorkspaceStore.subscribe((state, prev) => {
  const now = scenarioOf(state);
  const before = scenarioOf(prev);
  if ((Object.keys(now) as (keyof StoredScenario)[]).some((key) => now[key] !== before[key])) saveScenario(now);
});
