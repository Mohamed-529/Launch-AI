import { IS_FIXTURE, api } from "@/lib/api/client";
import {
  EMPTY_FIELD_FINDINGS,
  computeCalibration,
  hasFieldChanges,
  saveBlueprintSnapshot,
  spotStorageKey,
} from "@/lib/calibration";
import { defaultSections, overridesFromPlan, planOverridesFrom } from "@/lib/businessDoc";
import { cityMeta, currentCity } from "@/lib/city";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type {
  BlueprintSnapshot,
  BusinessPlan,
  PlanOverrides,
  RankingBasis,
  RecommendationItem,
  SpotFieldContext,
} from "@/types/citylyst";

/**
 * Packages everything known about a spot (scores, customized break-even sliders,
 * field-survey checklist & calibration, and verified advisor takeaways) into a
 * self-contained snapshot and returns the `/blueprint?id=...` URL.
 */
export async function prepareBlueprintUrl(
  item: RecommendationItem,
  opts?: { city?: string; rankingBasis?: RankingBasis; planOverrides?: PlanOverrides },
): Promise<string> {
  const store = useWorkspaceStore.getState();
  const city = opts?.city ?? currentCity();
  const spotKey = spotStorageKey(city, item.id);
  const overrides = store.breakEvenOverrides[spotKey];
  const capitalAllocation = store.capitalAllocations[spotKey];
  const findings = store.fieldFindings[spotKey];
  const basis = opts?.rankingBasis ?? store.result?.ranking?.basis;

  let fieldContext: SpotFieldContext | null = store.fieldContexts[spotKey] ?? null;
  if (!fieldContext && city === currentCity()) {
    try {
      fieldContext = await api.fieldContext({
        h3_index: item.h3_index,
        business_id: item.business_id,
        budget_idr: store.budgetIdr,
        profile: store.profile,
        home: store.home ?? undefined,
      });
      if (fieldContext) store.setFieldContext(spotKey, fieldContext);
    } catch {
      fieldContext = null;
    }
  }

  const calibration =
    store.calibrationResults[spotKey] ??
    (hasFieldChanges(findings)
      ? computeCalibration(item, findings ?? EMPTY_FIELD_FINDINGS, overrides, basis, store.locale)
      : null);

  // Pair user questions with verified assistant replies from the active discussion thread.
  const takeaways: BlueprintSnapshot["discussionTakeaways"] = [];
  const msgs = store.discussionMessages;
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    // Only answers the AI wrote and the number check passed. A no-AI reply may not answer the question at all.
    if (m.role === "assistant" && m.origin === "llm" && !m.flagged_numbers?.length && (!m.spotKey || m.spotKey === spotKey)) {
      const prev =
        i > 0 && msgs[i - 1].role === "user"
          ? msgs[i - 1].text
          : store.locale === "id"
            ? "Catatan penasihat"
            : "Advisor note";
      takeaways.push({ question: prev, answer: m.text, origin: m.origin });
    }
  }

  // The plan figures come from the same endpoint arithmetic as the chat's business_plan tool, starting
  // from the person's sliders and any field-verified rent, so the document and the discussion agree.
  const planOverrides = { ...planOverridesFrom(overrides, findings?.actual_monthly_rent_idr), ...opts?.planOverrides };
  let plan: BusinessPlan | null = null;
  try {
    plan = await api.businessPlan(city, {
      h3_index: item.h3_index,
      business_id: item.business_id,
      budget_idr: store.budgetIdr,
      profile: store.profile,
      home: store.home ?? undefined,
      overrides: planOverrides,
    });
  } catch {
    plan = null;
  }

  const id = `${city}-${item.business_id}-${Date.now().toString(36)}`;
  const snapshot: BlueprintSnapshot = {
    id,
    createdAt: new Date().toISOString(),
    city,
    cityLabel: cityMeta(city).label,
    isFixture: IS_FIXTURE,
    item,
    rankingBasis: basis,
    breakEvenOverrides: overrides,
    capitalAllocation,
    fieldContext,
    fieldFindings: findings ?? null,
    calibration,
    discussionTakeaways: takeaways.slice(-4),
    budgetIdr: store.budgetIdr,
    profile: store.profile,
    home: store.home ?? null,
    plan,
    planOverrides,
    sections: defaultSections(),
    strategy: null,
    revisions: [],
  };

  saveBlueprintSnapshot(snapshot);
  return `/blueprint?id=${encodeURIComponent(id)}`;
}

/**
 * Document for a spot the chat planned (`business_plan` step): reuses the loaded recommendation when it is
 * on screen, otherwise fetches the spot's dossier, and starts the document from the chat plan's own inputs.
 */
export async function prepareBlueprintForPlan(plan: BusinessPlan): Promise<string | null> {
  const store = useWorkspaceStore.getState();
  const match = (it: RecommendationItem | null | undefined) =>
    it && it.business_id === plan.business_id && it.h3_index === plan.h3_index ? it : null;
  let item =
    match(store.selected) ?? store.result?.recommendations.find((it) => match(it)) ?? null;
  if (!item) {
    try {
      item = await api.dossier({
        h3_index: plan.h3_index,
        business_id: plan.business_id,
        budget_idr: store.budgetIdr,
        profile: store.profile,
        home: store.home ?? undefined,
      });
    } catch {
      item = null;
    }
  }
  if (!item) return null;
  return prepareBlueprintUrl(item, { planOverrides: overridesFromPlan(plan) });
}
