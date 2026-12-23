import { create } from "zustand";
import type { Basemap } from "@/components/map/BlueprintMap";
import { ApiError, DATA_MODE, api } from "@/lib/api/client";
import { EMPTY_FIELD_FINDINGS, spotStorageKey } from "@/lib/calibration";
import { formatIdr, setFormatLocale } from "@/lib/format";
import { cityMeta, currentCity } from "@/lib/city";
import { loadSavedLocale, localizeBusinessName, mrAQueryForLocale, saveLocale } from "@/lib/i18n";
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
} from "@/types/citylyst";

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

export const MR_A_PRESET = {
  label: "Mr. A — IDR 50M",
  queryText: "I was just laid off and have Rp50M in severance. What business should I open in Surabaya?",
  budgetIdr: 50_000_000,
} as const;

/** The demo scenario's question, phrased for the city being viewed. */
export function mrAQueryText(): string {
  return MR_A_PRESET.queryText.replace("Surabaya", cityMeta().label);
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
  budgetIdr: number;
  home: LngLat | null;
  homeLabel: string | null;
  /** More places to search around ("Gubeng atau Ngagel"), next to `home`. */
  alsoNear: LngLat[];
  /** "dekat kampus": only spots near one of the city's main places of this kind; null for no such condition. */
  nearAnchorType: NearAnchorType | null;
  maxDistanceKm: number;
  pinMode: boolean;
  profile: UserProfile;
  findBusinessId: string | null;
  desertBusinessId: string | null;
  /** Recommend mode: types the prompt asked for ("kuliner") or ruled out ("bukan laundry"). */
  preferredBusinessIds: string[];
  excludedBusinessIds: string[];
  /** True ONLY when explicitly activated via the Mr. A preset; resets on any user input edit. */
  demoPreset: boolean;

  // Agent run
  runStatus: RunStatus;
  steps: AgentStepEvent[];
  runError: string | null;
  lastRequest: AgentRunRequest | null;
  result: AgentRunResult | null;
  /** The finished result is being fetched again in the newly chosen language. */
  relocalizing: boolean;
  /** Bumped when a run lands a result; a language rewrite of that result does not bump it. */
  resultNonce: number;
  notice: string | null;
  /** What the last sentence said, kept across the run so the results can state what was not understood. */
  lastIntent: IntentResult | null;
  /** Timeline row whose raw tool output is expanded. */
  openStepId: string | null;

  // Map + selection
  heatmapBusinessId: string | null;
  /** Bumped when a search brings a different hexagon layer to the map, so it sweeps in. */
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
  /** Desktop: the docked chat column at its wide width. */
  chatWide: boolean;
  discussionStatus: "idle" | "streaming" | "error";
  discussionError: string | null;
  discussionMessages: DiscussionMessage[];
  discussionLiveSteps: AgentStepEvent[];
  discussionSuggestions: string[];

  setLocale: (locale: Locale) => void;
  setMode: (mode: AppMode) => void;
  toggle3d: () => void;
  toggleSfx: () => void;
  setLayer: (layer: "showCells" | "showCompetitors" | "showAnchors" | "showPeers", value: boolean) => void;
  setBasemap: (basemap: Basemap) => void;

  setQueryText: (text: string) => void;
  setBudget: (idr: number) => void;
  setHome: (home: LngLat | null, label?: string | null) => void;
  setMaxDistance: (km: number) => void;
  setPinMode: (on: boolean) => void;
  toggleSkill: (skill: string) => void;
  setTime: (time: TimeAvailability | null) => void;
  setRisk: (risk: RiskTolerance | null) => void;
  toggleAsset: (asset: Asset) => void;
  setPaybackMonths: (months: number | null) => void;
  setIncomeTarget: (idr: number | null) => void;
  applyMrAPreset: () => void;

  run: (overrides?: Partial<AgentRunRequest>) => Promise<void>;
  retry: () => Promise<void>;
  cancelRun: () => void;
  inspectAt: (point: LngLat) => Promise<void>;
  findLocationsFor: (businessId: string) => Promise<void>;
  setDesertBusinessId: (businessId: string | null) => void;
  /** Fill the composer from a parsed free-text prompt; returns false when it named no budget. */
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
  /** Fly to where every one of these places is in view. */
  frameResults: (points: LngLat[]) => void;
  resetCamera: () => void;
  openCompare: (a: RecommendationItem, b: RecommendationItem) => void;
  closeCompare: () => void;
  setNotice: (notice: string | null) => void;
  toggleStep: (stepId: string) => void;
  /** Open a step's raw output and scroll it into view (used by synthesis citations). */
  focusStep: (stepId: string) => void;

  // Calibration, break-even overrides & shortlist actions
  hydrateLocalWorkspace: () => void;
  setBreakEvenOverride: (spotKey: string, patch: Partial<BreakEvenOverrides>) => void;
  resetBreakEvenOverrides: (spotKey: string) => void;
  /** Take over the costs a document revision ended with, so card, saved list and chat show them too. */
  syncPlanOverrides: (spotKey: string, overrides: BreakEvenOverrides) => void;
  /** Use one monthly rent for every spot (0 = own premises): in the profile and in what is on screen now. */
  applyRentEverywhere: (idr: number) => void;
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
  /** Ask the question behind a no-AI reply again; the old pair is replaced, not repeated. */
  retryDiscussion: (assistantId: string) => Promise<void>;
  applyStepMapAction: (action: MapAction | undefined) => void;
}

let controller: AbortController | null = null;
let discussController: AbortController | null = null;
let cameraNonce = 0;

const PERSIST_KEY = "citylyst.workspace.v1";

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

/** The part of the state that describes the person's plan, kept for this tab across modes, pages and cities. */
function scenarioOf(s: WorkspaceState): StoredScenario {
  return {
    city: currentCity(),
    budgetIdr: s.budgetIdr,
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
  income_target_idr: null,
  monthly_rent_idr: null,
};

/** The chat so far, closed off with a line that says which search the next answers are about. */
function withDivider(messages: DiscussionMessage[], request: AgentRunRequest, locale: Locale): DiscussionMessage[] {
  const last = messages[messages.length - 1];
  if (!last) return messages;
  const where = `${formatIdr(request.budget_idr)} · ${cityMeta(request.city).label}`;
  const divider: DiscussionMessage = {
    id: `d-${Date.now()}`,
    role: "divider",
    text: locale === "id" ? `Pencarian baru: ${where}` : `New search: ${where}`,
    createdAt: new Date().toISOString(),
  };
  return [...(last.role === "divider" ? messages.slice(0, -1) : messages), divider];
}

/** What the advisor may treat as this conversation: everything since the last change of results. */
function currentThread(messages: DiscussionMessage[]): DiscussionMessage[] {
  const cut = messages.map((m) => m.role).lastIndexOf("divider");
  return messages.slice(cut + 1);
}

/** An item with another monthly rent in its defaults, tagged with where the figure came from. */
function withRent(item: RecommendationItem, idr: number): RecommendationItem {
  const d = item.break_even_defaults;
  const source = idr === 0 ? "your own premises" : "your rent";
  return {
    ...item,
    break_even_defaults: {
      ...d,
      monthly_rent_idr: idr,
      assumptions_meta: { ...d.assumptions_meta, monthly_rent_idr: source },
    },
  };
}

export const useWorkspaceStore = create<WorkspaceState>()((set, get) => {
  /**
   * Move the map for one tool step. In a discussion a city-wide fly-to (the city profile step) would pull
   * the camera away from the spot being discussed, so only actions that point somewhere specific move it.
   */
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
      // Re-running a search for the layer already on the map leaves it alone: nothing new arrives.
      if (action.business_id && action.business_id !== get().heatmapBusinessId) {
        set((state) => ({
          heatmapBusinessId: action.business_id,
          cellRevealNonce: state.cellRevealNonce + 1,
        }));
      }
      // Frame the highlighted cells themselves (their H3 centres), not the city centre.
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
      discussionMessages: withDivider(get().discussionMessages, request, get().locale),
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
            // Frame the leads so their markers can be told apart: left at the opening zoom, leads in
            // one town of a large regency (Lumajang) pile up. A checked spot already has the camera on it.
            if (request.mode !== "inspect_point") get().frameResults(result.recommendations.map((r) => r.centroid));
            playSfx("ready");
          } else {
            // The server's text names the internal error in English; say it in the person's language instead.
            set({
              runStatus: "error",
              runError:
                get().locale === "id"
                  ? "Server belum berhasil menyelesaikan analisis ini. Peta dan pengaturanmu tidak berubah."
                  : `${event.data.message} Your map and inputs are untouched.`,
            });
          }
        },
        local.signal,
      );
      // A stream that ends without a result or an error is still a failure.
      if (!local.signal.aborted && get().runStatus === "running") {
        set({
          runStatus: "error",
          runError:
            get().locale === "id"
              ? "Agen berhenti sebelum mengembalikan hasil."
              : "The agent stopped before returning a result.",
        });
      }
    } catch (error) {
      if (local.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      set({
        runStatus: "error",
        runError:
          get().locale === "id"
            ? "Server belum berhasil menyelesaikan analisis ini. Peta dan pengaturanmu tidak berubah."
            : error instanceof ApiError
              ? `${error.message} Your map and inputs are untouched.`
              : "Something went wrong while running the analysis. Your map and inputs are untouched.",
      });
    }
  }

  /**
   * After a language switch, fetch the finished run again in the new language and swap in the texts the
   * backend writes in it (the summary and the step notes) without clearing the screen: the cards, the open
   * spot and the chat stay as they are. The Mr A preset question is swapped for its translation, because
   * the backend writes the summary in the language of the question.
   */
  async function relocalize(locale: Locale): Promise<void> {
    const state = get();
    const last = state.lastRequest;
    if (!last || state.runStatus !== "done" || !state.result || last.locale === locale) return;
    const city = cityMeta().label;
    const otherLocale: Locale = locale === "id" ? "en" : "id";
    const presetQuestion = last.query_text === mrAQueryForLocale(city, otherLocale);
    const request: AgentRunRequest = {
      ...last,
      locale,
      ...(presetQuestion ? { query_text: mrAQueryForLocale(city, locale) } : {}),
    };
    if (presetQuestion && state.queryText.trim() === last.query_text) set({ queryText: request.query_text ?? "" });

    controller?.abort();
    const local = new AbortController();
    controller = local;
    set({ relocalizing: true, lastRequest: request });
    const steps: AgentStepEvent[] = [];
    try {
      await api.streamAgentRun(
        request,
        (event) => {
          if (local.signal.aborted) return;
          if (event.type === "step") {
            const i = steps.findIndex((s) => s.step_id === event.data.step_id);
            if (i === -1) steps.push(event.data);
            else steps[i] = event.data;
          } else if (event.type === "result") {
            // Cards, scores and the open spot carry no language of their own (the app localizes them), so
            // only the texts written in the run's language are swapped.
            const current = get().result;
            if (!current) return;
            set({
              result: { ...current, synthesis: event.data.synthesis, empty: event.data.empty ?? current.empty },
              steps: steps.length ? steps : get().steps,
            });
          }
        },
        local.signal,
      );
    } catch {
      // The texts stay in the old language; the result itself is unchanged.
    } finally {
      if (controller === local) set({ relocalizing: false });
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
    budgetIdr: 50_000_000,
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

    setLocale: (locale) => {
      if (locale === get().locale) return;
      saveLocale(locale);
      playSfx("tick");
      set({ locale });
      void relocalize(locale);
    },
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
        // The map shows what the new form is about: the business already picked for Find a spot,
        // otherwise nothing until a run brings its own layer. A layer left from the last mode
        // ("Barbershop · room to open" over an empty Recommend form) reads as part of the new one.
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
    setBudget: (budgetIdr) =>
      set((state) => ({
        budgetIdr,
        demoPreset: false,
        // A budget set by hand answers "no budget was mentioned".
        lastIntent: state.lastIntent && { ...state.lastIntent, budget_idr: budgetIdr },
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
    setIncomeTarget: (income_target_idr) =>
      set((state) => ({ demoPreset: false, profile: { ...state.profile, income_target_idr } })),
    applyMrAPreset: () =>
      set({
        mode: "recommend",
        lastIntent: null,
        queryText: mrAQueryForLocale(cityMeta().label, get().locale),
        budgetIdr: MR_A_PRESET.budgetIdr,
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
          (overrides.budget_idr !== undefined ||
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
        budget_idr: state.budgetIdr,
        home: state.home ?? undefined,
        also_near: state.mode !== "inspect_point" && state.home && state.alsoNear.length ? state.alsoNear : undefined,
        max_distance_km: state.mode !== "inspect_point" && state.home ? state.maxDistanceKm : undefined,
        // Always sent (null for none), so a condition removed here is not read back from the sentence.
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
        locale: state.locale,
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
      const label = areas.length ? (state.locale === "id" ? `dekat ${names}` : `near ${names}`) : null;
      const hints = intent.profile ?? {};
      const profile: UserProfile = {
        ...state.profile,
        skills: [...new Set([...state.profile.skills, ...(hints.skills ?? [])])],
        time: hints.time ?? state.profile.time,
        risk: hints.risk ?? state.profile.risk,
        // A rent stated now overrules own premises remembered from an earlier sentence.
        assets: [...new Set([...(state.profile.assets ?? []), ...(hints.assets ?? [])])].filter(
          (a) => !(a === "owns_space" && hints.monthly_rent_idr),
        ),
        monthly_rent_idr: hints.monthly_rent_idr ?? state.profile.monthly_rent_idr ?? null,
        payback_months: hints.payback_months ?? state.profile.payback_months,
        income_target_idr: hints.income_target_idr ?? state.profile.income_target_idr,
      };
      // "Where is the best spot for a laundry?" opens find-a-spot, except while typing in the composer.
      const findOne =
        (opts?.switchMode ?? true) && intent.mode_hint === "find_location" && intent.business_ids.length === 1;
      set({
        demoPreset: false,
        // The form shows its own budget field, so a note typed there never lacks one.
        lastIntent:
          opts?.switchMode === false ? { ...intent, budget_idr: intent.budget_idr ?? state.budgetIdr } : intent,
        budgetIdr: intent.budget_idr ?? state.budgetIdr,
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
      return Boolean(intent.budget_idr);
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
        // Picking a spot shows its details; the chat stays one tab away in the same column.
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
          budget_idr: state.budgetIdr,
          profile: state.profile,
          home: state.home ?? undefined,
        });
        if (item) {
          playSfx("tick");
          set({ selected: item, inspectorTab: "overview", showPeers: false, peerFlash: null });
          // Jumping to a cell from a list (not from a map click) needs the camera to follow.
          if (businessOverride) get().flyTo(item.centroid, 14.4, 15);
        }
      } catch {
        set({
          notice:
            get().locale === "id"
              ? "Gagal memuat rincian lingkungan tersebut. Coba lagi."
              : "Could not load that neighborhood. Try again.",
        });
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
      const savedLocale = loadSavedLocale();
      if (localHydrated) {
        // Coming back from the document or the landing page: memory is newer than storage.
        if (savedLocale !== get().locale) set({ locale: savedLocale });
        return;
      }
      localHydrated = true;
      const persisted = loadPersisted();
      const scenario = loadScenario(currentCity());
      if (typeof document !== "undefined") document.documentElement.lang = savedLocale;
      set({
        locale: savedLocale,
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
        const rent = overrides.monthly_rent_idr;
        const calibrationResults = { ...state.calibrationResults };
        delete calibrationResults[spotKey];
        return {
          breakEvenOverrides: { ...state.breakEvenOverrides, [spotKey]: { ...overrides } },
          calibrationResults,
          // A surveyed rent outranks the sliders, so it has to follow the revision or it would win over it.
          ...(findings && findings.actual_monthly_rent_idr !== null && typeof rent === "number"
            ? { fieldFindings: { ...state.fieldFindings, [spotKey]: { ...findings, actual_monthly_rent_idr: rent } } }
            : {}),
        };
      });
      persistCurrent();
    },

    applyRentEverywhere: (idr) => {
      set((state) => {
        const assets = (state.profile.assets ?? []).filter((a) => a !== "owns_space");
        const own = idr === 0;
        return {
          demoPreset: false,
          profile: {
            ...state.profile,
            assets: own ? [...assets, "owns_space" as Asset] : assets,
            monthly_rent_idr: own ? null : idr,
          },
          result: state.result
            ? { ...state.result, recommendations: state.result.recommendations.map((r) => withRent(r, idr)) }
            : null,
          selected: state.selected ? withRent(state.selected, idr) : null,
          notice:
            state.locale === "id"
              ? own
                ? "Sewa Rp0 (tempat sendiri) dipakai di semua lokasi."
                : `Sewa ${formatIdr(idr)} per bulan dipakai di semua lokasi.`
              : own
                ? "No rent (own premises) is now used for every spot."
                : `A rent of ${formatIdr(idr)} a month is now used for every spot.`,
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
      set({ budgetIdr: payload.cap, profile, heatmapBusinessId: payload.b, selecting: true });
      try {
        const item = await api.dossier({
          h3_index: payload.h,
          business_id: payload.b,
          budget_idr: payload.cap,
          profile,
        });
        if (!item) {
          set({
            notice:
              get().locale === "id"
                ? "Lokasi yang dibagikan tidak ditemukan di kota ini."
                : "That shared spot could not be found in this city.",
          });
          return;
        }
        const spotKey = spotStorageKey(city, item.id);
        const expandedField = expandFieldFindings(payload.ff);
        const loc = get().locale;
        const bizLabel = localizeBusinessName(item.business_id, item.business_name, loc);
        const shown: RecommendationItem = { ...item, rank: 1 };
        const request: AgentRunRequest = {
          mode: "recommend",
          city,
          budget_idr: payload.cap,
          profile,
          locale: loc,
          data_mode: DATA_MODE,
        };
        set((state) => ({
          // One result is a result: the Results and AI tabs work on it like on a search of one's own.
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
          notice:
            loc === "id"
              ? `Membuka analisis bersama untuk ${bizLabel} di ${item.area_name}${expandedField ? " (termasuk catatan survei pengirim)" : ""}.`
              : `Opened shared analysis for ${bizLabel} in ${item.area_name}${expandedField ? " (includes sender's field verification)" : ""}.`,
        }));
        persistCurrent();
        get().flyTo(item.centroid, 14.4, 15);
      } catch {
        set({
          notice:
            get().locale === "id"
              ? "Gagal memuat tautan lokasi bersama. Coba lagi."
              : "Could not load the shared spot link. Try again.",
        });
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
        if (patch.actual_monthly_rent_idr !== undefined) {
          const ov = { ...(nextOverrides[spotKey] ?? {}) };
          if (patch.actual_monthly_rent_idr === null) delete ov.monthly_rent_idr;
          else ov.monthly_rent_idr = patch.actual_monthly_rent_idr;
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
        const surveyedRent = next[spotKey]?.actual_monthly_rent_idr;
        delete next[spotKey];
        const nextCals = { ...state.calibrationResults };
        delete nextCals[spotKey];
        // The survey also wrote its rent on the slider; resetting it must not leave that behind.
        const breakEvenOverrides = { ...state.breakEvenOverrides };
        if (surveyedRent !== null && surveyedRent !== undefined && breakEvenOverrides[spotKey]) {
          const rest = { ...breakEvenOverrides[spotKey] };
          delete rest.monthly_rent_idr;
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
      const loc = get().locale;
      const bizLabel = localizeBusinessName(item.business_id, item.business_name, loc);
      playSfx("tick");
      if (exists) {
        set((state) => ({
          shortlist: state.shortlist.filter((e) => e.spotKey !== key),
          notice:
            loc === "id"
              ? `${bizLabel} · ${item.area_name} dihapus dari daftar tersimpan.`
              : `Removed ${bizLabel} · ${item.area_name} from shortlist.`,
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
          notice:
            loc === "id"
              ? `${bizLabel} · ${item.area_name} disimpan ke daftar tersimpan.`
              : `Saved ${bizLabel} · ${item.area_name} to shortlist.`,
        }));
      }
      persistCurrent();
    },

    removeShortlist: (spotKey) => {
      set((state) => ({
        shortlist: state.shortlist.filter((e) => e.spotKey !== spotKey),
        notice: null, // "saved to shortlist" must not outlive the saved entry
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
        budget_idr: state.budgetIdr,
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
        locale: state.locale,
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
            discussionError:
              get().locale === "id"
                ? "Penasihat AI berhenti sebelum menjawab. Silakan tanyakan lagi."
                : "The advisor stopped before answering. Try asking again.",
            discussionLiveSteps: [],
          });
        }
      } catch (error) {
        if (local.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        set({
          discussionStatus: "error",
          discussionError:
            error instanceof ApiError
              ? error.message
              : get().locale === "id"
                ? "Tidak dapat menghubungi penasihat AI saat ini. Coba lagi."
                : "Could not reach the advisor right now. Try again.",
          discussionLiveSteps: [],
        });
      }
    },
  };
});

// Formatted numbers follow the interface language (lib/format.ts): IDR 50M / 47,295 in English,
// Rp50 juta / 47.295 in Indonesian. Registered before any component subscribes, so it runs first.
setFormatLocale(useWorkspaceStore.getState().locale);
useWorkspaceStore.subscribe((state, prev) => {
  if (state.locale !== prev.locale) setFormatLocale(state.locale);
  const now = scenarioOf(state);
  const before = scenarioOf(prev);
  if ((Object.keys(now) as (keyof StoredScenario)[]).some((key) => now[key] !== before[key])) saveScenario(now);
});
