import type {
  CompetitionPattern,
  ConfidenceLevel,
  Locale,
  PermitRiskLevel,
  UserFitBasis,
  UserFitLevel,
} from "@/types/launchgrid";

export type { Locale };

export const LOCALE_STORAGE_KEY = "launchgrid.locale.v1";

export function isLocale(value: unknown): value is Locale {
  return value === "en";
}

export function loadSavedLocale(): Locale {
  return "en";
}

export function saveLocale(_locale: Locale): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = "en";
  }
}

export function arjunQueryForCity(cityLabel: string): string {
  return `I have ₹10L in capital and want to open a small business in ${cityLabel}. What should I open?`;
}

/** Catalog labels for all 16 validated Indian MSME categories. */
export const BUSINESS_LABELS: Record<string, { en: string; shortEn: string }> = {
  laundry: { en: "Laundry & Dry Cleaning", shortEn: "Laundry" },
  pharmacy: { en: "Pharmacy & Medical Store", shortEn: "Pharmacy" },
  coffee_shop: { en: "Café & Coffee Shop", shortEn: "Coffee shop" },
  eatery: { en: "Quick-Service Eatery / Tiffin", shortEn: "Eatery" },
  bakery: { en: "Bakery & Patisserie", shortEn: "Bakery" },
  grocery: { en: "Kirana & Grocery Store", shortEn: "Grocery" },
  barbershop: { en: "Barbershop & Grooming", shortEn: "Barbershop" },
  print_copy: { en: "Print, Xerox & Copy Centre", shortEn: "Print & copy" },
  moto_repair: { en: "Two-Wheeler Workshop", shortEn: "2W Workshop" },
  beauty_salon: { en: "Beauty Parlour & Salon", shortEn: "Beauty salon" },
  phone_counter: { en: "Mobile Store & Repair Hub", shortEn: "Mobile store" },
  building_supply: { en: "Building Materials & Hardware", shortEn: "Hardware" },
  digital_printing: { en: "Digital Printing & Signage", shortEn: "Digital print" },
  vehicle_wash: { en: "Car & Bike Wash Studio", shortEn: "Vehicle wash" },
  tutoring: { en: "Coaching & Tuition Centre", shortEn: "Coaching" },
  pet_shop: { en: "Pet Shop & Grooming Studio", shortEn: "Pet shop" },
};

export function localizeBusinessName(businessId: string, fallback: string, _locale: Locale = "en"): string {
  return BUSINESS_LABELS[businessId]?.en ?? fallback;
}

export function localizeBusinessShortName(businessId: string, fallback: string, _locale: Locale = "en"): string {
  return BUSINESS_LABELS[businessId]?.shortEn ?? fallback;
}

export const SKILL_LABELS: Record<string, { en: string }> = {
  cooking: { en: "Food & beverage" },
  retail: { en: "Retail" },
  service: { en: "Service / repair" },
  health: { en: "Health / pharma" },
  admin: { en: "Admin / office" },
  beauty: { en: "Beauty / grooming" },
  teaching: { en: "Teaching / coaching" },
};

export function localizePattern(
  pattern: CompetitionPattern,
  _locale: Locale = "en",
): { label: string; short: string; body: string } {
  if (pattern === "clustered") {
    return {
      label: "Thrives in busy hubs",
      short: "Thrives near similar shops",
      body: "This business benefits from foot traffic around similar shops, so we rank areas with an active commercial scene.",
    };
  }
  return {
    label: "Less rivalry is better",
    short: "Less rivalry is better",
    body: "Nearby competitors split local customers, so fewer rivals here means more room to capture demand.",
  };
}

export function localizeFitLabel(level: UserFitLevel, basis: UserFitBasis | undefined, _locale: Locale = "en"): string {
  if (level === "good_fit") return basis === "budget" ? "Fits budget" : "Good fit";
  if (level === "conditional_fit") return "Conditional";
  return "Low fit";
}

export function localizeConfidenceLabel(level: ConfidenceLevel, _locale: Locale = "en"): string {
  if (level === "high") return "Fair data";
  if (level === "medium") return "Partial data";
  return "Thin data";
}

export function localizePermitRisk(level: PermitRiskLevel, _locale: Locale = "en"): string {
  if (level === "low") return "Low tier";
  if (level === "medium_low") return "Medium-low tier";
  if (level === "medium_high") return "Medium-high tier";
  return "High tier";
}

const STAFF_ROLES: Record<string, string> = {
  pharmacist: "registered pharmacist",
  barista: "barista",
  shop_assistant: "store assistant",
  operator: "operator",
};

export function staffRoleLabel(role: string | null | undefined, _locale: Locale = "en"): string {
  return (role && STAFF_ROLES[role]) || "employee";
}

export const MESSAGES = {
  en: {
    // TopNav & Global
    "nav.recommend": "Find ideas",
    "nav.recommendShort": "Find ideas",
    "nav.recommendHint": "I have a budget — what business should I open?",
    "nav.findLocation": "Find a spot",
    "nav.findLocationShort": "Find spot",
    "nav.findLocationHint": "I know the business — where should I open it?",
    "nav.inspectPoint": "Check my spot",
    "nav.inspectPointShort": "Check spot",
    "nav.inspectPointHint": "I already have a commercial space — what fits there?",
    "nav.serviceDesert": "Missing services",
    "nav.serviceDesertShort": "Low rivalry",
    "nav.serviceDesertHint": "Busy localities missing everyday services like pharmacies or laundries",
    "nav.shortlist": "Saved",
    "nav.shortlistTitle": "Open saved spots to compare or print launch plans",
    "nav.soundOn": "Sound: On",
    "nav.soundOff": "Sound: Off",
    "nav.howItWorks": "How it works",
    "nav.guide": "Guide",
    "nav.openApp": "Open app",
    "nav.cityPilot": "Metro",
    "nav.compareCities": "Compare",
    "nav.compareCitiesTitle": "Compare opportunities across Indian metros",
    "nav.ready": "Ready",
    "nav.limitedData": "Limited data",

    // Landing
    "landing.kicker": "Spatial Site-Selection AI · Indian Metros · Open Geospatial Data",
    "landing.headlineLead": "Find the business your city is",
    "landing.headlineAccent": "missing.",
    "landing.subtitle":
      "LaunchGrid scores every 175 m locality block across 16 Indian MSME categories in Chennai, Bengaluru, Hyderabad, and Delhi — showing where demand is strong and where supply is still open.",
    "landing.inputLabel": "Tell us your budget and metro",
    "landing.inputPlaceholder": "e.g. I have ₹10L for a business in {city}, near {area}",
    "landing.explore": "Explore",
    "landing.try": "Try:",
    "landing.arjunButton": "Try Arjun's ₹10L example",
    "landing.noSignup": "One click. No sign-up required.",
    "landing.errEmpty": "Type a budget and city — or tap one of the quick examples below.",
    "landing.errBudget": "Add a budget so we can match affordable businesses, e.g. “₹10L in {city}”.",
    "landing.storyKicker": "Opening story",
    "landing.storyTitle": "Meet Arjun.",
    "landing.storyLead":
      "Most aspiring founders pick a category by gut feel or social trends. That is how one high street fills with its fortieth café while the next residential ward still lacks a pharmacy or laundry.",
    "landing.storyNote":
      "Arjun is an illustrative persona and sample shop names are fictional. Real brands appear only as mapped existing competitors on the map.",
    "landing.modesKicker": "Four ways to start",
    "landing.modesTitle": "Start from what you already know.",
    "landing.diffKicker": "Built for real decisions",
    "landing.diffTitle": "The numbers come from data. The words come from AI.",
    "landing.seeHowItWorks": "See how it works",

    // Composer & Profile
    "composer.budget": "Starting capital (INR)",
    "composer.homeHeader": "Stay close to home (optional)",
    "composer.searchPlace": "Search locality, campus, metro station, or mall…",
    "composer.pinOnMap": "Pin home on map",
    "composer.moveHomePin": "Move home pin",
    "composer.tapMap": "Tap anywhere on map…",
    "composer.maxDistance": "Max travel distance",
    "composer.homeHint": "Drop a home pin to search only nearby localities.",
    "composer.personalize": "Personalize results",
    "composer.personalizeHint": "optional — skills, time & risk",
    "composer.stopSearch": "Stop search",
    "composer.recommendLabel": "Describe what you have in mind",
    "composer.recommendBtn": "Find opportunities",
    "composer.findBtn": "Find best spots",
    "composer.inspectBtn": "Check this spot",
    "composer.desertBtn": "Find service deserts",
    "composer.pickBusiness": "Pick a business type",
    "composer.allEssential": "All essential services",
    "composer.allEssentialHint": "Scans dense wards with 0 mapped pharmacies, groceries, laundries, workshops & more.",
    "composer.profileSkills": "Your experience / skills",
    "composer.profileTime": "Time you can commit",
    "composer.profileRisk": "Risk comfort",
    "composer.profileSpace": "Your space",
    "composer.ownsSpace": "I already own commercial space",
    "composer.profilePayback": "Target payback time",
    "composer.profileIncome": "Monthly take-home target",
    "composer.months": "{n} months",
    "composer.defaultPayback": "Default 18 months.",
    "composer.incomeAdded": "Added as a monthly draw in your daily customer target.",
    "composer.incomeUnset": "Not set — shows operating break-even only.",
    "composer.riskLow": "Play it safe",
    "composer.riskMed": "Balanced",
    "composer.riskHigh": "Higher upside",
    "composer.timeFull": "Full-time",
    "composer.timePart": "Part-time",
    "composer.timePassive": "Passive",

    // Results & Inspector
    "results.topLeads": "Top opportunities",
    "results.avoidHeader": "Already crowded — avoid",
    "results.demand": "Demand",
    "results.usually": "Usually",
    "results.nearby": "nearby",
    "results.here": "here",
    "results.peersMore": "{more} of {total} similar localities have more",
    "results.zeroMapped": "0 mapped, not verified · {pop} residents",
    "results.compareTop": "Compare #1 vs #2",

    "inspector.header": "Location details",
    "inspector.save": "Save",
    "inspector.saved": "Saved",
    "inspector.share": "Share",
    "inspector.pdf": "Print",
    "inspector.reach": "REACH",
    "inspector.withinSpot": "Within {dist} of this spot",
    "inspector.style": "STYLE",
    "inspector.tabOverview": "Overview",
    "inspector.tabFinance": "Finance",
    "inspector.tabPermits": "Compliance",
    "inspector.tabVerify": "Field check",
    "inspector.fieldVerified": "Verified",
    "inspector.compareWith": "Compare with",
    "inspector.showPeers": "Show {n} similar localities on map",
    "inspector.hidePeers": "Hide similar localities",

    // Break-even & Stress Test
    "be.title": "Daily target & budget check",
    "be.customersPerDay": "customers / day",
    "be.reset": "Reset defaults",
    "be.stressToggle": "Tough-month check & budget split",
    "be.stressSubtitle": "3-scenario stress test + CapEx vs. working-capital buffer",
    "be.scenario": "Scenario",
    "be.dailyGoal": "Need / day",
    "be.shareResidents": "% locals",
    "be.capexTitle": "How your starting capital splits",
    "be.leaseDeposit": "Security deposit / advance rent",
    "be.equipment": "Equipment & interiors",
    "be.initialStock": "Initial inventory & supplies",
    "be.cashBuffer": "Working-capital buffer",
    "be.runway": "Safety cushion",
    "be.monthsShort": "mo",

    // Share
    "share.title": "Share this spot",
    "share.subtitle": "No login needed. The link carries this spot, your costs, field check, and profile — never your home pin.",
    "share.copy": "Copy shareable link",
    "share.copied": "Link copied!",
    "share.whatsapp": "Send via WhatsApp",

    // Discussion & Advisor
    "advisor.title": "AI Advisor",
    "advisor.placeholder": "Ask follow-up: “What if rent is ₹35,000?” or “Compare Chennai vs Bengaluru”…",
    "advisor.send": "Ask",
    "advisor.thinking": "Checking data…",
    "advisor.openChat": "Discuss with Advisor",
    "advisor.clear": "Clear",

    // Map HUD & Modals
    "hud.searchPlaceholder": "Jump to locality, campus, metro station, mall…",
    "hud.cells": "Heatmap",
    "hud.competitors": "Rivals",
    "hud.anchors": "Landmarks",
    "hud.basemapMap": "Map",
    "hud.basemapSat": "Satellite",
    "modal.shortlistTitle": "Saved Shortlist",
    "modal.shortlistEmpty": "Bookmark up to 6 spots from the list or inspector to compare them side by side.",
    "modal.benchmarkTitle": "Cross-Metro Opportunity Benchmark",
    "modal.benchmarkSubtitle": "Compare open cells, service deserts, and top leads across Chennai, Bengaluru, Hyderabad, and Delhi.",
    "modal.switchCity": "Switch to metro",
    "modal.exportPdf": "Launch Blueprint PDF",
    "modal.close": "Close",

    // Blueprint PDF
    "bp.back": "Back to map",
    "bp.print": "Print / Save PDF",
    "bp.kicker": "LAUNCHGRID · FIELD SURVEY & 30-DAY INDIA LAUNCH BLUEPRINT",
    "bp.stressHeading": "3-Scenario Financial Stress Test",
    "bp.capitalHeading": "Capital Split & Cash Runway",
  },
} as const;

export type MessageKey = keyof typeof MESSAGES.en;

export function translate(
  _locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const raw: string = MESSAGES.en[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`));
}
