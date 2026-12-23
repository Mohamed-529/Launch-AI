// Usage (backend running on :8000): node backend/scripts/validate_contract.mjs frontend [http://localhost:8000]
// Transpiles frontend/src/lib/api/schemas.ts and checks every endpoint and agent mode against it.
// The transpiled schemas are written to the OS temp folder, never into the repo.
// Validates live API responses against the frontend's own Zod schemas (frontend/src/lib/api/schemas.ts).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import os from "node:os";

const FRONTEND = path.resolve(process.argv[2] ?? "frontend");
const API = process.argv[3] ?? "http://localhost:8000";
const require = createRequire(path.join(FRONTEND, "package.json"));
const ts = require("typescript");
const zodUrl = pathToFileURL(path.join(FRONTEND, "node_modules/zod/index.js")).href;
const src = fs.readFileSync(path.join(FRONTEND, "src/lib/api/schemas.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } })
  .outputText.replace(/from ["']zod["']/g, `from "${zodUrl}"`);
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "citylyst-contract-")), "schemas.mjs");
fs.writeFileSync(out, js);
const S = await import(pathToFileURL(out).href);

let failures = 0;
function check(name, schema, data) {
  const r = schema.safeParse(data);
  if (r.success) console.log(`ok    ${name}`);
  else { failures++; console.log(`FAIL  ${name}\n${JSON.stringify(r.error.issues.slice(0, 5), null, 1)}`); }
}
const get = async (p) => (await fetch(API + p)).json();
const post = async (p, body) => (await fetch(API + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();

check("GET /cities/surabaya", S.cityProfileSchema, await get("/cities/surabaya"));
const types = await get("/business-types");
check("GET /business-types", S.businessTypeSchema.array(), types);
check("GET /cities/surabaya/anchors", S.anchorPointSchema.array(), await get("/cities/surabaya/anchors"));
check("GET /cities/surabaya/search", S.searchPlaceResultSchema.array(), await get("/cities/surabaya/search?q=Rungkut"));
check("POST /compare-cities", S.compareCitiesResponseSchema, await post("/compare-cities", { budget_idr: 50e6, profile: { skills: [], time: "full_time", risk: "medium" } }));
let sampleCell;
for (const t of types) {
  const layer = await get(`/cities/surabaya/cells?business=${t.id}`);
  check(`GET cells ${t.id}`, S.cellLayerResponseSchema, layer);
  check(`GET competitors ${t.id}`, S.poiPointSchema.array(), await get(`/cities/surabaya/competitors?business=${t.id}`));
  sampleCell ??= layer.cells.find((c) => c.eligible)?.h3_index;
  const d = await post("/cities/surabaya/dossier", { h3_index: sampleCell, business_id: t.id, budget_idr: 50e6, profile: { skills: ["cooking"], time: "part_time", risk: "low" } });
  check(`POST dossier ${t.id}`, S.recommendationItemSchema.nullable(), d);
}
{
  const ownProfile = { skills: [], time: null, risk: null, assets: ["owns_space"], payback_months: 12, income_target_idr: 5e6 };
  const plain = await post("/cities/surabaya/dossier", { h3_index: sampleCell, business_id: "laundry", budget_idr: 50e6, profile: ownProfile });
  // Own premises are rent-free at every spot, not only at the home pin; the same person renting does pay.
  const renting = await post("/cities/surabaya/dossier", { h3_index: sampleCell, business_id: "laundry", budget_idr: 50e6, profile: { ...ownProfile, assets: [] } });
  const own = await post("/cities/surabaya/dossier", { h3_index: sampleCell, business_id: "laundry", budget_idr: 50e6, home: plain.centroid, profile: ownProfile });
  check("POST dossier own premises at home pin", S.recommendationItemSchema, own);
  const d = own.break_even_defaults;
  if (d.monthly_rent_idr !== 0 || d.payback_months !== 12 || d.owner_income_idr !== 5e6 || plain.break_even_defaults.monthly_rent_idr !== 0 || renting.break_even_defaults.monthly_rent_idr === 0) {
    failures++;
    console.log("FAIL  own premises / payback / income not applied", JSON.stringify(d));
  } else console.log("ok    own premises → rent 0, payback 12, income 5M");
}
check("POST dossier unknown cell → null", S.recommendationItemSchema.nullable(), await post("/cities/surabaya/dossier", { h3_index: "89283082803ffff", business_id: "laundry", budget_idr: 1, profile: { skills: [], time: null, risk: null } }));
check("POST field-context", S.spotFieldContextSchema, await post("/cities/surabaya/field-context", { h3_index: sampleCell, business_id: "laundry", budget_idr: 50e6, profile: { skills: [], time: "full_time", risk: "medium" } }));
check("POST calibrate", S.calibrationResultSchema, await post("/cities/surabaya/calibrate", { h3_index: sampleCell, business_id: "laundry", budget_idr: 50e6, profile: { skills: [], time: "full_time", risk: "medium" }, findings: { extra_unmapped_competitors: 2, actual_monthly_rent_idr: 4.5e6, zoning_check: "allowed" } }));
check("GET methodology", S.methodologyReportSchema, await get("/cities/surabaya/methodology"));
const cityList = await get("/cities");
check("GET /cities", S.citySummarySchema.array(), cityList);
const otherCities = cityList.map((c) => c.id).filter((id) => id !== "surabaya");
for (const c of otherCities) {
  check(`GET /cities/${c}`, S.cityProfileSchema, await get(`/cities/${c}`));
  check(`GET methodology ${c}`, S.methodologyReportSchema, await get(`/cities/${c}/methodology`));
  check(`GET /cities/${c}/anchors`, S.anchorPointSchema.array(), await get(`/cities/${c}/anchors`));
}

const profile = { skills: [], time: "full_time", risk: "medium" };
const runs = {
  "M1 recommend": { mode: "recommend", city: "surabaya", budget_idr: 50e6, profile },
  "M1 tiny budget (empty)": { mode: "recommend", city: "surabaya", budget_idr: 1e6, profile },
  "M1 home 2 km": { mode: "recommend", city: "surabaya", budget_idr: 30e6, home: [112.73, -7.32], max_distance_km: 2, profile },
  "M2 find laundry": { mode: "find_location", city: "surabaya", budget_idr: 50e6, business_id: "laundry", profile },
  "M1 low risk (conservative ranking)": { mode: "recommend", city: "surabaya", budget_idr: 50e6, profile: { ...profile, risk: "low" } },
  "M2 no risk stated (mean ranking)": { mode: "find_location", city: "surabaya", budget_idr: 50e6, business_id: "pharmacy", profile: { ...profile, risk: null } },
  "M1 own premises + payback + income": {
    mode: "recommend", city: "surabaya", budget_idr: 50e6, home: [112.7521, -7.2575], max_distance_km: 3,
    profile: { ...profile, assets: ["owns_space"], payback_months: 24, income_target_idr: 5e6 },
  },
  "M3 at home with own premises": {
    mode: "inspect_point", city: "surabaya", budget_idr: 50e6, point: [112.7521, -7.2575], home: [112.7521, -7.2575],
    profile: { ...profile, assets: ["owns_space"], income_target_idr: 3e6 },
  },
  "M3 inspect Keputih": { mode: "inspect_point", city: "surabaya", budget_idr: 50e6, point: [112.7965, -7.29], profile },
  "M3 outside (sea)": { mode: "inspect_point", city: "surabaya", budget_idr: 50e6, point: [112.86, -7.19], profile },
  "M4 service desert": { mode: "service_desert", city: "surabaya", budget_idr: 50e6, profile },
};
for (const c of otherCities) runs[`M1 recommend ${c}`] = { mode: "recommend", city: c, budget_idr: 50e6, profile };
for (const [name, body] of Object.entries(runs)) {
  const res = await fetch(API + "/agent/run", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ data_mode: "live", ...body }),
  });
  const text = await res.text();
  let n = 0, bad = 0, sawResult = false, origin = "none";
  for (const block of text.split("\n\n").filter(Boolean)) {
    const ev = block.match(/^event: (.*)$/m)?.[1];
    const data = JSON.parse(block.match(/^data: (.*)$/m)[1]);
    const r = S.agentStreamEventSchema.safeParse({ type: ev, data });
    n++; if (ev === "result") { sawResult = true; origin = data.synthesis?.origin ?? "no synthesis"; }
    if (!r.success) { bad++; failures++; console.log(`FAIL  ${name} event ${ev}\n${JSON.stringify(r.error.issues.slice(0, 4), null, 1)}`); }
  }
  if (!bad) console.log(`ok    agent ${name}: ${n} events${sawResult ? `, result (synthesis: ${origin})` : ", NO RESULT"}`);
  if (!sawResult) failures++;
}
{
  const res = await fetch(API + "/agent/discuss", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({
      city: "surabaya",
      message: "Compare Surabaya vs Malang for my budget",
      mode: "recommend",
      budget_idr: 50e6,
      profile,
      history: [],
      recommendations: [],
      data_mode: "live",
    }),
  });
  const text = await res.text();
  let n = 0, bad = 0, sawMessage = false;
  for (const block of text.split("\n\n").filter(Boolean)) {
    const ev = block.match(/^event: (.*)$/m)?.[1];
    const data = JSON.parse(block.match(/^data: (.*)$/m)[1]);
    const r = S.agentDiscussStreamEventSchema.safeParse({ type: ev, data });
    n++;
    if (ev === "message") sawMessage = true;
    if (!r.success) { bad++; failures++; console.log(`FAIL  discuss event ${ev}\n${JSON.stringify(r.error.issues.slice(0, 4), null, 1)}`); }
  }
  if (!bad) console.log(`ok    agent discuss: ${n} events${sawMessage ? ", message" : ", NO MESSAGE"}`);
  if (!sawMessage) failures++;
}
console.log(failures ? `\n${failures} contract failure(s)` : "\nall responses match the frontend contract");
process.exit(failures ? 1 : 0);
