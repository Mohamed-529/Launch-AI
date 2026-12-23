import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BUSINESS_LABELS,
  MESSAGES,
  SKILL_LABELS,
  arjunQueryForCity,
  localizeBusinessName,
  localizeConfidenceLabel,
  localizeFitLabel,
  translate,
  type MessageKey,
} from "./i18n.ts";

describe("LaunchGrid English i18n catalog", () => {
  it("keeps all message keys non-empty", () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    assert.ok(enKeys.length > 50);
    for (const key of enKeys as MessageKey[]) {
      assert.ok(MESSAGES.en[key].trim().length > 0, `empty en value for ${key}`);
    }
  });

  it("covers all 16 validated Indian MSME business categories and 7 profile skills", () => {
    const expectedIds = [
      "laundry",
      "pharmacy",
      "coffee_shop",
      "eatery",
      "bakery",
      "grocery",
      "barbershop",
      "print_copy",
      "moto_repair",
      "beauty_salon",
      "phone_counter",
      "building_supply",
      "digital_printing",
      "vehicle_wash",
      "tutoring",
      "pet_shop",
    ];
    for (const id of expectedIds) {
      assert.ok(BUSINESS_LABELS[id], `missing business label for ${id}`);
      assert.notEqual(localizeBusinessName(id, id, "en"), "");
    }
    assert.equal(Object.keys(SKILL_LABELS).length, 7);
    assert.ok(SKILL_LABELS.beauty);
    assert.ok(SKILL_LABELS.teaching);
  });

  it("interpolates variables and formats Arjun INR query cleanly", () => {
    assert.equal(
      translate("en", "landing.inputPlaceholder", { city: "Chennai", area: "Velachery" }),
      "e.g. I have ₹10L for a business in Chennai, near Velachery",
    );
    assert.equal(localizeFitLabel("good_fit", "profile", "en"), "Good fit");
    assert.equal(localizeConfidenceLabel("high", "en"), "Fair data");
    assert.match(arjunQueryForCity("Bengaluru"), /₹10L.*Bengaluru/i);
  });
});
