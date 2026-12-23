/**
 * Citylyst domain contract shared by the frontend and the FastAPI backend.
 * Mirrors docs/frontend-plan.md §6. Runtime validation lives in
 * `src/lib/api/schemas.ts`; keep the two files in lockstep.
 */

export type AppMode = "recommend" | "inspect_point" | "find_location" | "service_desert";
export type CompetitionPattern = "dispersed" | "clustered";
export type UserFitLevel = "good_fit" | "conditional_fit" | "low_fit";
export type UserFitBasis = "budget" | "profile";
export type ConfidenceLevel = "high" | "medium" | "low";
export type PermitRiskLevel = "low" | "medium_low" | "medium_high" | "high";
export type ZoningStatus = "allowed" | "restricted" | "not_available";
export type DataMode = "mock" | "live";
export type Locale = "en" | "id";

/** `[lng, lat]`, GeoJSON order. */
export type LngLat = [number, number];

export interface SourceCitation {
  /** e.g. "Overture Maps Places" */
  source: string;
  /** e.g. "CDLA Permissive 2.0" */
  license: string;
  /** e.g. "2026-10" */
  as_of: string;
  url?: string;
}

export type AgentToolName =
  | "get_city_profile"
  | "get_demand"
  | "get_competitors"
  | "get_anchors"
  | "score_locations"
  | "get_similar_areas"
  | "get_saturated"
  | "check_permit"
  | "required_customers"
  | "compare"
  | "inspect_area_by_name"
  | "alternatives_at_cell"
  | "simulate_what_if"
  | "compare_cities"
  | "business_plan"
  | "budget_scenarios"
  | "top_spots";

export type ZoningCheck = "unchecked" | "allowed" | "restricted";
export type CalibrationVerdict = "go" | "caution" | "reconsider";

export interface MapAction {
  type: "fly_to" | "highlight_cells" | "show_peers";
  target?: LngLat;
  zoom?: number;
  h3_cells?: string[];
  /** Which business layer the map should switch to, if any. */
  business_id?: string;
}

export interface AgentStepEvent {
  step_id: string;
  index: number;
  tool: AgentToolName;
  status: "running" | "done" | "error";
  /** Human-readable log line, e.g. `get_city_profile(Surabaya)` */
  label: string;
  /** e.g. "12 peer areas avg 5.1 vs 1 actual" */
  summary?: string;
  duration_ms?: number;
  /** Map choreography hook. */
  map_action?: MapAction;
  /** Raw tool payload, shown in the UI as an audit trail. */
  raw_output?: Record<string, unknown>;
}

/** Quartiles of the similar areas' existing counts, and the gap against each. */
export interface PeerSpread {
  q25: number;
  median: number;
  q75: number;
  /** q25 − existing: the gap a cautious owner should trust. */
  gap_q25: number;
  /** median − existing */
  gap_median: number;
  /** Similar areas that have more of this business than this area (0–12). */
  peers_with_more: number;
}

/**
 * Which gap orders a run's lists. Set by the profile's risk tolerance:
 * low → conservative (lower quartile of similar areas, low-confidence cells
 * dropped), medium → median, high or unset → mean (the standard Expected).
 */
export type RankingBasis = "mean" | "median" | "conservative";

export interface RankingInfo {
  basis: RankingBasis;
  /** List header, e.g. "ranked by share of expected supply missing · median of similar areas". */
  label: string;
  /** One-sentence explanation for a tooltip. */
  note: string;
}

export type OpportunityComponentId =
  | "headroom"
  | "demand"
  | "payback"
  | "capital_fit"
  | "confidence"
  | "ease"
  | "purchasing_power";

/** Why an idea ranks where it does: a weighted sum of 0–1 parts, shown as 0–100. */
export interface Opportunity {
  score: number;
  components: { id: OpportunityComponentId; value: number; weight: number }[];
  /** How well the mapped places cover this business type in the city (0–1); shrinks thin evidence. */
  type_coverage: number;
}

export interface RecommendationItem {
  id: string;
  rank: number;
  business_id: string;
  business_name: string;
  area_name: string;
  /** District (kecamatan) the spot sits in, when the data names it. */
  kecamatan?: string | null;
  h3_index: string;
  centroid: LngLat;
  catchment_radius_m: number;
  competition_pattern: CompetitionPattern;
  scores: {
    /** The demand score: how many of the city's areas this one beats, 0–100. */
    feasibility: number;
    feasibility_percentile: number;
    /** Wajar(h, b) */
    expected_count: number;
    /** Ada(h, b) */
    existing_count: number;
    /** Wajar − Ada */
    gap: number;
    /**
     * Spread of the 12 similar areas whose mean is `expected_count`. Live mode
     * only; absent in fixture mode and in artefacts built before it existed.
     */
    peer_spread?: PeerSpread;
    /** Opportunity index that orders city-wide idea lists. Absent in find-a-spot mode and older results. */
    opportunity?: Opportunity | null;
    /** Residents per mapped shop of this type, here (absent when there is none) and across the city. */
    density?: { residents_per_business?: number | null; city_residents_per_business: number } | null;
  };
  confidence: {
    level: ConfidenceLevel;
    reason: string;
  };
  user_fit: {
    level: UserFitLevel;
    reasons: string[];
    /** "budget": no profile was given, so a good fit only means the start-up capital fits. */
    basis?: UserFitBasis;
  };
  comparable_areas: {
    peer_count: number;
    peer_avg_existing: number;
    peer_cells: { h3_index: string; area_name: string; existing: number; centroid: LngLat }[];
    top_factors: { factor: string; weight_pct: number; value_label: string }[];
  };
  risks: string[];
  permit: {
    /** KBLI 2025, the edition OSS has used since June 2026. */
    kbli_code: string;
    kbli_title: string;
    /** The KBLI 2020 code, when it changed: many guides still quote it. */
    kbli_2020_code?: string | null;
    risk_level: PermitRiskLevel;
    license_summary: string;
    /** `tag` is the short name for the result card ("SPP-IRT"). */
    special_requirements: { text: string; tag?: string | null; source_url?: string }[];
    zoning_status: ZoningStatus;
    gistaru_url: string;
  };
  break_even_defaults: {
    catchment_population: number;
    initial_capital_idr: number;
    monthly_rent_idr: number;
    /** Wages of paid staff besides the owner, at the city's minimum wage. Absent or 0 = the owner runs it alone. */
    staff_monthly_idr?: number;
    staff_count?: number;
    staff_role?: string | null;
    /** Utilities, supplies and the rest; never wages. */
    other_monthly_costs_idr: number;
    avg_ticket_idr: number;
    gross_margin_pct: number;
    payback_months: number;
    open_days_per_month: number;
    /** Owner's monthly income target, counted as a cost like rent. Absent or 0 = break-even only. */
    owner_income_idr?: number;
    /** Per-field provenance: the literal "assumption" or a source name. */
    assumptions_meta: Record<string, "assumption" | string>;
  };
  citations: SourceCitation[];
}

export interface SaturatedItem {
  id: string;
  business_id: string;
  business_name: string;
  area_name: string;
  h3_index: string;
  centroid: LngLat;
  expected_count: number;
  existing_count: number;
  gap: number;
  note: string;
}

export type TimeAvailability = "full_time" | "part_time" | "passive";
export type RiskTolerance = "low" | "medium" | "high";

/** What the person already has. `owns_space` = they open in their own premises, so rent is 0 in every figure. */
export type Asset = "owns_space" | "owns_motorbike" | "owns_car";

export interface UserProfile {
  skills: string[];
  time: TimeAvailability | null;
  risk: RiskTolerance | null;
  assets?: Asset[];
  /** Months to win the start-up capital back (6–48). Null = default 18. */
  payback_months?: number | null;
  /** Monthly income the person needs from the business, on top of its costs. */
  income_target_idr?: number | null;
  /** Monthly rent they stated; replaces the assumption at every spot (own premises win). */
  monthly_rent_idr?: number | null;
}

/** "dekat kampus": a kind of place the spot must be near (within 1 km of one of the city's main ones). */
export type NearAnchorType = "campus" | "school" | "market" | "mall" | "office" | "station" | "hospital";

export interface AgentRunRequest {
  mode: AppMode;
  city: string;
  query_text?: string;
  budget_idr: number;
  /** M1: optional home pin. */
  home?: LngLat;
  /** More places to search around ("Gubeng atau Ngagel"), each with the same maximum distance. */
  also_near?: LngLat[];
  max_distance_km?: number;
  /** M1/M2: null means no such condition; leave it out to let the backend read it from query_text. */
  near_anchor_type?: NearAnchorType | null;
  /** M2: business to locate. */
  business_id?: string;
  /** M1: business types the person asked for ("kuliner") or ruled out ("bukan laundry"). */
  preferred_business_ids?: string[];
  excluded_business_ids?: string[];
  /** M3: the inspected point. */
  point?: LngLat;
  profile: UserProfile;
  locale?: Locale;
  /** Explicit data provenance passed to the backend LLM. */
  data_mode?: DataMode;
  /** True only when triggered via the Mr. A demo preset button/link. */
  demo_preset?: boolean;
}

export type IntentGoal =
  | "long_term"
  | "fast_payback"
  | "side_income"
  | "passive"
  | "full_time"
  | "beginner"
  | "low_risk"
  | "high_risk";

/** What one free-text sentence says (POST /agent/parse-intent). Empty fields were not in the text. */
export interface IntentArea {
  name: string;
  kind: "kecamatan" | "kelurahan" | "landmark";
  kecamatan?: string | null;
  position: LngLat;
}

export interface IntentResult {
  city_id: string | null;
  /** "default": the text named no supported city, so the current one is used. */
  city_source: "text" | "default";
  /** The other cities the text offers as an alternative ("di Malang atau Surabaya"). */
  other_city_ids?: string[];
  /** A city the text names that has no data yet (e.g. "Jakarta"). */
  unsupported_city?: string | null;
  /** A business the text names that has no scores; `covered_by` is the scored type its shops count under. */
  unscored_business?: { term: string; business_type_id: string; covered_by?: string | null } | null;
  /** The language the sentence is clearly written in, when it can be told. */
  language?: "en" | "id" | null;
  budget_idr?: number | null;
  budget_range?: number[] | null;
  rent_idr?: number | null;
  area?: IntentArea | null;
  /** "Gubeng atau Ngagel": every area after the first. */
  other_areas?: IntentArea[];
  max_distance_km?: number | null;
  near_anchor_type?: NearAnchorType | null;
  business_ids: string[];
  excluded_business_ids: string[];
  sectors: string[];
  goals: IntentGoal[];
  profile: Partial<UserProfile>;
  mode_hint?: "recommend" | "find_location" | null;
}

export interface AgentSynthesis {
  text: string;
  /** Pills that link the narrative back to the tool output it came from. */
  citations: { step_id: string; label: string }[];
  /** Numbers in the narrative the server could not match to tool output. */
  flagged_numbers: string[];
  /** "template" = deterministic fixture text, "llm" = live model output. */
  origin: "template" | "llm";
  /** Live LLM provider name (e.g. "openai", "deepseek", "anthropic", "openrouter"). */
  provider?: string | null;
  /** Exact model identifier that produced this response. */
  model?: string | null;
  /** End-to-end LLM latency in milliseconds. */
  latency_ms?: number | null;
}

export interface AgentHealthStatus {
  narration: "llm" | "template";
  providers: string | null;
  /** The chat's own chain when it has one; null when the chat uses `providers`. */
  chat?: string | null;
}

export interface AgentRunResult {
  run_id: string;
  mode: AppMode;
  city: string;
  request: AgentRunRequest;
  /** Business whose gap layer the map should show by default. */
  heatmap_business_id: string | null;
  recommendations: RecommendationItem[];
  avoid: SaturatedItem[];
  /** Live mode: what orders `recommendations`. Fixture mode omits it (mean gap). */
  ranking?: RankingInfo;
  synthesis: AgentSynthesis | null;
  inspected_point?: {
    h3_index: string;
    centroid: LngLat;
    area_name: string;
    in_coverage: boolean;
  };
  /** Present when filters left nothing to rank. Never an empty screen. */
  empty?: {
    reason: string;
    suggestions: string[];
    code?: "mock_gate";
    /** Set when the budget alone left nothing: the cheapest entry point, offered as a one-click rerun. */
    retry_budget_idr?: number;
    /** The businesses that need the least capital, when the budget covers none. */
    closest_options?: BusinessCapital[];
  };
  /** Asked for by name but not in the list, e.g. a bakery that needs more than the budget. */
  notes?: (BusinessCapital & { code: "over_budget" })[];
}

export interface BusinessCapital {
  business_id: string;
  business_name: string;
  capital_min_idr: number;
}

export type AgentStreamEvent =
  | { type: "step"; data: AgentStepEvent }
  | { type: "result"; data: AgentRunResult }
  | { type: "error"; data: { message: string } };

export interface HexCell {
  h3_index: string;
  area_name: string;
  feasibility: number;
  expected_count: number;
  existing_count: number;
  gap: number;
  /** Passed the feasibility threshold (top quartile of the city). */
  eligible: boolean;
  confidence: ConfidenceLevel;
}

export interface CellLayerResponse {
  city: string;
  business_id: string;
  /** Percentile (0–100) a cell must reach to be rankable. */
  feasibility_threshold_pct: number;
  cells: HexCell[];
}

export interface BusinessType {
  id: string;
  name: string;
  short_name: string;
  kbli_code: string;
  competition_pattern: CompetitionPattern;
  catchment_radius_m: number;
  capital_min_idr: number;
  capital_max_idr: number;
  segment_label: string;
}

export type AnchorType = "campus" | "station" | "hospital" | "market" | "mall" | "office";

export interface AnchorPoint {
  id: string;
  name: string;
  type: AnchorType;
  position: LngLat;
}

export interface PoiPoint {
  id: string;
  label: string;
  position: LngLat;
  h3_index: string;
}

export interface CityProfile {
  id: string;
  name: string;
  center: LngLat;
  zoom: number;
  cell_count: number;
  population: number;
  h3_resolution: number;
  data_layers: string[];
  area_names: { name: string; position: LngLat }[];
  /** Live mode: districts with the most open business room, busiest first (drives example prompts). */
  featured_areas?: FeaturedArea[];
  /** Live mode: whether the pipeline judged this city's data good enough for recommendations. */
  readiness?: CityReadiness;
}

export interface FeaturedArea {
  /** Kecamatan name. */
  name: string;
  /** Its kelurahan with the most open room. */
  kelurahan?: string | null;
  /** Gap-weighted centre of the district's open spots. */
  position: LngLat;
  open_spots: number;
  business_types: number;
}

export interface CityReadiness {
  status: "ready" | "limited_data";
  reasons: string[];
}

/** `GET /cities` row. */
export interface CitySummary {
  id: string;
  name: string;
  readiness: CityReadiness["status"];
}

export interface HoldoutSeries {
  key: "model" | "population" | "activity" | "random";
  label: string;
  recall_pct: number[];
}

export interface HoldoutReport {
  /** "fixture" until the real holdout run has been measured. */
  status: "fixture" | "measured";
  business_scope: string;
  holdout_share_pct: number;
  k_values: number[];
  series: HoldoutSeries[];
  headline: {
    k: number;
    model_recall_pct: number;
    population_recall_pct: number;
    activity_recall_pct?: number;
    random_recall_pct: number;
    lift_vs_population: number;
  };
  note: string;
}

export interface DataCoverageRow {
  category: string;
  overture: number;
  foursquare: number;
  osm: number;
  merged: number;
}

export interface DataSourceInfo {
  name: string;
  provides: string;
  license: string;
  as_of: string;
  url: string;
}

export interface SpatialCvBusinessRow {
  business_id: string;
  name: string;
  pois: number;
  ring: number;
  model_recall_at_25: number;
  glm_recall_at_25: number;
  knn_recall_at_25: number;
  population_recall_at_25: number;
  activity_recall_at_25?: number;
  count_morans_i: number | null;
  count_morans_p: number | null;
  residual_morans_i: number | null;
  residual_morans_p: number | null;
}

/** Spatial block cross-validation (whole H3 blocks held out). */
export interface SpatialCvReport {
  status: "fixture" | "measured";
  method: string;
  folds: number;
  block_resolution: number;
  blocks: number;
  k_values: number[];
  series: HoldoutSeries[];
  headline: HoldoutReport["headline"];
  by_business: SpatialCvBusinessRow[];
  note: string;
}

export interface MethodologyReport {
  holdout: HoldoutReport;
  spatial_cv?: SpatialCvReport;
  coverage: {
    status: "fixture" | "measured";
    rows: DataCoverageRow[];
  };
  sources: DataSourceInfo[];
}

/* ------------------------------------------------------------------ Ground-truth calibration */
export interface FieldCompetitor {
  poi_id: string;
  name: string;
  distance_m: number;
  sources: string;
}

export interface FieldAnchorGroup {
  type: string;
  count: number;
  names: string[];
}

export interface SurveyChecklistItem {
  id: string;
  category: "competitors" | "demand" | "rent" | "permit";
  title: string;
  detail: string;
  action_url?: string;
}

export interface SpotFieldContext {
  h3_index: string;
  business_id: string;
  area_name: string;
  catchment_radius_m: number;
  nearest_competitors: FieldCompetitor[];
  nearby_anchors: FieldAnchorGroup[];
  checklist: SurveyChecklistItem[];
}

export interface FieldFindings {
  extra_unmapped_competitors: number;
  closed_competitor_ids: string[];
  actual_monthly_rent_idr: number | null;
  zoning_check: ZoningCheck;
  checked_items: string[];
  notes: string;
}

/**
 * Every cost input the person may change, wherever they change it (sliders, survey, document revision). One
 * shape, so a change made in one place reaches all of them.
 */
export interface BreakEvenOverrides {
  initial_capital_idr?: number | null;
  monthly_rent_idr?: number | null;
  staff_monthly_idr?: number | null;
  other_monthly_costs_idr?: number | null;
  avg_ticket_idr?: number | null;
  gross_margin_pct?: number | null;
  payback_months?: number | null;
  owner_income_idr?: number | null;
}

export interface CapitalAllocationOverrides {
  lease_deposit_idr?: number;
  equipment_fitout_idr?: number;
  initial_stock_idr?: number;
}

export interface CalibrateRequest {
  h3_index: string;
  business_id: string;
  budget_idr: number;
  profile: UserProfile;
  home?: LngLat;
  findings: FieldFindings;
  break_even_overrides?: BreakEvenOverrides;
  language?: "en" | "id";
}

export interface CalibrationResult {
  h3_index: string;
  business_id: string;
  area_name: string;
  raw_existing: number;
  closed_mapped_count: number;
  extra_unmapped_competitors: number;
  adjusted_existing: number;
  expected_count: number;
  raw_gap: number;
  adjusted_gap: number;
  ranking_basis: RankingBasis;
  raw_ranked_gap: number;
  adjusted_ranked_gap: number;
  adjusted_gap_median?: number | null;
  adjusted_gap_q25?: number | null;
  effective_rent_idr: number;
  raw_customers_per_day: number;
  adjusted_customers_per_day: number;
  raw_opportunity_score?: number | null;
  adjusted_opportunity_score?: number | null;
  catchment_population: number;
  adjusted_share_pct?: number | null;
  zoning_check: ZoningCheck;
  verdict: CalibrationVerdict;
  verdict_label: string;
  reasons: string[];
  synthesis: AgentSynthesis;
}

/* ------------------------------------------------------------------ Grounded multi-turn discussion */
export interface DiscussionTurn {
  role: "user" | "assistant";
  content: string;
}

export interface DiscussionRecommendationRef {
  rank: number;
  id: string;
  business_id: string;
  business_name: string;
  area_name: string;
  h3_index: string;
  break_even_overrides?: BreakEvenOverrides;
  field_findings?: FieldFindings;
}

export interface DiscussionSelectedSpot {
  business_id: string;
  h3_index: string;
  area_name?: string;
  break_even_overrides?: BreakEvenOverrides;
  field_findings?: FieldFindings;
}

export interface AgentDiscussRequest {
  city: string;
  message: string;
  mode: AppMode;
  budget_idr: number;
  home?: LngLat;
  max_distance_km?: number;
  business_id?: string;
  profile: UserProfile;
  history: DiscussionTurn[];
  recommendations: DiscussionRecommendationRef[];
  selected?: DiscussionSelectedSpot;
  locale?: Locale;
  data_mode?: DataMode;
  demo_preset?: boolean;
}

export interface DiscussionMessagePayload {
  turn_id: string;
  text: string;
  citations: { step_id: string; label: string }[];
  flagged_numbers: string[];
  origin: "template" | "llm";
  provider?: string | null;
  model?: string | null;
  latency_ms?: number | null;
  suggested_prompts: string[];
}

export type AgentDiscussStreamEvent =
  | { type: "step"; data: AgentStepEvent }
  | { type: "message"; data: DiscussionMessagePayload }
  | { type: "error"; data: { message: string } };

export interface DiscussionMessage {
  id: string;
  /** "divider" marks where a new search replaced the results the chat above was about. */
  role: "user" | "assistant" | "divider";
  text: string;
  steps?: AgentStepEvent[];
  citations?: { step_id: string; label: string }[];
  flagged_numbers?: string[];
  origin?: "template" | "llm";
  provider?: string | null;
  model?: string | null;
  latency_ms?: number | null;
  spotKey?: string;
  createdAt: string;
}

/* ------------------------------------------------------------------ Shortlist & Launch Blueprint */
export interface ShortlistEntry {
  spotKey: string;
  city: string;
  cityLabel: string;
  savedAt: string;
  item: RecommendationItem;
  rankingBasis?: RankingBasis;
}

export interface BlueprintSnapshot {
  id: string;
  createdAt: string;
  city: string;
  cityLabel: string;
  isFixture: boolean;
  item: RecommendationItem;
  rankingBasis?: RankingBasis;
  breakEvenOverrides?: BreakEvenOverrides;
  capitalAllocation?: CapitalAllocationOverrides;
  fieldContext?: SpotFieldContext | null;
  fieldFindings?: FieldFindings | null;
  calibration?: CalibrationResult | null;
  discussionTakeaways: { question: string; answer: string; origin?: "template" | "llm" }[];
  /** Business-plan document state (absent on blueprints saved before the plan existed). */
  budgetIdr?: number;
  profile?: UserProfile;
  home?: LngLat | null;
  plan?: BusinessPlan | null;
  planOverrides?: PlanOverrides;
  sections?: Partial<Record<DocumentSectionId, boolean>>;
  strategy?: DocumentStrategy | null;
  revisions?: DocumentRevision[];
}

/* ------------------------------------------------------------------ Business plan & document revision */
export type PlanScenarioId = "conservative" | "base" | "optimistic";

export interface BusinessPlanScenario {
  id: PlanScenarioId;
  customers_per_day: number;
  monthly_revenue_idr: number;
  monthly_gross_profit_idr: number;
  monthly_operating_profit_idr: number;
  payback_months: number | null;
  share_of_residents_pct: number | null;
}

export type CapitalLineId = "lease_deposit" | "equipment_fitout" | "initial_stock" | "working_capital";

/** Same arithmetic as the chat's business_plan tool (`POST /cities/{city}/business-plan`). */
export interface BusinessPlan {
  business_id: string;
  business_name: string;
  area_name: string;
  kecamatan?: string | null;
  city: string;
  h3_index: string;
  opportunity_score: number;
  capital: {
    total_idr: number;
    budget_idr: number;
    budget_left_idr: number;
    type_range_idr: number[];
    lines: { id: CapitalLineId; idr: number }[];
  };
  monthly_costs: {
    rent_idr: number;
    staff_idr?: number;
    staff_count?: number;
    staff_role?: string | null;
    other_idr: number;
    owner_income_idr: number;
    total_idr: number;
  };
  unit_economics: {
    avg_ticket_idr: number;
    gross_margin_pct: number;
    profit_per_customer_idr: number;
    open_days_per_month: number;
  };
  break_even: {
    operating_customers_per_day: number | null;
    operating_revenue_idr: number | null;
    payback_customers_per_day: number;
    payback_months_target: number;
  };
  scenarios: BusinessPlanScenario[];
  market: {
    catchment_residents: number;
    catchment_radius_m: number;
    existing_count: number;
    expected_count: number;
    gap: number;
    feasibility: number;
    confidence: string;
    peer_count: number;
    nearest_competitors: { name: string; distance_m: number }[];
  };
  permit: { kbli_code: string; risk_level: string };
  risks: string[];
  assumptions_meta: Record<string, string>;
}

export type PlanOverrides = BreakEvenOverrides;

export type DocumentSectionId =
  | "opportunity"
  | "plan"
  | "competitors"
  | "finance"
  | "strategy"
  | "advisor"
  | "field"
  | "roadmap"
  | "sources";

export interface DocumentStrategy {
  text: string;
  origin: "llm" | "template";
  provider?: string | null;
  model?: string | null;
}

export interface DocumentRevision {
  id: string;
  instruction: string;
  reply: string;
  changes: string[];
  understood: boolean;
  createdAt: string;
}

export interface ReviseDocumentRequest {
  city: string;
  h3_index: string;
  business_id: string;
  budget_idr: number;
  profile: UserProfile;
  home?: LngLat;
  overrides: Record<string, number>;
  sections: Partial<Record<DocumentSectionId, boolean>>;
  strategy?: string | null;
  strategy_origin?: "llm" | "template" | null;
  instruction: string;
  locale?: Locale;
  data_mode: DataMode;
}

export interface ReviseDocumentResult {
  reply: string;
  understood: boolean;
  overrides: Record<string, number>;
  sections: Record<string, boolean>;
  strategy: DocumentStrategy | null;
  plan: BusinessPlan;
  changes: string[];
}

/* ------------------------------------------------------------------ Location search & cross-city */
export interface SearchPlaceResult {
  id: string;
  name: string;
  kind: string;
  subtitle: string;
  position: LngLat;
  h3_index?: string | null;
}

export interface CityBenchmarkLead {
  business_id: string;
  business_name: string;
  area_name: string;
  h3_index: string;
  feasibility: number;
  expected_count: number;
  existing_count: number;
  gap: number;
  ranked_gap: number;
  required_customers_per_day: number;
}

export interface CityBenchmarkRow {
  city_id: string;
  city_name: string;
  readiness: "ready" | "limited_data";
  population: number;
  cell_count: number;
  open_cells: number;
  desert_cells: number;
  top_lead?: CityBenchmarkLead | null;
}

export interface CompareCitiesResponse {
  budget_idr: number;
  business_id?: string | null;
  ranking_basis: RankingBasis;
  cities: CityBenchmarkRow[];
  note: string;
}
