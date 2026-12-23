"""Pydantic mirror of frontend/src/types/citylyst.ts (keep the three files in lockstep)."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

LngLat = tuple[float, float]


class RequestModel(BaseModel):
    """Base of every request body and the models nested in one: NaN and ±Infinity are rejected with a
    422 instead of reaching the engine, where they end in a 500 or in nonsense rankings."""

    model_config = ConfigDict(allow_inf_nan=False)


# Request field types. Text that can reach the LLM prompt is capped so one request cannot fill it.
BudgetIdr = Annotated[float, Field(ge=0, le=50_000_000_000)]
DistanceKm = Annotated[float, Field(gt=0, le=1_000)]
Ident = Annotated[str, Field(max_length=64)]
ShortText = Annotated[str, Field(max_length=200)]
AppMode = Literal["recommend", "inspect_point", "find_location", "service_desert"]
CompetitionPattern = Literal["dispersed", "clustered"]
UserFitLevel = Literal["good_fit", "conditional_fit", "low_fit"]
ConfidenceLevel = Literal["high", "medium", "low"]
PermitRiskLevel = Literal["low", "medium_low", "medium_high", "high"]
ZoningStatus = Literal["allowed", "restricted", "not_available"]
AnchorType = Literal["campus", "station", "hospital", "market", "mall", "office"]
# "dekat kampus": the kind of place a search must be near (one within 1 km of the spot).
NearAnchorType = Literal["campus", "school", "market", "mall", "office", "station", "hospital"]
AgentToolName = Literal[
    "get_city_profile",
    "get_demand",
    "get_competitors",
    "get_anchors",
    "score_locations",
    "get_similar_areas",
    "get_saturated",
    "check_permit",
    "required_customers",
    "compare",
    "inspect_area_by_name",
    "alternatives_at_cell",
    "simulate_what_if",
    "compare_cities",
    "business_plan",
    "budget_scenarios",
    "top_spots",
]
ZoningCheck = Literal["unchecked", "allowed", "restricted"]
CalibrationVerdict = Literal["go", "caution", "reconsider"]


class SourceCitation(BaseModel):
    source: str
    license: str
    as_of: str
    url: str | None = None


class MapAction(BaseModel):
    type: Literal["fly_to", "highlight_cells", "show_peers"]
    target: LngLat | None = None
    zoom: float | None = None
    h3_cells: list[str] | None = None
    business_id: str | None = None


class AgentStepEvent(BaseModel):
    step_id: str
    index: int
    tool: AgentToolName
    status: Literal["running", "done", "error"]
    label: str
    summary: str | None = None
    duration_ms: int | None = None
    map_action: MapAction | None = None
    raw_output: dict | None = None


class PeerSpread(BaseModel):
    """Quartiles of the 12 similar areas behind `expected_count` (their mean)."""

    q25: float
    median: float
    q75: float
    gap_q25: float
    gap_median: float
    peers_with_more: int = Field(ge=0)


class OpportunityComponent(BaseModel):
    id: Literal["headroom", "demand", "payback", "capital_fit", "confidence", "ease", "purchasing_power"]
    value: float = Field(ge=0, le=1)
    weight: float = Field(ge=0, le=1)


class Opportunity(BaseModel):
    """The cross-type opportunity index (0–100) and its published parts (engine.opportunity_for_item)."""

    score: float = Field(ge=0, le=100)
    components: list[OpportunityComponent]
    # How completely the open maps record this business type in the region (0–1).
    type_coverage: float = Field(ge=0, le=1)


class CrowdingDensity(BaseModel):
    """Residents per mapped shop of this type: in this catchment (absent when there is none) and city-wide."""

    residents_per_business: int | None = None
    city_residents_per_business: int


class Scores(BaseModel):
    # The demand score: how many of the city's areas this one beats (engine.demand_score). `feasibility_percentile`
    # carries the same number and stays for older clients.
    feasibility: float = Field(ge=0, le=100)
    feasibility_percentile: float = Field(ge=0, le=100)
    expected_count: float
    existing_count: float
    gap: float
    peer_spread: PeerSpread | None = None
    opportunity: Opportunity | None = None
    density: CrowdingDensity | None = None


RankingBasis = Literal["mean", "median", "conservative"]


class RankingInfo(BaseModel):
    """Which gap orders an agent run's lists, set by the profile's risk tolerance."""

    basis: RankingBasis
    label: str
    note: str


class Confidence(BaseModel):
    level: ConfidenceLevel
    reason: str


class UserFit(BaseModel):
    level: UserFitLevel
    reasons: list[str]
    # What the level was judged on: "budget" when the person gave no profile (time, risk, skills, assets),
    # so a good fit only means the start-up capital fits; "profile" otherwise.
    basis: Literal["budget", "profile"] = "profile"


class PeerCell(BaseModel):
    h3_index: str
    area_name: str
    existing: float
    centroid: LngLat


class TopFactor(BaseModel):
    factor: str
    weight_pct: float
    value_label: str


class ComparableAreas(BaseModel):
    peer_count: int
    peer_avg_existing: float
    peer_cells: list[PeerCell]
    top_factors: list[TopFactor]


class SpecialRequirement(BaseModel):
    text: str
    tag: str | None = None  # short name for the result card, e.g. "SPP-IRT"
    source_url: str | None = None


class Permit(BaseModel):
    kbli_code: str  # KBLI 2025
    kbli_title: str
    kbli_2020_code: str | None = None  # the older code, when it changed
    risk_level: PermitRiskLevel
    license_summary: str
    special_requirements: list[SpecialRequirement]
    zoning_status: ZoningStatus
    gistaru_url: str


class BreakEvenDefaults(BaseModel):
    catchment_population: float
    initial_capital_idr: float
    monthly_rent_idr: float
    # Wages of paid staff besides the owner, at the region's minimum wage; 0 when the owner runs it alone.
    staff_monthly_idr: float = 0
    staff_count: int = 0
    staff_role: str | None = None
    other_monthly_costs_idr: float  # utilities, supplies and the rest; never wages
    avg_ticket_idr: float
    gross_margin_pct: float
    payback_months: float
    open_days_per_month: float
    # Monthly income the owner needs from the business, on top of costs (0 = break-even only).
    owner_income_idr: float | None = None
    assumptions_meta: dict[str, str]


class RecommendationItem(BaseModel):
    id: str
    rank: int
    business_id: str
    business_name: str
    area_name: str
    # Kecamatan (district) of the cell, from the BPS boundary join; area_name is its kelurahan.
    kecamatan: str | None = None
    h3_index: str
    centroid: LngLat
    catchment_radius_m: float
    competition_pattern: CompetitionPattern
    scores: Scores
    confidence: Confidence
    user_fit: UserFit
    comparable_areas: ComparableAreas
    risks: list[str]
    permit: Permit
    break_even_defaults: BreakEvenDefaults
    citations: list[SourceCitation]


class SaturatedItem(BaseModel):
    id: str
    business_id: str
    business_name: str
    area_name: str
    h3_index: str
    centroid: LngLat
    expected_count: float
    existing_count: float
    gap: float
    note: str


Asset = Literal["owns_space", "owns_motorbike", "owns_car"]


class UserProfile(RequestModel):
    skills: list[ShortText] = Field(default=[], max_length=30)
    time: Literal["full_time", "part_time", "passive"] | None = None
    risk: Literal["low", "medium", "high"] | None = None
    # What the person already has. `owns_space` means they open in their own premises: rent is 0 in every figure.
    assets: list[Asset] = []
    # Months to win the start-up capital back (default 18) and the monthly income they need from it.
    payback_months: int | None = Field(default=None, ge=6, le=48)
    income_target_idr: float | None = Field(default=None, ge=0)
    # Monthly rent they said they pay or were quoted; replaces the assumption everywhere (own premises win).
    monthly_rent_idr: float | None = Field(default=None, ge=0, le=1_000_000_000)


class AgentRunRequest(RequestModel):
    mode: AppMode
    city: Ident
    query_text: str | None = Field(default=None, max_length=2000)
    budget_idr: BudgetIdr
    home: LngLat | None = None
    # "Gubeng atau Ngagel": more places to search around, each with the same maximum distance as `home`.
    also_near: list[LngLat] = Field(default=[], max_length=4)
    max_distance_km: DistanceKm | None = None
    # Recommend / find a spot: keep only spots with this kind of place within 1 km. When left out, the
    # backend reads it from query_text ("dekat kampus").
    near_anchor_type: NearAnchorType | None = None
    business_id: Ident | None = None
    # Recommend mode: business types the person asked for ("kuliner") or ruled out ("bukan laundry").
    preferred_business_ids: list[Ident] = Field(default=[], max_length=64)
    excluded_business_ids: list[Ident] = Field(default=[], max_length=64)
    point: LngLat | None = None
    profile: UserProfile = UserProfile()
    locale: Literal["en", "id"] | None = None
    # Data provenance passed to the LLM via context_block. Defaults to fail-closed mock.
    data_mode: Literal["mock", "live"] = "mock"
    demo_preset: bool = False


class IntentRequest(RequestModel):
    text: str = Field(min_length=1, max_length=2000)
    # The city the person is looking at; used when the text names none.
    city: Ident | None = None


class IntentArea(BaseModel):
    name: str
    kind: Literal["kecamatan", "kelurahan", "landmark"]
    kecamatan: str | None = None
    position: LngLat


class IntentProfile(BaseModel):
    skills: list[str] = []
    time: Literal["full_time", "part_time", "passive"] | None = None
    risk: Literal["low", "medium", "high"] | None = None
    assets: list[Asset] = []
    payback_months: int | None = None
    income_target_idr: float | None = None
    monthly_rent_idr: float | None = None


class UnscoredBusiness(BaseModel):
    """A business the text names that has no scores of its own."""

    term: str  # the words the person used
    business_type_id: str  # catalogue id
    covered_by: str | None = None  # the scored type its shops are counted under, if any


class IntentResult(BaseModel):
    """What one free-text sentence says, field by field. Empty fields were not in the text."""

    city_id: str | None
    city_source: Literal["text", "default"]
    # The other supported cities the text offers as an alternative ("di Malang atau Surabaya").
    other_city_ids: list[str] = []
    unsupported_city: str | None = None
    budget_idr: float | None = None
    budget_range: list[float] | None = None
    rent_idr: float | None = None
    area: IntentArea | None = None
    other_areas: list[IntentArea] = []  # "Gubeng atau Ngagel": every area after the first
    max_distance_km: float | None = None
    near_anchor_type: NearAnchorType | None = None
    business_ids: list[str] = []
    excluded_business_ids: list[str] = []
    unscored_business: UnscoredBusiness | None = None
    language: Literal["en", "id"] | None = None  # None when the text is too short to tell
    sectors: list[str] = []
    goals: list[Literal["long_term", "fast_payback", "side_income", "passive", "full_time", "beginner", "low_risk", "high_risk"]] = []
    profile: IntentProfile = IntentProfile()
    mode_hint: Literal["recommend", "find_location"] | None = None


class DossierRequest(RequestModel):
    h3_index: Ident
    business_id: Ident
    budget_idr: BudgetIdr
    profile: UserProfile = UserProfile()
    # Home pin: with `owns_space`, the dossier for the home cell assumes no rent.
    home: LngLat | None = None


class CompareRequest(RequestModel):
    """Backend-only: one business type at two cells, for the `compare` agent tool."""

    business_id: Ident
    h3_a: Ident
    h3_b: Ident
    budget_idr: BudgetIdr = 0
    profile: UserProfile = UserProfile()


class HexCell(BaseModel):
    h3_index: str
    area_name: str
    feasibility: float
    expected_count: float
    existing_count: float
    gap: float
    eligible: bool
    confidence: ConfidenceLevel


class CellLayerResponse(BaseModel):
    city: str
    business_id: str
    feasibility_threshold_pct: float
    cells: list[HexCell]


class BusinessType(BaseModel):
    id: str
    name: str
    short_name: str
    kbli_code: str
    competition_pattern: CompetitionPattern
    catchment_radius_m: float
    capital_min_idr: float
    capital_max_idr: float
    segment_label: str


class AnchorPoint(BaseModel):
    id: str
    name: str
    type: AnchorType
    position: LngLat


class PoiPoint(BaseModel):
    id: str
    label: str
    position: LngLat
    h3_index: str


class AreaName(BaseModel):
    name: str
    position: LngLat


class FeaturedArea(BaseModel):
    """A district where many ideas have open room: drives example prompts and quick picks per city."""

    name: str
    kelurahan: str | None = None
    position: LngLat
    open_spots: int
    business_types: int


class Readiness(BaseModel):
    """Backend-only (not in the frontend contract yet): whether the region's data supports recommendations."""

    status: Literal["ready", "limited_data"]
    reasons: list[str]
    metrics: dict[str, float]
    rules: dict[str, float]


class DataLimitation(BaseModel):
    id: str
    text: str


class CityProfile(BaseModel):
    id: str
    name: str
    center: LngLat
    zoom: float
    cell_count: int
    population: int
    population_year: int | None = None
    h3_resolution: int
    data_layers: list[str]
    area_names: list[AreaName]
    featured_areas: list[FeaturedArea] = []
    # Extra fields; the frontend schema ignores keys it does not know.
    readiness: Readiness | None = None
    data_limitations: list[DataLimitation] = []


# ------------------------------------------------------------------ Ground-truth calibration & field survey
class FieldCompetitor(BaseModel):
    poi_id: str
    name: str
    distance_m: int
    sources: str


class FieldAnchorGroup(BaseModel):
    type: str
    count: int
    names: list[str]


class SurveyChecklistItem(BaseModel):
    id: str
    category: Literal["competitors", "demand", "rent", "permit"]
    title: str
    detail: str
    action_url: str | None = None


class SpotFieldContextRequest(RequestModel):
    h3_index: Ident
    business_id: Ident
    budget_idr: BudgetIdr = 0
    profile: UserProfile = UserProfile()
    home: LngLat | None = None


class SpotFieldContext(BaseModel):
    h3_index: str
    business_id: str
    area_name: str
    catchment_radius_m: float
    nearest_competitors: list[FieldCompetitor]
    nearby_anchors: list[FieldAnchorGroup]
    checklist: list[SurveyChecklistItem]


class FieldFindings(RequestModel):
    extra_unmapped_competitors: int = Field(default=0, ge=0, le=50)
    closed_competitor_ids: list[Ident] = Field(default=[], max_length=100)
    actual_monthly_rent_idr: float | None = Field(default=None, ge=0)
    zoning_check: ZoningCheck = "unchecked"
    checked_items: list[Ident] = Field(default=[], max_length=100)
    notes: str = Field(default="", max_length=600)


class BreakEvenOverrides(RequestModel):
    """Every cost input the person may change, wherever they change it: the sliders, the survey or a document
    revision. One shape, so a change made in one place reaches all of them."""

    initial_capital_idr: float | None = Field(default=None, ge=1_000_000, le=50_000_000_000)
    staff_monthly_idr: float | None = Field(default=None, ge=0)
    other_monthly_costs_idr: float | None = Field(default=None, ge=0)
    monthly_rent_idr: float | None = Field(default=None, ge=0)
    avg_ticket_idr: float | None = Field(default=None, gt=0)
    gross_margin_pct: float | None = Field(default=None, gt=0, le=100)
    payback_months: float | None = Field(default=None, ge=1, le=120)
    owner_income_idr: float | None = Field(default=None, ge=0)


class BusinessPlanRequest(RequestModel):
    h3_index: Ident
    business_id: Ident
    budget_idr: BudgetIdr
    profile: UserProfile = UserProfile()
    home: LngLat | None = None
    overrides: BreakEvenOverrides | None = None


class ReviseDocumentRequest(RequestModel):
    city: Ident
    h3_index: Ident
    business_id: Ident
    budget_idr: BudgetIdr
    profile: UserProfile = UserProfile()
    home: LngLat | None = None
    overrides: dict[Ident, float] = Field(default={}, max_length=32)
    # Which document sections are shown, by id (missing ids keep their default).
    sections: dict[Ident, bool] = Field(default={}, max_length=64)
    strategy: str | None = Field(default=None, max_length=4000)
    strategy_origin: Literal["llm", "template"] | None = None
    instruction: str = Field(min_length=1, max_length=1000)
    locale: Literal["en", "id"] | None = None
    data_mode: Literal["mock", "live"] = "mock"


class CalibrateRequest(RequestModel):
    h3_index: Ident
    business_id: Ident
    budget_idr: BudgetIdr
    profile: UserProfile = UserProfile()
    home: LngLat | None = None
    findings: FieldFindings = FieldFindings()
    break_even_overrides: BreakEvenOverrides | None = None
    language: Literal["en", "id"] = "en"


class SynthesisCitation(BaseModel):
    step_id: str
    label: str


class AgentSynthesisModel(BaseModel):
    text: str
    citations: list[SynthesisCitation] = []
    flagged_numbers: list[str] = []
    origin: Literal["template", "llm"] = "template"
    provider: str | None = None
    model: str | None = None
    latency_ms: int | None = None


class CalibrationResult(BaseModel):
    h3_index: str
    business_id: str
    area_name: str
    raw_existing: int
    closed_mapped_count: int
    extra_unmapped_competitors: int
    adjusted_existing: int
    expected_count: float
    raw_gap: float
    adjusted_gap: float
    ranking_basis: RankingBasis
    raw_ranked_gap: float
    adjusted_ranked_gap: float
    adjusted_gap_median: float | None = None
    adjusted_gap_q25: float | None = None
    effective_rent_idr: float
    raw_customers_per_day: int
    adjusted_customers_per_day: int
    # The opportunity index before and after the findings (rivals move the room part, costs the payback part).
    raw_opportunity_score: float | None = None
    adjusted_opportunity_score: float | None = None
    catchment_population: int
    adjusted_share_pct: float | None = None
    zoning_check: ZoningCheck
    verdict: CalibrationVerdict
    verdict_label: str
    reasons: list[str]
    synthesis: AgentSynthesisModel


# ------------------------------------------------------------------ Grounded multi-turn discussion
class DiscussionTurn(RequestModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=2000)


class DiscussionSelectedSpot(RequestModel):
    business_id: Ident
    h3_index: Ident
    area_name: ShortText | None = None
    break_even_overrides: BreakEvenOverrides | None = None
    field_findings: FieldFindings | None = None


class DiscussionRecommendationRef(RequestModel):
    rank: int = Field(ge=0, le=1000)
    id: ShortText
    business_id: Ident
    business_name: ShortText
    area_name: ShortText
    h3_index: Ident
    # What the person changed for this spot, so "#2" is discussed with their figures even when it is not open.
    break_even_overrides: BreakEvenOverrides | None = None
    field_findings: FieldFindings | None = None


class AgentDiscussRequest(RequestModel):
    city: Ident
    message: str = Field(min_length=1, max_length=1000)
    mode: AppMode = "recommend"
    budget_idr: BudgetIdr
    home: LngLat | None = None
    max_distance_km: DistanceKm | None = None
    business_id: Ident | None = None
    profile: UserProfile = UserProfile()
    # The app sends its last 10 messages and its whole result list (about 10); the caps leave room.
    history: list[DiscussionTurn] = Field(default=[], max_length=20)
    recommendations: list[DiscussionRecommendationRef] = Field(default=[], max_length=50)
    selected: DiscussionSelectedSpot | None = None
    locale: Literal["en", "id"] | None = None
    # Data provenance passed to the LLM via discussion context. Defaults to fail-closed mock.
    data_mode: Literal["mock", "live"] = "mock"
    demo_preset: bool = False


# ------------------------------------------------------------------ Location search & cross-city benchmark
class SearchPlaceResult(BaseModel):
    id: str
    name: str
    kind: str
    subtitle: str
    position: LngLat
    h3_index: str | None = None


class CompareCitiesRequest(RequestModel):
    business_id: Ident | None = None
    budget_idr: BudgetIdr = 50_000_000
    profile: UserProfile = UserProfile()
    cities: list[Ident] | None = Field(default=None, max_length=20)


class CityBenchmarkLead(BaseModel):
    business_id: str
    business_name: str
    area_name: str
    h3_index: str
    feasibility: float
    expected_count: float
    existing_count: int
    gap: float
    ranked_gap: float
    required_customers_per_day: int


class CityBenchmarkRow(BaseModel):
    city_id: str
    city_name: str
    readiness: Literal["ready", "limited_data"]
    population: int
    cell_count: int
    open_cells: int
    desert_cells: int
    top_lead: CityBenchmarkLead | None = None


class CompareCitiesResponse(BaseModel):
    budget_idr: float
    business_id: str | None = None
    ranking_basis: RankingBasis
    cities: list[CityBenchmarkRow]
    note: str
