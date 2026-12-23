import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  localizeAnchorType,
  localizeAvoidNote,
  localizeCategoryName,
  localizeChecklistItem,
  localizeCompareCitiesNote,
  localizeConfidenceReason,
  localizeFactor,
  localizeFitReason,
  localizeLicenseSummary,
  localizeReadinessReason,
  localizeRiskText,
  localizeSourceProvides,
  localizeSpecialRequirement,
} from "./i18nData.ts";

describe("dynamic API data localization", () => {
  it("passes English strings through unchanged when locale is en", () => {
    const raw = "Start-up capital fits your budget.";
    assert.equal(localizeFitReason(raw, "en"), raw);
    assert.equal(localizeCategoryName("Pharmacy (apotek)", "en"), "Pharmacy (apotek)");
    assert.equal(localizeAnchorType("campus", "en"), "campus");
  });

  it("localizes categories, fit reasons, confidence reasons, and risks to Indonesian", () => {
    assert.equal(localizeCategoryName("Pharmacy (apotek)", "id"), "Apotek");
    assert.equal(localizeAnchorType("hospital", "id"), "rumah sakit");
    assert.match(localizeFitReason("Start-up capital fits your budget.", "id"), /Modal awal sesuai/i);
    assert.match(localizeFitReason("Matches your beauty / hair background.", "id"), /kecantikan/i);
    assert.match(
      localizeConfidenceReason("Business mapping here is moderate; some small shops may be missing.", "id"),
      /Pemetaan usaha/i,
    );
    for (const [reason, expected] of [
      ["248 barbershop businesses are mapped in the whole region, and how many are missing cannot be measured. Count rivals on foot.", /248 usaha .*tidak bisa diukur/],
      ["Only 79 print & copy businesses are mapped in the whole region, too few to trust a gap.", /^Baru 79 usaha/],
      ["Only about 31% of coffee shop businesses here are estimated to be mapped. Count rivals on foot.", /baru sekitar 31%/],
      ["About 53% of bakery businesses here are estimated to be mapped, and this area is well mapped.", /sekitar 53%.*sudah tercatat/],
    ] as const) {
      assert.match(localizeConfidenceReason(reason, "id"), expected);
    }
    assert.match(
      localizeReadinessReason("The model does not clearly beat population density alone (lift 1.02).", "id"),
      /lift 1\.02/,
    );
    assert.match(
      localizeRiskText("Shares its catchment with 2 existing laundry businesses within 500 m.", "id"),
      /2 usaha laundry.*500 m/i,
    );
    assert.match(
      localizeRiskText(
        "Service desert lead: 4,200 residents within 500 m with 0 mapped pharmacy providers. Nearest mapped one is ~1.4 km away. Walk the area to verify informal shops.",
        "id",
      ),
      /Zona kosong layanan: 4\.200 warga.*0 apotek.*belum diverifikasi.*1,4 km/i,
    );
  });

  it("localizes demand factors, permits, avoid notes, checklists, and methodology copy", () => {
    const f = localizeFactor("Residents within 500 m", "5,200 residents", "id");
    assert.equal(f.factor, "Warga dalam radius 500 m");
    assert.equal(f.valueLabel, "5.200 warga");

    assert.match(localizeLicenseSummary("Low risk — NIB only.", "low", "id"), /Risiko rendah/i);
    assert.match(
      localizeSpecialRequirement("Used oil is hazardous waste; it must go to a licensed collector.", "id"),
      /Oli bekas/i,
    );
    assert.match(
      localizeAvoidNote("7 already operate where similar areas support about 2.1.", "id"),
      /Sudah ada 7 usaha.*~2,1\./i,
    );

    const task = localizeChecklistItem(
      {
        id: "verify-actual-rent",
        category: "rent",
        title: "Ask 2–3 nearby kiosks/ruko for actual monthly rent (model assumes IDR 2.5M)",
        detail: "Confirm deposit terms (annual vs. monthly), electricity/water access, and renovation costs.",
      },
      "id",
    );
    assert.match(task.title, /harga sewa asli/i);
    assert.match(task.detail, /tahunan vs bulanan/i);

    assert.match(
      localizeCompareCitiesNote(
        "Each city's Expected count is learned within that city alone, so gaps compare relative headroom inside each market.",
        "id",
      ),
      /Area mirip dicari/i,
    );
    assert.match(
      localizeReadinessReason("The model does not beat population density alone (lift 0.96).", "id"),
      /kepadatan penduduk saja \(lift 0\.96\)/i,
    );
    assert.match(
      localizeSourceProvides("Existing businesses and points of interest", "id"),
      /Usaha eksisting/i,
    );
  });
});
