import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BUSINESS_LABELS,
  MESSAGES,
  SKILL_LABELS,
  localizeBusinessName,
  localizeConfidenceLabel,
  localizeFitLabel,
  mrAQueryForLocale,
  translate,
  type MessageKey,
} from "./i18n.ts";

describe("bilingual i18n catalog", () => {
  it("keeps EN and ID message keys and interpolation tokens in lockstep", () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    const idKeys = Object.keys(MESSAGES.id).sort();
    assert.deepEqual(idKeys, enKeys);

    for (const key of enKeys as MessageKey[]) {
      const enVal = MESSAGES.en[key];
      const idVal = MESSAGES.id[key];
      assert.ok(enVal.trim().length > 0, `empty en value for ${key}`);
      assert.ok(idVal.trim().length > 0, `empty id value for ${key}`);
      const enVars = [...enVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      const idVars = [...idVal.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      assert.deepEqual(idVars, enVars, `placeholder mismatch on ${key}`);
    }
  });

  it("covers all 16 validated business categories and 7 profile skills", () => {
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
      assert.notEqual(localizeBusinessName(id, id, "id"), "");
    }
    assert.equal(Object.keys(SKILL_LABELS).length, 7);
    assert.ok(SKILL_LABELS.beauty);
    assert.ok(SKILL_LABELS.teaching);
  });

  it("interpolates variables and localizes labels cleanly", () => {
    assert.equal(
      translate("en", "landing.inputPlaceholder", { city: "Surabaya", area: "Wonokromo" }),
      "e.g. I have Rp50M for a business in Surabaya, near Wonokromo",
    );
    assert.equal(
      translate("id", "landing.inputPlaceholder", { city: "Malang", area: "Lowokwaru" }),
      "mis. Saya punya modal Rp50 juta untuk usaha di Malang, dekat Lowokwaru",
    );
    assert.equal(localizeFitLabel("good_fit", "profile", "id"), "Cocok untukmu");
    assert.equal(localizeConfidenceLabel("high", "id"), "Data cukup");
    assert.match(mrAQueryForLocale("Malang", "id"), /pesangon Rp50 juta.*Malang/i);
  });
});
