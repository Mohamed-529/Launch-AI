import { z } from "zod";
import type {
  AgentDiscussStreamEvent,
  AgentRunResult,
  AgentStepEvent,
  AgentStreamEvent,
  AnchorPoint,
  BusinessPlan,
  BusinessType,
  CalibrationResult,
  CellLayerResponse,
  CityProfile,
  CitySummary,
  CompareCitiesResponse,
  MethodologyReport,
  PoiPoint,
  RecommendationItem,
  ReviseDocumentResult,
  SaturatedItem,
  SearchPlaceResult,
  SpatialCvReport,
  SpotFieldContext,
} from "@/types/citylyst";

/**
 * Zod mirrors of `src/types/citylyst.ts`. Every payload that crosses the
 * network boundary is parsed here before the UI is allowed to render it —
 * numbers on screen come from validated JSON, never from model prose.
 */

const lngLat = z.tuple([z.number(), z.number()]);

export const sourceCitationSchema = z.object({
  source: z.string(),
  license: z.string(),
  as_of: z.string(),
  url: z.string().optional(),
});

export const agentToolSchema = z.enum([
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
]);

export const mapActionSchema = z.object({
  type: z.enum(["fly_to", "highlight_cells", "show_peers"]),
  target: lngLat.optional(),
  zoom: z.number().optional(),
  h3_cells: z.array(z.string()).optional(),
  business_id: z.string().optional(),
});

export const agentStepEventSchema = z.object({
  step_id: z.string(),
  index: z.number().int(),
  tool: agentToolSchema,
  status: z.enum(["running", "done", "error"]),
  label: z.string(),
  summary: z.string().optional(),
  duration_ms: z.number().optional(),
  map_action: mapActionSchema.optional(),
  raw_output: z.record(z.string(), z.unknown()).optional(),
}) satisfies z.ZodType<AgentStepEvent>;

const confidenceLevel = z.enum(["high", "medium", "low"]);

export const opportunitySchema = z.object({
  score: z.number().min(0).max(100),
  components: z.array(
    z.object({
      id: z.enum([
        "headroom",
        "demand",
        "payback",
        "capital_fit",
        "confidence",
        "ease",
        "purchasing_power",
      ]),
      value: z.number().min(0).max(1),
      weight: z.number().min(0).max(1),
    }),
  ),
  type_coverage: z.number().min(0).max(1),
});

export const recommendationItemSchema = z.object({
  id: z.string(),
  rank: z.number().int(),
  business_id: z.string(),
  business_name: z.string(),
  area_name: z.string(),
  kecamatan: z.string().nullish(),
  h3_index: z.string(),
  centroid: lngLat,
  catchment_radius_m: z.number(),
  competition_pattern: z.enum(["dispersed", "clustered"]),
  scores: z.object({
    feasibility: z.number().min(0).max(100),
    feasibility_percentile: z.number().min(0).max(100),
    expected_count: z.number(),
    existing_count: z.number(),
    gap: z.number(),
    peer_spread: z
      .object({
        q25: z.number(),
        median: z.number(),
        q75: z.number(),
        gap_q25: z.number(),
        gap_median: z.number(),
        peers_with_more: z.number().int().min(0),
      })
      .optional(),
    opportunity: opportunitySchema.nullish(),
    density: z
      .object({ residents_per_business: z.number().nullish(), city_residents_per_business: z.number() })
      .nullish(),
  }),
  confidence: z.object({
    level: confidenceLevel,
    reason: z.string(),
  }),
  user_fit: z.object({
    level: z.enum(["good_fit", "conditional_fit", "low_fit"]),
    reasons: z.array(z.string()),
    basis: z.enum(["budget", "profile"]).optional(),
  }),
  comparable_areas: z.object({
    peer_count: z.number().int(),
    peer_avg_existing: z.number(),
    peer_cells: z.array(
      z.object({
        h3_index: z.string(),
        area_name: z.string(),
        existing: z.number(),
        centroid: lngLat,
      }),
    ),
    top_factors: z.array(
      z.object({
        factor: z.string(),
        weight_pct: z.number(),
        value_label: z.string(),
      }),
    ),
  }),
  risks: z.array(z.string()),
  permit: z.object({
    kbli_code: z.string(),
    kbli_title: z.string(),
    kbli_2020_code: z.string().nullish(),
    risk_level: z.enum(["low", "medium_low", "medium_high", "high"]),
    license_summary: z.string(),
    special_requirements: z.array(
      z.object({ text: z.string(), tag: z.string().nullish(), source_url: z.string().optional() }),
    ),
    zoning_status: z.enum(["allowed", "restricted", "not_available"]),
    gistaru_url: z.string(),
  }),
  break_even_defaults: z.object({
    catchment_population: z.number(),
    initial_capital_idr: z.number(),
    monthly_rent_idr: z.number(),
    staff_monthly_idr: z.number().optional(),
    staff_count: z.number().optional(),
    staff_role: z.string().nullish(),
    other_monthly_costs_idr: z.number(),
    avg_ticket_idr: z.number(),
    gross_margin_pct: z.number(),
    payback_months: z.number(),
    open_days_per_month: z.number(),
    owner_income_idr: z.number().min(0).optional(),
    assumptions_meta: z.record(z.string(), z.string()),
  }),
  citations: z.array(sourceCitationSchema),
}) satisfies z.ZodType<RecommendationItem>;

export const saturatedItemSchema = z.object({
  id: z.string(),
  business_id: z.string(),
  business_name: z.string(),
  area_name: z.string(),
  h3_index: z.string(),
  centroid: lngLat,
  expected_count: z.number(),
  existing_count: z.number(),
  gap: z.number(),
  note: z.string(),
}) satisfies z.ZodType<SaturatedItem>;

const userProfileSchema = z.object({
  skills: z.array(z.string()),
  time: z.enum(["full_time", "part_time", "passive"]).nullable(),
  risk: z.enum(["low", "medium", "high"]).nullable(),
  assets: z.array(z.enum(["owns_space", "owns_motorbike", "owns_car"])).optional(),
  payback_months: z.number().int().min(6).max(48).nullable().optional(),
  income_target_idr: z.number().min(0).nullable().optional(),
  monthly_rent_idr: z.number().min(0).nullable().optional(),
});

const appModeSchema = z.enum(["recommend", "inspect_point", "find_location", "service_desert"]);

export const agentRunRequestSchema = z.object({
  mode: appModeSchema,
  city: z.string(),
  query_text: z.string().optional(),
  budget_idr: z.number(),
  home: lngLat.optional(),
  also_near: z.array(lngLat).optional(),
  max_distance_km: z.number().optional(),
  near_anchor_type: z.enum(["campus", "school", "market", "mall", "office", "station", "hospital"]).nullish(),
  business_id: z.string().optional(),
  preferred_business_ids: z.array(z.string()).optional(),
  excluded_business_ids: z.array(z.string()).optional(),
  point: lngLat.optional(),
  profile: userProfileSchema,
  locale: z.enum(["en", "id"]).optional(),
  data_mode: z.enum(["mock", "live"]).optional(),
  demo_preset: z.boolean().optional(),
});

const intentAreaSchema = z.object({
  name: z.string(),
  kind: z.enum(["kecamatan", "kelurahan", "landmark"]),
  kecamatan: z.string().nullish(),
  position: lngLat,
});

export const intentResultSchema = z.object({
  city_id: z.string().nullable(),
  city_source: z.enum(["text", "default"]),
  other_city_ids: z.array(z.string()).optional(),
  unsupported_city: z.string().nullish(),
  unscored_business: z
    .object({ term: z.string(), business_type_id: z.string(), covered_by: z.string().nullish() })
    .nullish(),
  language: z.enum(["en", "id"]).nullish(),
  budget_idr: z.number().nullish(),
  budget_range: z.array(z.number()).nullish(),
  rent_idr: z.number().nullish(),
  area: intentAreaSchema.nullish(),
  other_areas: z.array(intentAreaSchema).optional(),
  max_distance_km: z.number().nullish(),
  near_anchor_type: z.enum(["campus", "school", "market", "mall", "office", "station", "hospital"]).nullish(),
  business_ids: z.array(z.string()),
  excluded_business_ids: z.array(z.string()),
  sectors: z.array(z.string()),
  goals: z.array(
    z.enum(["long_term", "fast_payback", "side_income", "passive", "full_time", "beginner", "low_risk", "high_risk"]),
  ),
  profile: z.object({
    skills: z.array(z.string()).optional(),
    time: z.enum(["full_time", "part_time", "passive"]).nullish(),
    risk: z.enum(["low", "medium", "high"]).nullish(),
    assets: z.array(z.enum(["owns_space", "owns_motorbike", "owns_car"])).optional(),
    payback_months: z.number().nullish(),
    income_target_idr: z.number().nullish(),
    monthly_rent_idr: z.number().nullish(),
  }),
  mode_hint: z.enum(["recommend", "find_location"]).nullish(),
});

const businessCapitalSchema = z.object({
  business_id: z.string(),
  business_name: z.string(),
  capital_min_idr: z.number(),
});

export const agentRunResultSchema = z.object({
  run_id: z.string(),
  mode: appModeSchema,
  city: z.string(),
  request: agentRunRequestSchema,
  heatmap_business_id: z.string().nullable(),
  recommendations: z.array(recommendationItemSchema),
  avoid: z.array(saturatedItemSchema),
  ranking: z
    .object({
      basis: z.enum(["mean", "median", "conservative"]),
      label: z.string(),
      note: z.string(),
    })
    .optional(),
  synthesis: z
    .object({
      text: z.string(),
      citations: z.array(z.object({ step_id: z.string(), label: z.string() })),
      flagged_numbers: z.array(z.string()),
      origin: z.enum(["template", "llm"]),
      provider: z.string().nullable().optional(),
      model: z.string().nullable().optional(),
      latency_ms: z.number().nullable().optional(),
    })
    .nullable(),
  inspected_point: z
    .object({
      h3_index: z.string(),
      centroid: lngLat,
      area_name: z.string(),
      in_coverage: z.boolean(),
    })
    .optional(),
  empty: z
    .object({
      reason: z.string(),
      suggestions: z.array(z.string()),
      code: z.enum(["mock_gate"]).optional(),
      retry_budget_idr: z.number().optional(),
      closest_options: z.array(businessCapitalSchema).optional(),
    })
    .optional(),
  notes: z.array(businessCapitalSchema.extend({ code: z.enum(["over_budget"]) })).optional(),
}) satisfies z.ZodType<AgentRunResult>;

export const agentStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), data: agentStepEventSchema }),
  z.object({ type: z.literal("result"), data: agentRunResultSchema }),
  z.object({ type: z.literal("error"), data: z.object({ message: z.string() }) }),
]) satisfies z.ZodType<AgentStreamEvent>;

export const cellLayerResponseSchema = z.object({
  city: z.string(),
  business_id: z.string(),
  feasibility_threshold_pct: z.number(),
  cells: z.array(
    z.object({
      h3_index: z.string(),
      area_name: z.string(),
      feasibility: z.number(),
      expected_count: z.number(),
      existing_count: z.number(),
      gap: z.number(),
      eligible: z.boolean(),
      confidence: confidenceLevel,
    }),
  ),
}) satisfies z.ZodType<CellLayerResponse>;

export const businessTypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  short_name: z.string(),
  kbli_code: z.string(),
  competition_pattern: z.enum(["dispersed", "clustered"]),
  catchment_radius_m: z.number(),
  capital_min_idr: z.number(),
  capital_max_idr: z.number(),
  segment_label: z.string(),
}) satisfies z.ZodType<BusinessType>;

export const anchorPointSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["campus", "station", "hospital", "market", "mall", "office"]),
  position: lngLat,
}) satisfies z.ZodType<AnchorPoint>;

export const poiPointSchema = z.object({
  id: z.string(),
  label: z.string(),
  position: lngLat,
  h3_index: z.string(),
}) satisfies z.ZodType<PoiPoint>;

export const cityProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  center: lngLat,
  zoom: z.number(),
  cell_count: z.number(),
  population: z.number(),
  h3_resolution: z.number(),
  data_layers: z.array(z.string()),
  area_names: z.array(z.object({ name: z.string(), position: lngLat })),
  featured_areas: z
    .array(
      z.object({
        name: z.string(),
        kelurahan: z.string().nullish(),
        position: lngLat,
        open_spots: z.number().int(),
        business_types: z.number().int(),
      }),
    )
    .optional(),
  readiness: z
    .object({ status: z.enum(["ready", "limited_data"]), reasons: z.array(z.string()) })
    .optional(),
}) satisfies z.ZodType<CityProfile>;

export const citySummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  readiness: z.enum(["ready", "limited_data"]),
}) satisfies z.ZodType<CitySummary>;

const reportStatus = z.enum(["fixture", "measured"]);

const recallSeries = z.array(
  z.object({
    key: z.enum(["model", "population", "activity", "random"]),
    label: z.string(),
    recall_pct: z.array(z.number()),
  }),
);

const recallHeadline = z.object({
  k: z.number(),
  model_recall_pct: z.number(),
  population_recall_pct: z.number(),
  activity_recall_pct: z.number().optional(),
  random_recall_pct: z.number(),
  lift_vs_population: z.number(),
});

const moran = z.number().nullable();

export const spatialCvReportSchema = z.object({
  status: reportStatus,
  method: z.string(),
  folds: z.number(),
  block_resolution: z.number(),
  blocks: z.number(),
  k_values: z.array(z.number()),
  series: recallSeries,
  headline: recallHeadline,
  by_business: z.array(
    z.object({
      business_id: z.string(),
      name: z.string(),
      pois: z.number(),
      ring: z.number(),
      model_recall_at_25: z.number(),
      glm_recall_at_25: z.number(),
      knn_recall_at_25: z.number(),
      population_recall_at_25: z.number(),
      activity_recall_at_25: z.number().optional(),
      count_morans_i: moran,
      count_morans_p: moran,
      residual_morans_i: moran,
      residual_morans_p: moran,
    }),
  ),
  note: z.string(),
}) satisfies z.ZodType<SpatialCvReport>;

export const methodologyReportSchema = z.object({
  holdout: z.object({
    status: reportStatus,
    business_scope: z.string(),
    holdout_share_pct: z.number(),
    k_values: z.array(z.number()),
    series: recallSeries,
    headline: recallHeadline,
    note: z.string(),
  }),
  spatial_cv: spatialCvReportSchema.optional(),
  coverage: z.object({
    status: reportStatus,
    rows: z.array(
      z.object({
        category: z.string(),
        overture: z.number(),
        foursquare: z.number(),
        osm: z.number(),
        merged: z.number(),
      }),
    ),
  }),
  sources: z.array(
    z.object({
      name: z.string(),
      provides: z.string(),
      license: z.string(),
      as_of: z.string(),
      url: z.string(),
    }),
  ),
}) satisfies z.ZodType<MethodologyReport>;

export const spotFieldContextSchema = z.object({
  h3_index: z.string(),
  business_id: z.string(),
  area_name: z.string(),
  catchment_radius_m: z.number(),
  nearest_competitors: z.array(
    z.object({
      poi_id: z.string(),
      name: z.string(),
      distance_m: z.number(),
      sources: z.string(),
    }),
  ),
  nearby_anchors: z.array(
    z.object({
      type: z.string(),
      count: z.number(),
      names: z.array(z.string()),
    }),
  ),
  checklist: z.array(
    z.object({
      id: z.string(),
      category: z.enum(["competitors", "demand", "rent", "permit"]),
      title: z.string(),
      detail: z.string(),
      action_url: z.string().optional(),
    }),
  ),
}) satisfies z.ZodType<SpotFieldContext>;

export const calibrationResultSchema = z.object({
  h3_index: z.string(),
  business_id: z.string(),
  area_name: z.string(),
  raw_existing: z.number(),
  closed_mapped_count: z.number(),
  extra_unmapped_competitors: z.number(),
  adjusted_existing: z.number(),
  expected_count: z.number(),
  raw_gap: z.number(),
  adjusted_gap: z.number(),
  ranking_basis: z.enum(["mean", "median", "conservative"]),
  raw_ranked_gap: z.number(),
  adjusted_ranked_gap: z.number(),
  adjusted_gap_median: z.number().nullable().optional(),
  adjusted_gap_q25: z.number().nullable().optional(),
  effective_rent_idr: z.number(),
  raw_customers_per_day: z.number(),
  adjusted_customers_per_day: z.number(),
  raw_opportunity_score: z.number().nullish(),
  adjusted_opportunity_score: z.number().nullish(),
  catchment_population: z.number(),
  adjusted_share_pct: z.number().nullable().optional(),
  zoning_check: z.enum(["unchecked", "allowed", "restricted"]),
  verdict: z.enum(["go", "caution", "reconsider"]),
  verdict_label: z.string(),
  reasons: z.array(z.string()),
  synthesis: z.object({
    text: z.string(),
    citations: z.array(z.object({ step_id: z.string(), label: z.string() })),
    flagged_numbers: z.array(z.string()),
    origin: z.enum(["template", "llm"]),
    provider: z.string().nullable().optional(),
    model: z.string().nullable().optional(),
    latency_ms: z.number().nullable().optional(),
  }),
}) satisfies z.ZodType<CalibrationResult>;

export const agentDiscussStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), data: agentStepEventSchema }),
  z.object({
    type: z.literal("message"),
    data: z.object({
      turn_id: z.string(),
      text: z.string(),
      citations: z.array(z.object({ step_id: z.string(), label: z.string() })),
      flagged_numbers: z.array(z.string()),
      origin: z.enum(["template", "llm"]),
      provider: z.string().nullable().optional(),
      model: z.string().nullable().optional(),
      latency_ms: z.number().nullable().optional(),
      suggested_prompts: z.array(z.string()),
    }),
  }),
  z.object({ type: z.literal("error"), data: z.object({ message: z.string() }) }),
]) satisfies z.ZodType<AgentDiscussStreamEvent>;

export const healthResponseSchema = z.object({
  status: z.string(),
  agent: z.object({
    narration: z.enum(["llm", "template"]),
    providers: z.string().nullable(),
    /** The chat's own chain when it has one; absent or null when it uses `providers`. */
    chat: z.string().nullish(),
  }),
});

export const searchPlaceResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  subtitle: z.string(),
  position: lngLat,
  h3_index: z.string().nullable().optional(),
}) satisfies z.ZodType<SearchPlaceResult>;

export const compareCitiesResponseSchema = z.object({
  budget_idr: z.number(),
  business_id: z.string().nullable().optional(),
  ranking_basis: z.enum(["mean", "median", "conservative"]),
  cities: z.array(
    z.object({
      city_id: z.string(),
      city_name: z.string(),
      readiness: z.enum(["ready", "limited_data"]),
      population: z.number(),
      cell_count: z.number(),
      open_cells: z.number(),
      desert_cells: z.number(),
      top_lead: z
        .object({
          business_id: z.string(),
          business_name: z.string(),
          area_name: z.string(),
          h3_index: z.string(),
          feasibility: z.number(),
          expected_count: z.number(),
          existing_count: z.number(),
          gap: z.number(),
          ranked_gap: z.number(),
          required_customers_per_day: z.number(),
        })
        .nullable()
        .optional(),
    }),
  ),
  note: z.string(),
}) satisfies z.ZodType<CompareCitiesResponse>;

/* ------------------------------------------------------------------ Business plan & document revision */
const nullableNumber = z.number().nullable();

export const businessPlanScenarioSchema = z.object({
  id: z.enum(["conservative", "base", "optimistic"]),
  customers_per_day: z.number(),
  monthly_revenue_idr: z.number(),
  monthly_gross_profit_idr: z.number(),
  monthly_operating_profit_idr: z.number(),
  payback_months: nullableNumber,
  share_of_residents_pct: nullableNumber,
});

export const businessPlanSchema = z.object({
  business_id: z.string(),
  business_name: z.string(),
  area_name: z.string(),
  kecamatan: z.string().nullish(),
  city: z.string(),
  h3_index: z.string(),
  opportunity_score: z.number(),
  capital: z.object({
    total_idr: z.number(),
    budget_idr: z.number(),
    budget_left_idr: z.number(),
    type_range_idr: z.array(z.number()),
    lines: z.array(
      z.object({
        id: z.enum(["lease_deposit", "equipment_fitout", "initial_stock", "working_capital"]),
        idr: z.number(),
      }),
    ),
  }),
  monthly_costs: z.object({
    rent_idr: z.number(),
    staff_idr: z.number().optional(),
    staff_count: z.number().optional(),
    staff_role: z.string().nullish(),
    other_idr: z.number(),
    owner_income_idr: z.number(),
    total_idr: z.number(),
  }),
  unit_economics: z.object({
    avg_ticket_idr: z.number(),
    gross_margin_pct: z.number(),
    profit_per_customer_idr: z.number(),
    open_days_per_month: z.number(),
  }),
  break_even: z.object({
    operating_customers_per_day: nullableNumber,
    operating_revenue_idr: nullableNumber,
    payback_customers_per_day: z.number(),
    payback_months_target: z.number(),
  }),
  scenarios: z.array(businessPlanScenarioSchema),
  market: z.object({
    catchment_residents: z.number(),
    catchment_radius_m: z.number(),
    existing_count: z.number(),
    expected_count: z.number(),
    gap: z.number(),
    feasibility: z.number(),
    confidence: z.string(),
    peer_count: z.number(),
    nearest_competitors: z.array(z.object({ name: z.string(), distance_m: z.number() })),
  }),
  permit: z.object({ kbli_code: z.string(), risk_level: z.string() }),
  risks: z.array(z.string()),
  assumptions_meta: z.record(z.string(), z.string()),
}) satisfies z.ZodType<BusinessPlan>;

export const reviseDocumentResultSchema = z.object({
  reply: z.string(),
  understood: z.boolean(),
  overrides: z.record(z.string(), z.number()),
  sections: z.record(z.string(), z.boolean()),
  strategy: z
    .object({
      text: z.string(),
      origin: z.enum(["llm", "template"]),
      provider: z.string().nullish(),
      model: z.string().nullish(),
    })
    .nullable(),
  plan: businessPlanSchema,
  changes: z.array(z.string()),
}) satisfies z.ZodType<ReviseDocumentResult>;
