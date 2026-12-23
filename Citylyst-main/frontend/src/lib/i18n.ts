import type {
  CompetitionPattern,
  ConfidenceLevel,
  Locale,
  PermitRiskLevel,
  UserFitBasis,
  UserFitLevel,
} from "@/types/citylyst";

export type { Locale };

export const LOCALE_STORAGE_KEY = "citylyst.locale.v1";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "id";
}

export function pick<T>(locale: Locale, en: T, id: T): T {
  return locale === "id" ? id : en;
}

export function loadSavedLocale(): Locale {
  if (typeof window === "undefined") return "en";
  try {
    const direct = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(direct)) return direct;
  } catch {
    // ignore storage errors
  }
  return "en";
}

export function saveLocale(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    document.documentElement.lang = locale;
  } catch {
    // ignore storage errors
  }
}

export function mrAQueryForLocale(cityLabel: string, locale: Locale): string {
  return locale === "id"
    ? `Saya baru kena PHK dan punya pesangon Rp50 juta. Usaha apa yang cocok dibuka di ${cityLabel}?`
    : `I was just laid off and have Rp50M in severance. What business should I open in ${cityLabel}?`;
}

/** Bilingual catalog labels for all 16 validated business categories. */
export const BUSINESS_LABELS: Record<
  string,
  { en: string; id: string; shortEn: string; shortId: string }
> = {
  laundry: { en: "Laundry (kiloan)", id: "Laundry kiloan", shortEn: "Laundry", shortId: "Laundry" },
  pharmacy: { en: "Pharmacy (apotek)", id: "Apotek", shortEn: "Pharmacy", shortId: "Apotek" },
  coffee_shop: { en: "Coffee shop", id: "Kafe / Coffee shop", shortEn: "Coffee shop", shortId: "Kafe" },
  eatery: { en: "Warung makan (eatery)", id: "Warung makan", shortEn: "Eatery", shortId: "Warung makan" },
  bakery: { en: "Bakery", id: "Toko roti / Bakery", shortEn: "Bakery", shortId: "Bakery" },
  grocery: { en: "Toko kelontong (grocery)", id: "Toko kelontong", shortEn: "Grocery", shortId: "Kelontong" },
  barbershop: { en: "Barbershop", id: "Barbershop / Pangkas rambut", shortEn: "Barbershop", shortId: "Barbershop" },
  print_copy: { en: "Print & copy shop", id: "Fotokopi & print", shortEn: "Print & copy", shortId: "Fotokopi" },
  moto_repair: { en: "Motorcycle workshop", id: "Bengkel motor", shortEn: "Moto workshop", shortId: "Bengkel motor" },
  beauty_salon: {
    en: "Beauty salon (salon kecantikan)",
    id: "Salon kecantikan",
    shortEn: "Beauty salon",
    shortId: "Salon",
  },
  phone_counter: {
    en: "Phone counter & repair (konter HP)",
    id: "Konter HP & servis",
    shortEn: "Phone counter",
    shortId: "Konter HP",
  },
  building_supply: {
    en: "Building-materials store (toko bangunan)",
    id: "Toko bahan bangunan",
    shortEn: "Building supply",
    shortId: "Toko bangunan",
  },
  digital_printing: {
    en: "Digital printing (percetakan)",
    id: "Percetakan digital",
    shortEn: "Digital printing",
    shortId: "Percetakan",
  },
  vehicle_wash: {
    en: "Motorbike & car wash (cuci kendaraan)",
    id: "Cuci motor & mobil",
    shortEn: "Vehicle wash",
    shortId: "Cuci kendaraan",
  },
  tutoring: {
    en: "Tutoring centre (bimbel, les)",
    id: "Bimbel & les privat",
    shortEn: "Tutoring",
    shortId: "Bimbel",
  },
  pet_shop: {
    en: "Pet shop & grooming",
    id: "Pet shop & grooming",
    shortEn: "Pet shop",
    shortId: "Pet shop",
  },
};

export function localizeBusinessName(businessId: string, fallback: string, locale: Locale): string {
  const entry = BUSINESS_LABELS[businessId];
  if (!entry) return fallback;
  return locale === "id" ? entry.id : entry.en;
}

export function localizeBusinessShortName(businessId: string, fallback: string, locale: Locale): string {
  const entry = BUSINESS_LABELS[businessId];
  if (!entry) return fallback;
  return locale === "id" ? entry.shortId : entry.shortEn;
}

export const SKILL_LABELS: Record<string, { en: string; id: string }> = {
  cooking: { en: "Food & beverage", id: "Kuliner" },
  retail: { en: "Retail", id: "Ritel / Dagang" },
  service: { en: "Service / repair", id: "Servis & reparasi" },
  health: { en: "Health / pharma", id: "Kesehatan & farmasi" },
  admin: { en: "Admin / office", id: "Admin & percetakan" },
  beauty: { en: "Beauty / hair", id: "Kecantikan & rambut" },
  teaching: { en: "Teaching", id: "Mengajar / Bimbel" },
};

export function localizePattern(
  pattern: CompetitionPattern,
  locale: Locale,
): { label: string; short: string; body: string } {
  if (pattern === "clustered") {
    return locale === "id"
      ? {
          label: "Tumbuh di pusat ramai",
          short: "Cocok di area ramai sejenis",
          body: "Usaha ini justru terbantu keramaian usaha sejenis, jadi kami memprioritaskan kawasan yang sudah aktif.",
        }
      : {
          label: "Thrives in busy hubs",
          short: "Thrives near similar shops",
          body: "This business benefits from foot traffic around similar shops, so we only rank areas with an active scene.",
        };
  }
  return locale === "id"
    ? {
        label: "Lebih sepi pesaing lebih baik",
        short: "Makin sedikit pesaing makin baik",
        body: "Kompetitor terdekat membagi pelanggan lokal, sehingga lebih sedikit pesaing berarti peluang lebih besar.",
      }
    : {
        label: "Less rivalry is better",
        short: "Less rivalry is better",
        body: "Nearby competitors split local customers, so fewer rivals here means more room.",
      };
}

export function localizeFitLabel(level: UserFitLevel, basis: UserFitBasis | undefined, locale: Locale): string {
  if (locale === "id") {
    if (level === "good_fit") return basis === "budget" ? "Sesuai modal" : "Cocok untukmu";
    if (level === "conditional_fit") return "Cocok bersyarat";
    return "Kurang cocok";
  }
  if (level === "good_fit") return basis === "budget" ? "Fits budget" : "Good fit";
  if (level === "conditional_fit") return "Conditional";
  return "Low fit";
}

export function localizeConfidenceLabel(level: ConfidenceLevel, locale: Locale): string {
  if (locale === "id") {
    // Even the best-mapped trade has about half of its shops on the map, so nothing here is "complete".
    if (level === "high") return "Data cukup";
    if (level === "medium") return "Data sebagian";
    return "Data tipis";
  }
  if (level === "high") return "Fair data";
  if (level === "medium") return "Partial data";
  return "Thin data";
}

export function localizePermitRisk(level: PermitRiskLevel, locale: Locale): string {
  if (locale === "id") {
    if (level === "low") return "Risiko rendah";
    if (level === "medium_low") return "Menengah rendah";
    if (level === "medium_high") return "Menengah tinggi";
    return "Risiko tinggi";
  }
  if (level === "low") return "Low risk";
  if (level === "medium_low") return "Medium-low risk";
  if (level === "medium_high") return "Medium-high risk";
  return "High risk";
}

const STAFF_ROLES: Record<string, { en: string; id: string }> = {
  pharmacist: { en: "pharmacist", id: "apoteker" },
  barista: { en: "barista", id: "barista" },
  shop_assistant: { en: "shop assistant", id: "penjaga toko" },
  operator: { en: "operator", id: "operator" },
};

/** Who the wage line pays (configs/business_types.yaml › money.staff.role). */
export function staffRoleLabel(role: string | null | undefined, locale: Locale): string {
  return (role && STAFF_ROLES[role]?.[locale]) || (locale === "id" ? "karyawan" : "employee");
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
    "nav.inspectPointHint": "I already have a place — what fits there?",
    "nav.serviceDesert": "Missing services",
    "nav.serviceDesertShort": "Low rivalry",
    "nav.serviceDesertHint": "Busy neighborhoods missing everyday services like pharmacies or laundries",
    "nav.shortlist": "Saved",
    "nav.shortlistTitle": "Open saved spots to compare or print plans",
    "nav.soundOn": "Sound: On",
    "nav.soundOff": "Sound: Off",
    "nav.howItWorks": "How it works",
    "nav.guide": "Guide",
    "nav.openApp": "Open app",
    "nav.cityPilot": "City",
    "nav.compareCities": "Compare",
    "nav.compareCitiesTitle": "Compare opportunities across cities",
    "nav.ready": "Ready",
    "nav.limitedData": "Limited data",

    // Landing
    "landing.kicker": "AI business advisor · Open local data · SLAY HACKS 2026",
    "landing.headlineLead": "Find the business your city is",
    "landing.headlineAccent": "missing.",
    "landing.subtitle":
      "Citylyst checks every neighborhood block across 16 MSME categories to show where a small business can thrive — and where there is still room for another one. Built on open city data, never guesswork.",
    "landing.inputLabel": "Tell us your budget and city",
    "landing.inputPlaceholder": "e.g. I have Rp50M for a business in {city}, near {area}",
    "landing.explore": "Explore",
    "landing.try": "Try:",
    "landing.mrAButton": "Try Mr. A's example",
    "landing.noSignup": "One click. No sign-up required.",
    "landing.errEmpty": "Type a budget and a city — or tap one of the quick examples below.",
    "landing.errBudget": "Add a budget so we can match affordable businesses, e.g. “Rp50M in {city}”.",
    "landing.storyKicker": "Opening story",
    "landing.storyTitle": "Meet Mr. A.",
    "landing.storyLead":
      "Most people in his position pick a business by feeling, or copy whatever is trending. That is how one street fills with cafés while the next district has no laundry.",
    "landing.storyNote":
      "Mr. A is a fictional persona and any shop he opens carries a made-up name. Real brands only ever appear as existing-business dots on the map.",
    "landing.modesKicker": "Four ways to start",
    "landing.modesTitle": "Start from what you already know.",
    "landing.diffKicker": "Built for real decisions",
    "landing.diffTitle": "The numbers come from data. The words come from AI.",
    "landing.seeHowItWorks": "See how it works",

    // Composer & Profile
    "composer.budget": "Starting budget",
    "composer.homeHeader": "Stay close to home (optional)",
    "composer.searchPlace": "Search district, campus, or landmark to pin…",
    "composer.pinOnMap": "Pin home on map",
    "composer.moveHomePin": "Move home pin",
    "composer.tapMap": "Tap anywhere on map…",
    "composer.maxDistance": "Max travel distance",
    "composer.homeHint": "Drop a home pin to search only nearby neighborhoods.",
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
    "composer.allEssentialHint": "Scans neighborhoods with 0 mapped clinics, groceries, laundries, workshops & more.",
    "composer.profileSkills": "Your experience / skills",
    "composer.profileTime": "Time you can commit",
    "composer.profileRisk": "Risk comfort",
    "composer.profileSpace": "Your space",
    "composer.ownsSpace": "I already have a place",
    "composer.profilePayback": "Target payback time",
    "composer.profileIncome": "Monthly take-home target",
    "composer.months": "{n} months",
    "composer.defaultPayback": "Default 18 months.",
    "composer.incomeAdded": "Added as a monthly expense in your daily customer goal.",
    "composer.incomeUnset": "Not set — shows break-even only.",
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
    "results.peersMore": "{more} of {total} similar neighborhoods have more",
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
    "inspector.tabPermits": "Permits",
    "inspector.tabVerify": "Field check",
    "inspector.fieldVerified": "Verified",
    "inspector.compareWith": "Compare with",
    "inspector.showPeers": "Show {n} similar areas on map",
    "inspector.hidePeers": "Hide similar areas",

    // Break-even & Stress Test
    "be.title": "Daily target & budget check",
    "be.customersPerDay": "customers / day",
    "be.reset": "Reset defaults",
    "be.stressToggle": "Tough-month check & budget split",
    "be.stressSubtitle": "3-scenario check + upfront costs vs. safety reserve",
    "be.scenario": "Scenario",
    "be.dailyGoal": "Need / day",
    "be.shareResidents": "% locals",
    "be.capexTitle": "How your starting budget splits",
    "be.leaseDeposit": "Lease deposit / upfront rent",
    "be.equipment": "Equipment & setup",
    "be.initialStock": "Initial stock & supplies",
    "be.cashBuffer": "Cash reserve",
    "be.runway": "Safety cushion",
    "be.monthsShort": "mo",

    // Share
    "share.title": "Share this spot",
    "share.subtitle": "No login needed. The link carries this spot, your costs, survey and profile, never your home pin.",
    "share.copy": "Copy shareable link",
    "share.copied": "Link copied!",
    "share.whatsapp": "Send via WhatsApp",

    // Discussion & Advisor
    "advisor.title": "AI Advisor",
    "advisor.placeholder": "Ask follow-up: “What if rent is Rp4M?” or “Compare Surabaya vs Malang”…",
    "advisor.send": "Ask",
    "advisor.thinking": "Checking data…",
    "advisor.openChat": "Discuss with Advisor",
    "advisor.clear": "Clear",

    // Map HUD & Modals
    "hud.searchPlaceholder": "Jump to district, campus, market, mall…",
    "hud.cells": "Heatmap",
    "hud.competitors": "Rivals",
    "hud.anchors": "Landmarks",
    "hud.basemapMap": "Map",
    "hud.basemapSat": "Satellite",
    "modal.shortlistTitle": "Saved Shortlist",
    "modal.shortlistEmpty": "Bookmark up to 6 spots from the list or inspector to compare them side by side.",
    "modal.benchmarkTitle": "Cross-City Opportunity Benchmark",
    "modal.benchmarkSubtitle": "Compare open cells, service deserts, and top leads across every available city.",
    "modal.switchCity": "Switch to city",
    "modal.exportPdf": "Launch Blueprint PDF",
    "modal.close": "Close",

    // Blueprint PDF
    "bp.back": "Back to map",
    "bp.print": "Print / Save PDF",
    "bp.kicker": "CITYLYST · FIELD SURVEY & 30-DAY LAUNCH BLUEPRINT",
    "bp.stressHeading": "3-Scenario Financial Stress Test",
    "bp.capitalHeading": "Capital Split & Cash Runway",
  },
  id: {
    // TopNav & Global
    "nav.recommend": "Cari ide usaha",
    "nav.recommendShort": "Cari ide",
    "nav.recommendHint": "Punya modal — usaha apa yang cocok dibuka?",
    "nav.findLocation": "Cari lokasi",
    "nav.findLocationShort": "Cari lokasi",
    "nav.findLocationHint": "Sudah tahu jenis usahanya — di mana tempat terbaik?",
    "nav.inspectPoint": "Cek tempatku",
    "nav.inspectPointShort": "Cek tempat",
    "nav.inspectPointHint": "Sudah punya ruko/lahan — usaha apa yang cocok di sana?",
    "nav.serviceDesert": "Area minim pesaing",
    "nav.serviceDesertShort": "Minim pesaing",
    "nav.serviceDesertHint": "Permukiman padat yang belum punya layanan harian seperti apotek atau laundry",
    "nav.shortlist": "Tersimpan",
    "nav.shortlistTitle": "Buka daftar lokasi tersimpan untuk dibandingkan atau dicetak",
    "nav.soundOn": "Suara: Nyala",
    "nav.soundOff": "Suara: Mati",
    "nav.howItWorks": "Cara kerja",
    "nav.guide": "Panduan",
    "nav.openApp": "Buka aplikasi",
    "nav.cityPilot": "Kota",
    "nav.compareCities": "Bandingkan",
    "nav.compareCitiesTitle": "Bandingkan peluang antar kota",
    "nav.ready": "Siap",
    "nav.limitedData": "Data terbatas",

    // Landing
    "landing.kicker": "Penasihat bisnis AI · Data lokal terbuka · SLAY HACKS 2026",
    "landing.headlineLead": "Temukan usaha yang masih dibutuhkan",
    "landing.headlineAccent": "kotamu.",
    "landing.subtitle":
      "Citylyst memeriksa setiap blok lingkungan di 16 kategori UMKM untuk menunjukkan di mana usaha kecil bisa berkembang — dan mana yang pesaingnya masih sedikit. Berbasis data kota terbuka, bukan tebakan.",
    "landing.inputLabel": "Masukkan modal dan kota tujuanmu",
    "landing.inputPlaceholder": "mis. Saya punya modal Rp50 juta untuk usaha di {city}, dekat {area}",
    "landing.explore": "Jelajahi",
    "landing.try": "Coba:",
    "landing.mrAButton": "Coba studi kasus Pak A",
    "landing.noSignup": "Sekali klik. Tanpa perlu daftar.",
    "landing.errEmpty": "Ketik modal dan kota — atau klik salah satu contoh cepat di bawah.",
    "landing.errBudget": "Tambahkan modal supaya kami bisa menyaring usaha yang sesuai, mis. “Rp50 juta di {city}”.",
    "landing.storyKicker": "Cerita pembuka",
    "landing.storyTitle": "Kenalan dengan Pak A.",
    "landing.storyLead":
      "Banyak orang di posisinya memilih usaha cuma pakai perasaan atau ikut-ikutan tren. Akhirnya satu jalan penuh kafe, sementara kecamatan sebelahnya kekurangan laundry.",
    "landing.storyNote":
      "Pak A adalah persona fiktif dan nama tokonya sekadar ilustrasi. Merek nyata hanya tampil sebagai titik usaha eksisting di peta.",
    "landing.modesKicker": "Empat cara memulai",
    "landing.modesTitle": "Mulai dari apa yang sudah kamu punya.",
    "landing.diffKicker": "Dirancang untuk keputusan nyata",
    "landing.diffTitle": "Angkanya dari data. Penjelasannya dari AI.",
    "landing.seeHowItWorks": "Lihat cara kerjanya",

    // Composer & Profile
    "composer.budget": "Modal awal",
    "composer.homeHeader": "Dekat dari rumah (opsional)",
    "composer.searchPlace": "Cari kelurahan, kampus, atau landmark untuk pin…",
    "composer.pinOnMap": "Tandai rumah di peta",
    "composer.moveHomePin": "Pindahkan pin rumah",
    "composer.tapMap": "Klik titik mana saja di peta…",
    "composer.maxDistance": "Jarak tempuh maks.",
    "composer.homeHint": "Pasang pin rumah agar pencarian fokus di lingkungan sekitar.",
    "composer.personalize": "Personalisasi hasil",
    "composer.personalizeHint": "opsional — keahlian, waktu & risiko",
    "composer.stopSearch": "Hentikan pencarian",
    "composer.recommendLabel": "Ceritakan rencana usahamu",
    "composer.recommendBtn": "Cari peluang usaha",
    "composer.findBtn": "Cari titik terbaik",
    "composer.inspectBtn": "Cek lokasi ini",
    "composer.desertBtn": "Cari zona kosong",
    "composer.pickBusiness": "Pilih jenis usaha",
    "composer.allEssential": "Semua layanan esensial",
    "composer.allEssentialHint": "Memindai area padat dengan 0 apotek, kelontong, laundry, bengkel, dll. tercatat.",
    "composer.profileSkills": "Pengalaman / keahlianmu",
    "composer.profileTime": "Waktu yang tersedia",
    "composer.profileRisk": "Toleransi risiko",
    "composer.profileSpace": "Tempat usaha",
    "composer.ownsSpace": "Sudah punya tempat sendiri",
    "composer.profilePayback": "Target balik modal",
    "composer.profileIncome": "Target penghasilan / bulan",
    "composer.months": "{n} bulan",
    "composer.defaultPayback": "Bawaan 18 bulan.",
    "composer.incomeAdded": "Ditambahkan sebagai biaya bulanan pada target pelanggan harian.",
    "composer.incomeUnset": "Belum diatur — hanya menghitung titik impas.",
    "composer.riskLow": "Main aman",
    "composer.riskMed": "Seimbang",
    "composer.riskHigh": "Potensi tinggi",
    "composer.timeFull": "Penuh waktu",
    "composer.timePart": "Paruh waktu",
    "composer.timePassive": "Pasif",

    // Results & Inspector
    "results.topLeads": "Peluang teratas",
    "results.avoidHeader": "Sudah padat — hindari",
    "results.demand": "Permintaan",
    "results.usually": "Wajarnya",
    "results.nearby": "sekitar",
    "results.here": "di sini",
    "results.peersMore": "{more} dari {total} area mirip punya lebih banyak usaha",
    "results.zeroMapped": "0 tercatat, belum diverifikasi · {pop} warga",
    "results.compareTop": "Bandingkan #1 vs #2",

    "inspector.header": "Rincian lokasi",
    "inspector.save": "Simpan",
    "inspector.saved": "Tersimpan",
    "inspector.share": "Bagikan",
    "inspector.pdf": "Cetak",
    "inspector.reach": "JANGKAUAN",
    "inspector.withinSpot": "Radius {dist} dari titik ini",
    "inspector.style": "POLA",
    "inspector.tabOverview": "Ringkasan",
    "inspector.tabFinance": "Keuangan",
    "inspector.tabPermits": "Izin",
    "inspector.tabVerify": "Survei",
    "inspector.fieldVerified": "Terverifikasi",
    "inspector.compareWith": "Bandingkan dengan",
    "inspector.showPeers": "Lihat {n} area pembanding di peta",
    "inspector.hidePeers": "Sembunyikan area pembanding",

    // Break-even & Stress Test
    "be.title": "Target pelanggan & modal",
    "be.customersPerDay": "pelanggan / hari",
    "be.reset": "Reset bawaan",
    "be.stressToggle": "Simulasi kondisi sulit & pembagian modal",
    "be.stressSubtitle": "Uji 3 kondisi risiko + biaya awal vs. dana cadangan",
    "be.scenario": "Kondisi",
    "be.dailyGoal": "Target / hari",
    "be.shareResidents": "% warga",
    "be.capexTitle": "Pembagian modal awal (biaya awal vs. dana cadangan)",
    "be.leaseDeposit": "DP sewa / biaya tempat awal",
    "be.equipment": "Peralatan & renovasi",
    "be.initialStock": "Stok awal & perlengkapan",
    "be.cashBuffer": "Dana cadangan",
    "be.runway": "Ketahanan kas",
    "be.monthsShort": "bln",

    // Share
    "share.title": "Bagikan lokasi ini",
    "share.subtitle": "Tanpa login. Tautan membawa lokasi ini, angka biaya, survei, dan profilmu, tapi tidak pin rumahmu.",
    "share.copy": "Salin tautan",
    "share.copied": "Tautan disalin!",
    "share.whatsapp": "Kirim via WhatsApp",

    // Discussion & Advisor
    "advisor.title": "Penasihat AI",
    "advisor.placeholder": "Tanya lanjutan: “Kalau sewa Rp4 jt masih kuat?” atau “Bandingkan Surabaya vs Malang”…",
    "advisor.send": "Tanya",
    "advisor.thinking": "Mengecek data…",
    "advisor.openChat": "Diskusi dengan AI",
    "advisor.clear": "Hapus",

    // Map HUD & Modals
    "hud.searchPlaceholder": "Cari kelurahan, kampus, pasar, mal…",
    "hud.cells": "Peta panas",
    "hud.competitors": "Pesaing",
    "hud.anchors": "Landmark",
    "hud.basemapMap": "Peta",
    "hud.basemapSat": "Satelit",
    "modal.shortlistTitle": "Daftar Simpanan",
    "modal.shortlistEmpty": "Tandai hingga 6 lokasi dari daftar atau rincian untuk dibandingkan berdampingan.",
    "modal.benchmarkTitle": "Perbandingan Peluang Antar Kota",
    "modal.benchmarkSubtitle": "Bandingkan jumlah sel terbuka, zona kosong, dan peluang teratas di semua kota yang tersedia.",
    "modal.switchCity": "Pindah ke kota ini",
    "modal.exportPdf": "Ekspor Blueprint PDF",
    "modal.close": "Tutup",

    // Blueprint PDF
    "bp.back": "Kembali ke peta",
    "bp.print": "Cetak / Simpan PDF",
    "bp.kicker": "CITYLYST · SURVEI LAPANGAN & BLUEPRINT PELUNCURAN 30 HARI",
    "bp.stressHeading": "Uji ketahanan: 3 skenario",
    "bp.capitalHeading": "Alokasi Modal & Ketahanan Kas",
  },
} as const;

export type MessageKey = keyof typeof MESSAGES.en;

export function translate(
  locale: Locale,
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  const raw: string = MESSAGES[locale][key] ?? MESSAGES.en[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`));
}
