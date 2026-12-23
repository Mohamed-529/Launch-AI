import { BUSINESS_LABELS, SKILL_LABELS, type Locale } from "./i18n.ts";
import { formatIdr } from "./format.ts";
import type {
  PermitRiskLevel,
  RankingBasis,
  SurveyChecklistItem,
} from "@/types/citylyst";

const SKILL_LABEL_TO_ID: Record<string, string> = {
  "food & beverage": "cooking",
  "retail": "retail",
  "service / repair": "service",
  "health / pharma": "health",
  "admin / office": "admin",
  "beauty / hair": "beauty",
  "teaching": "teaching",
};

const BUSINESS_EN_TO_ID = new Map<string, string>(
  Object.entries(BUSINESS_LABELS).flatMap(([id, v]) => [
    [v.en.toLowerCase(), id],
    [v.shortEn.toLowerCase(), id],
  ]),
);

const SHORT_EN_TO_ID_LOWER: Record<string, string> = Object.fromEntries(
  Object.entries(BUSINESS_LABELS).map(([, v]) => [v.shortEn.toLowerCase(), v.shortId.toLowerCase()]),
);

function localBizShortWord(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/es$/, "").replace(/s$/, "");
  return (
    SHORT_EN_TO_ID_LOWER[raw.trim().toLowerCase()] ??
    SHORT_EN_TO_ID_LOWER[lower] ??
    raw.trim().toLowerCase()
  );
}

/** Map an English category name (e.g. from coverage table) to Indonesian when locale is `id`. */
export function localizeCategoryName(name: string, locale: Locale): string {
  if (locale !== "id") return name;
  const id = BUSINESS_EN_TO_ID.get(name.trim().toLowerCase());
  if (!id) return name;
  return BUSINESS_LABELS[id]?.id ?? name;
}

export function localizeAnchorType(type: string, locale: Locale): string {
  if (locale !== "id") return type;
  const map: Record<string, string> = {
    campus: "kampus",
    station: "stasiun / terminal",
    hospital: "rumah sakit",
    market: "pasar",
    mall: "mal",
    office: "perkantoran",
    school: "sekolah",
    clinic: "klinik",
    puskesmas: "puskesmas",
    hotel: "hotel",
    attraction: "wisata / landmark",
  };
  return map[type.toLowerCase()] ?? type;
}

export function localizeRankingBasisName(basis: RankingBasis | string, locale: Locale): string {
  if (locale !== "id") return basis;
  if (basis === "conservative") return "konservatif";
  if (basis === "median") return "median";
  if (basis === "mean") return "rata-rata";
  return basis;
}

export function localizeLicenseSummary(
  summary: string,
  riskLevel: PermitRiskLevel | undefined,
  locale: Locale,
): string {
  if (locale !== "id") return summary;
  const byRisk: Record<PermitRiskLevel, string> = {
    low: "Risiko rendah — cukup Nomor Induk Berusaha (NIB) dari OSS untuk langsung beroperasi.",
    medium_low: "Risiko menengah rendah — NIB ditambah Sertifikat Standar pernyataan mandiri.",
    medium_high: "Risiko menengah tinggi — NIB ditambah Sertifikat Standar terverifikasi sebelum buka.",
    high: "Risiko tinggi — NIB ditambah Izin usaha yang disetujui sebelum beroperasi. Lama dan biayanya beda tiap daerah: tanyakan ke DPMPTSP atau dinas terkait.",
  };
  if (riskLevel && byRisk[riskLevel]) return byRisk[riskLevel];
  return summary;
}

const SPECIAL_REQ_ID: [RegExp, string][] = [
  [
    /wastewater must not drain untreated into the (?:street )?gutter/i,
    "Air limbah cucian tidak boleh dibuang langsung ke selokan tanpa pengolahan — cek aturan kelurahan setempat.",
  ],
  [
    /Pharmacy licence \(Izin Apotek \/ SIA\)/i,
    "Izin Apotek (SIA) lewat OSS, terbit setelah diverifikasi Dinas Kesehatan. NIB saja tidak cukup.",
  ],
  [
    /pharmacist in charge.*SIPA/i,
    "Wajib ada Apoteker Penanggung Jawab dengan STRA dan SIPA yang berlaku, walaupun kamu pemiliknya.",
  ],
  [
    /premises and storage must meet pharmacy standards/i,
    "Ruang usaha dan penyimpanan obat harus memenuhi standar apotek serta lolos inspeksi.",
  ],
  [
    /food-hygiene certificate \(SLHS\).*food and beverage/i,
    "Memerlukan Sertifikat Laik Higiene Sanitasi (SLHS) untuk gerai makanan & minuman.",
  ],
  [
    /food-hygiene certificate \(SLHS\).*food outlets/i,
    "Memerlukan Sertifikat Laik Higiene Sanitasi (SLHS) untuk usaha makanan.",
  ],
  [
    /halal certification applies to food and beverage/i,
    "Sertifikasi Halal berlaku untuk produk makanan dan minuman.",
  ],
  [
    /halal certification applies to food products/i,
    "Sertifikasi Halal berlaku untuk produk makanan.",
  ],
  [
    /home-industry food permit \(SPP-IRT\)/i,
    "Memerlukan izin Pangan Industri Rumah Tangga (SPP-IRT) untuk produk roti/kue kemasan.",
  ],
  [
    /used oil is hazardous waste/i,
    "Oli bekas termasuk limbah B3; wajib diserahkan ke pengumpul berizin.",
  ],
  [
    /wastewater and oil-trap drainage rules apply/i,
    "Membutuhkan lahan cukup dan pasokan air andal; berlaku aturan saluran limbah dan penyaring oli (oil trap).",
  ],
  [
    /non-formal learning centre \(LKP\)/i,
    "Izin operasional Lembaga Kursus dan Pelatihan (LKP) dari Dinas Pendidikan setempat. Berlaku untuk bimbel pada umumnya, bukan hanya yang menerbitkan sertifikat.",
  ],
  [
    /hygiene and sanitation certificate.*district health office/i,
    "Memerlukan Sertifikat Laik Higiene Sanitasi dari Dinas Kesehatan setempat.",
  ],
  [
    /childcare \(TPA\) permit/i,
    "Wajib mengurus izin Tempat Penitipan Anak (TPA) dari Dinas Pendidikan.",
  ],
  [
    /live cats or dogs needs KBLI 47751/i,
    "Kalau menjual kucing atau anjing hidup, tambahkan KBLI 47751; kode 47754 untuk pakan dan perlengkapannya.",
  ],
  [
    /washing motorbikes falls under 95320/i,
    "KBLI 95312 untuk cuci mobil; cuci motor masuk ke KBLI 95320.",
  ],
  [
    /cosmetic and skincare items sold must hold valid BPOM/i,
    "Semua produk kosmetik dan skincare yang dijual wajib memiliki nomor notifikasi BPOM.",
  ],
];

export function localizeSpecialRequirement(text: string, locale: Locale): string {
  if (locale !== "id") return text;
  for (const [pattern, idText] of SPECIAL_REQ_ID) {
    if (pattern.test(text)) return idText;
  }
  return text;
}

export function localizeConfidenceReason(reason: string, locale: Locale): string {
  if (locale !== "id") return reason;
  const noNearby = reason.match(/^No (.+?) nearby yet — clustered businesses usually need a proven scene\.$/i);
  if (noNearby) {
    return `Belum ada ${localBizShortWord(noNearby[1])} tercatat di sekitar — usaha berpola klaster biasanya butuh kawasan ramai yang sudah terbukti.`;
  }
  if (/Business counts here agree across all three open sources/i.test(reason)) {
    return "Jumlah usaha di area ini konsisten di ketiga sumber data terbuka.";
  }
  if (/Two of three open sources cover this area well/i.test(reason)) {
    return "Dua dari tiga sumber data terbuka mencakup area ini dengan baik.";
  }
  if (/Sparse open-data coverage here/i.test(reason)) {
    return "Cakupan data terbuka di sini masih tipis — usaha kecil kemungkinan belum semuanya terdata.";
  }
  if (/Few businesses of any kind are mapped here/i.test(reason)) {
    return "Masih sedikit usaha yang terdata di peta area ini — usaha kecil kemungkinan banyak yang belum tercatat.";
  }
  // Per business type: how complete the open maps are for this trade in the whole region.
  let m = reason.match(/^Only ([\d,]+) (.+?) businesses are mapped in the whole region, too few to trust a gap\.$/i);
  if (m) {
    return `Baru ${m[1].replace(/,/g, ".")} usaha ${localBizShortWord(m[2])} yang tercatat di seluruh wilayah, terlalu sedikit untuk memastikan ada ruang.`;
  }
  m = reason.match(/^([\d,]+) (.+?) businesses are mapped in the whole region, and how many are missing cannot be measured/i);
  if (m) {
    return `${m[1].replace(/,/g, ".")} usaha ${localBizShortWord(m[2])} tercatat di seluruh wilayah, tapi jumlah yang belum tercatat tidak bisa diukur. Hitung pesaing langsung di lapangan.`;
  }
  m = reason.match(/^Only about (\d+)% of (.+?) businesses here are estimated to be mapped/i);
  if (m) {
    return `Diperkirakan baru sekitar ${m[1]}% usaha ${localBizShortWord(m[2])} di wilayah ini yang tercatat. Hitung pesaing langsung di lapangan.`;
  }
  m = reason.match(/^About (\d+)% of (.+?) businesses here are estimated to be mapped/i);
  if (m) {
    return `Diperkirakan sekitar ${m[1]}% usaha ${localBizShortWord(m[2])} di wilayah ini sudah tercatat, dan area ini terpetakan dengan baik.`;
  }
  m = reason.match(/^([\d,]+) of the ([\d,]+) (.+?) businesses in the official (\d{4}) register are mapped \((\d+)%\)/i);
  if (m) {
    return `Baru ${m[1].replace(/,/g, ".")} dari ${m[2].replace(/,/g, ".")} ${localBizShortWord(m[3])} di data resmi ${m[4]} yang ada di peta (${m[5]}%). Hitung pesaing langsung di lapangan.`;
  }
  if (/Business mapping here is moderate/i.test(reason)) {
    return "Pemetaan usaha di area ini cukup memadai; sebagian usaha kecil mungkin belum tercatat.";
  }
  if (/Business mapping here is dense compared with the reference city/i.test(reason)) {
    return "Pemetaan usaha di area ini sangat lengkap dibandingkan kota acuan.";
  }
  return reason;
}

export function localizeFitReason(reason: string, locale: Locale): string {
  if (locale !== "id") return reason;

  let m = reason.match(/^Typical start-up capital starts at (.+?) — above your budget\.$/i);
  if (m) return `Modal awal umumnya mulai ${localizeMoney(m[1])}, di atas modal yang kamu masukkan.`;

  if (/^Fits your budget, but uses most of it/i.test(reason)) {
    return "Masuk ke modalmu, tetapi memakai sebagian besar dana — sisa cadangan tipis.";
  }
  if (/^Start-up capital fits your budget\.$/i.test(reason)) {
    return "Modal awal sesuai dengan anggaranmu.";
  }
  if (/Requires a licensed pharmacist in charge — your health background helps/i.test(reason)) {
    return "Wajib ada Apoteker Penanggung Jawab berizin — latar belakang kesehatanmu membantu, tetapi izin tetap wajib.";
  }
  if (/Requires a licensed pharmacist in charge — you would need to hire one/i.test(reason)) {
    return "Wajib ada Apoteker Penanggung Jawab berizin — kamu perlu merekrut apoteker.";
  }
  m = reason.match(/^Matches your (.+?) background\.$/i);
  if (m) {
    const skillId = SKILL_LABEL_TO_ID[m[1].toLowerCase()];
    const label = skillId ? SKILL_LABELS[skillId].id.toLowerCase() : m[1];
    return `Cocok dengan pengalamanmu di bidang ${label}.`;
  }
  m = reason.match(/^Needs (.+?) skills — plan for training or a skilled hire\.$/i);
  if (m) {
    const skillId = SKILL_LABEL_TO_ID[m[1].toLowerCase()];
    const label = skillId ? SKILL_LABELS[skillId].id.toLowerCase() : m[1];
    return `Membutuhkan keahlian ${label} — siapkan pelatihan atau rekrut tenaga terampil.`;
  }
  if (/^Needs no particular trade skill/i.test(reason)) {
    return "Tidak memerlukan keahlian khusus — daftar keahlianmu bukan syarat utama di sini.";
  }
  if (/^Needs hands-on, full-time running/i.test(reason)) {
    return "Butuh pengelolaan langsung penuh waktu — kurang cocok untuk pemilik pasif.";
  }
  if (/^Needs a few hours a day — passive only with a trusted operator/i.test(reason)) {
    return "Butuh beberapa jam per hari — bisa pasif hanya jika ada pengelola tepercaya.";
  }
  if (/^Runs full-time — workable part-time only with staff/i.test(reason)) {
    return "Beroperasi penuh waktu — bisa paruh waktu hanya jika dibantu staf.";
  }
  m = reason.match(/^Works with a (.+?) schedule\.$/i);
  if (m) {
    const t = m[1].toLowerCase();
    const tId = t.includes("full") ? "penuh waktu" : t.includes("part") ? "paruh waktu" : "pasif";
    return `Cocok dengan ketersediaan waktu ${tId}.`;
  }
  m = reason.match(/^Uses the (.+?) you already have\.$/i);
  if (m) {
    const a = m[1] === "premises" ? "tempat usaha" : m[1] === "a motorbike" ? "motor" : m[1] === "a car" ? "mobil" : m[1];
    return `Memanfaatkan ${a} yang sudah kamu miliki.`;
  }
  m = reason.match(/^Usually needs (.+?) of your own/i);
  if (m) {
    const a = m[1] === "premises" ? "tempat usaha" : m[1] === "a motorbike" ? "motor" : m[1] === "a car" ? "mobil" : m[1];
    return `Umumnya memerlukan ${a} sendiri — siapkan anggaran beli atau sewa.`;
  }
  if (/^Earnings swing more than a low-risk profile usually accepts/i.test(reason)) {
    return "Fluktuasi pendapatan cenderung lebih tinggi dari profil risiko rendah.";
  }
  if (/^Slightly riskier than your stated tolerance/i.test(reason)) {
    return "Sedikit lebih berisiko daripada toleransi risiko yang kamu pilih.";
  }
  if (/^Add your profile for a personal fit check/i.test(reason)) {
    return "Lengkapi profilmu untuk cek kecocokan personal.";
  }
  if (/^You own your premises/i.test(reason)) {
    return "Kamu punya tempat sendiri, jadi semua hitungan memakai sewa Rp0.";
  }
  m = reason.match(/^Paying you (.+?) a month on top of costs needs about (\d+) customers a day/i);
  if (m) {
    return `Untuk meraih penghasilan ${localizeMoney(m[1])}/bulan di luar biaya, butuh sekitar ${m[2]} pelanggan/hari pada asumsi bawaan.`;
  }
  return reason;
}

export function localizeRiskText(risk: string, locale: Locale): string {
  if (locale !== "id") return risk;

  let m = risk.match(/^Service desert lead: ([\d,]+) residents within (\d+) m with 0 mapped (.+?) providers\.(.*)$/i);
  if (m) {
    let tail = m[4] ?? "";
    tail = tail.replace(/Nearest mapped one is ~([\d.]+) km away\./i, "Terdekat yang tercatat sekitar $1 km.");
    tail = tail.replace(/Nearest mapped one is ~(\d+) m away\./i, "Terdekat yang tercatat sekitar $1 m.");
    tail = tail.replace(/Walk the area to verify informal shops\./i, "Susuri area untuk mengecek usaha rumahan.");
    return idNumberStyle(`Zona kosong layanan: ${m[1]} warga dalam radius ${m[2]} m dengan 0 ${localBizShortWord(m[3])} tercatat di peta (belum diverifikasi).${tail}`);
  }
  m = risk.match(/^Limited data for (.+?): treat this as an indication, not a recommendation\.\s*(.*)$/i);
  if (m) {
    const tail = m[2] ? ` ${localizeReadinessReason(m[2], locale)}` : "";
    return `Data untuk ${m[1]} masih terbatas: jadikan hasil ini petunjuk awal untuk dicek di lapangan, bukan rekomendasi final.${tail}`;
  }
  m = risk.match(/^No residents are mapped within (\d+) m \(industrial or non-residential area\)/i);
  if (m) {
    return `Tidak ada penduduk tercatat dalam radius ${m[1]} m (kawasan industri/non-hunian): pelanggan harus berasal dari pekerja atau lalu-lalang, sehingga rasio terhadap penduduk tidak berlaku.`;
  }
  m = risk.match(/^Shares its catchment with (\d+) existing (.+?) business(?:es)? within (\d+) m\.$/i);
  if (m) {
    return `Berbagi jangkauan dengan ${m[1]} usaha ${localBizShortWord(m[2])} yang sudah ada dalam radius ${m[3]} m.`;
  }
  m = risk.match(/^No (.+?) mapped within (\d+) m\. Open data under-counts small businesses/i);
  if (m) {
    return `Belum ada ${localBizShortWord(m[1])} tercatat dalam radius ${m[2]} m. Data terbuka sering melewatkan usaha kecil — survei langsung lokasi sebelum memutuskan.`;
  }
  m = risk.match(/^(\d+) minimarket chains?.* within (\d+) m/i);
  if (m) {
    return `Ada ${m[1]} jaringan minimarket (Indomaret, Alfamart, dll.) dalam radius ${m[2]} m yang bersaing di harga dan jam buka.`;
  }
  m = risk.match(/^(\d+) fast-food chains? within (\d+) m/i);
  if (m) {
    return `Ada ${m[1]} jaringan restoran cepat saji dalam radius ${m[2]} m yang menyasar pelanggan makan siang serupa.`;
  }
  m = risk.match(/^(\d+) drugstores?.* within (\d+) m/i);
  if (m) {
    return `Ada ${m[1]} toko obat dalam radius ${m[2]} m yang menjual obat bebas dengan harga lebih murah.`;
  }
  m = risk.match(/^(\d+) home-improvement chains?.* within (\d+) m/i);
  if (m) {
    return `Ada ${m[1]} jaringan toko bangunan modern (Mitra10, Depo Bangunan, dll.) dalam radius ${m[2]} m yang bersaing di variasi & harga grosir.`;
  }
  if (/^Demand follows the academic calendar/i.test(reasonOrText(risk))) {
    return "Permintaan mengikuti kalender akademik — bersiap menghadapi pekan lebih sepi saat libur semester.";
  }
  m = risk.match(/^The maths assumes no rent because you own your premises.*add about (.+?) a month\.$/i);
  if (m) {
    return `Hitungan ini memakai sewa Rp0 karena kamu punya tempat sendiri, padahal titik ini bukan di pin tempatmu. Kalau harus menyewa di sini, biayanya bertambah sekitar ${localizeMoney(m[1])} per bulan.`;
  }
  m = risk.match(/^Rent near (.+?) often runs above the default assumption/i);
  if (m) {
    return `Harga sewa di dekat ${m[1]} sering lebih tinggi dari perkiraan bawaan — sesuaikan penggeser sewa.`;
  }
  if (/^Data confidence is low here/i.test(risk)) {
    return "Data di sini tipis: anggap hasil ini petunjuk awal untuk dicek, bukan kepastian.";
  }
  if (/^Herd effect:/i.test(risk)) {
    return "Efek ikut-ikutan: kalau banyak orang membuka usaha yang sama di sini, tempat ini cepat padat dan UMKM sekitar ikut kena.";
  }
  return risk;
}

function reasonOrText(s: string): string {
  return s;
}

/**
 * Backend app/engine.py BUSY_AREA_FACTOR: landmark kinds a business has no stated link to (hotels for a tutoring
 * centre), merged into one factor because they mark a busy central area rather than customers.
 */
export const BUSY_AREA_FACTOR = "Busy area nearby";

const FACTOR_NAME_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Residents within (.+)$/i, (m) => `Warga dalam radius ${m[1]}`],
  [/^Students & renters in catchment$/i, () => "Mahasiswa & penghuni kos di jangkauan"],
  [/^Residents aged 15[–-]24$/i, () => "Warga usia 15–24 tahun"],
  [/^Residents aged 60\+$/i, () => "Warga usia 60+ tahun"],
  [/^Children under five$/i, () => "Anak balita (di bawah 5 tahun)"],
  [/^Male residents$/i, () => "Penduduk laki-laki"],
  [/^Buildings within (.+)$/i, (m) => `Bangunan dalam radius ${m[1]}`],
  [/^Average building size \(wealth proxy\)$/i, () => "Rata-rata luas bangunan (proksi daya beli)"],
  [/^Main roads within (.+)$/i, (m) => `Jalan utama dalam radius ${m[1]}`],
  [/^Local streets within (.+)$/i, (m) => `Jalan lokal dalam radius ${m[1]}`],
  [/^Industrial land nearby$/i, () => "Kawasan industri sekitar"],
  [/^Other businesses within (.+)$/i, (m) => `Usaha lain dalam radius ${m[1]}`],
  [/^Campuses within (.+)$/i, (m) => `Kampus dalam radius ${m[1]}`],
  [/^Schools within (.+)$/i, (m) => `Sekolah dalam radius ${m[1]}`],
  [/^Hospitals within (.+)$/i, (m) => `Rumah sakit dalam radius ${m[1]}`],
  [/^Clinics within (.+)$/i, (m) => `Klinik dalam radius ${m[1]}`],
  [/^Markets within (.+)$/i, (m) => `Pasar dalam radius ${m[1]}`],
  [/^Malls within (.+)$/i, (m) => `Mal dalam radius ${m[1]}`],
  [/^Office clusters? within (.+)$/i, (m) => `Perkantoran dalam radius ${m[1]}`],
  [/^Offices within (.+)$/i, (m) => `Perkantoran dalam radius ${m[1]}`],
  [/^Stations and terminals within (.+)$/i, (m) => `Stasiun & terminal dalam radius ${m[1]}`],
  [/^Transit hubs? within (.+)$/i, (m) => `Simpul transportasi dalam radius ${m[1]}`],
  [/^Hotels within (.+)$/i, (m) => `Hotel dalam radius ${m[1]}`],
  [/^Puskesmas within (.+)$/i, (m) => `Puskesmas dalam radius ${m[1]}`],
  [/^Minimarket chains within (.+)$/i, (m) => `Minimarket modern dalam radius ${m[1]}`],
  [/^Fast-food chains within (.+)$/i, (m) => `Restoran cepat saji dalam radius ${m[1]}`],
  [/^Drugstores within (.+)$/i, (m) => `Toko obat dalam radius ${m[1]}`],
  [/^Busy area nearby$/i, () => "Kawasan ramai di sekitar"],
];

const FACTOR_VALUE_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^([\d,]+)\s+residents$/i, (m) => `${m[1]} warga`],
  [/^(\d+)%\s+of residents$/i, (m) => `${m[1]}% dari warga`],
  [/^([\d,]+)\s+buildings$/i, (m) => `${m[1]} bangunan`],
  [/^(\d+)\s+m² average$/i, (m) => `rata-rata ${m[1]} m²`],
  [/^([\d.]+)\s+km of main road$/i, (m) => `${m[1]} km jalan utama`],
  [/^([\d.]+)\s+km of streets$/i, (m) => `${m[1]} km jalan lokal`],
  [/^(\d+)\s+industrial cells?$/i, (m) => `${m[1]} blok industri`],
  [/^([\d,]+)\s+mapped businesses$/i, (m) => `${m[1]} usaha tercatat`],
  [/^(\d+)\s+within (\d+) m$/i, (m) => `${m[1]} dalam ${m[2]} m`],
  [/^(\d+)\s+campus(?:es)?$/i, (m) => `${m[1]} kampus`],
  [/^(\d+)\s+schools?$/i, (m) => `${m[1]} sekolah`],
  [/^(\d+)\s+hospitals?$/i, (m) => `${m[1]} rumah sakit`],
  [/^(\d+)\s+clinics?$/i, (m) => `${m[1]} klinik`],
  [/^(\d+)\s+markets?$/i, (m) => `${m[1]} pasar`],
  [/^(\d+)\s+malls?$/i, (m) => `${m[1]} mal`],
  [/^(\d+)\s+office clusters?$/i, (m) => `${m[1]} klaster kantor`],
  [/^(\d+)\s+offices?$/i, (m) => `${m[1]} kantor`],
  [/^(\d+)\s+stations?$/i, (m) => `${m[1]} stasiun`],
  [/^(\d+)\s+transit hubs?$/i, (m) => `${m[1]} simpul transit`],
  [/^(\d+)\s+hotels?$/i, (m) => `${m[1]} hotel`],
];

export function localizeFactor(
  factor: string,
  valueLabel: string,
  locale: Locale,
): { factor: string; valueLabel: string } {
  if (locale !== "id") return { factor, valueLabel };
  let fOut = factor;
  for (const [re, fn] of FACTOR_NAME_PATTERNS) {
    const m = factor.match(re);
    if (m) {
      fOut = fn(m);
      break;
    }
  }
  // A merged factor lists several counts: "48 hotels · 3 campuses · 9 clinics".
  const vOut = valueLabel
    .split(" · ")
    .map((part) => {
      for (const [re, fn] of FACTOR_VALUE_PATTERNS) {
        const m = part.match(re);
        if (m) return fn(m);
      }
      return part;
    })
    .join(" · ");
  // Backend counts are English-style ("15,406", "67.2 km"): Indonesian swaps the separators.
  return { factor: idNumberStyle(fOut), valueLabel: idNumberStyle(vOut) };
}

export function localizeAvoidNote(note: string, locale: Locale): string {
  if (locale !== "id") return note;
  let out = note;
  const main = out.match(/^(\d+) already operate where similar areas support about ([\d.]+)\.(.*)$/i);
  if (main) {
    let tail = main[3] ?? "";
    const twin = tail.match(/^\s*A different spot from #(\d+) in (.+?), ([\d.]+) km away\.$/i);
    if (twin) {
      tail = ` Titik berbeda dari #${twin[1]} di ${twin[2]}, berjarak ${idNumberStyle(twin[3])} km.`;
    }
    // "~0.0" is a rounding artefact; what it says is that similar areas have practically none.
    const typical = Number(main[2]) < 0.1 ? "hampir tidak punya" : `cuma punya ~${idNumberStyle(main[2])}`;
    out = `Sudah ada ${main[1]} usaha beroperasi, padahal area mirip rata-rata ${typical}.${tail}`;
  }
  return out;
}

export function localizeRankingNote(note: string, basis: RankingBasis | undefined, locale: Locale): string {
  if (locale !== "id") return note;
  if (basis === "conservative") {
    return "Karena kamu pilih risiko rendah, pembandingnya seperempat area mirip yang paling sepi, dan area dengan data tipis tidak ditampilkan.";
  }
  if (basis === "median") {
    return "Dengan risiko seimbang, pembandingnya nilai tengah dari 12 area mirip, supaya satu area yang ekstrem tidak mengubah hasil.";
  }
  if (basis === "mean") {
    return "Dibandingkan dengan rata-rata 12 area paling mirip (standar Expected).";
  }
  return note;
}

/** Rupiah amount written as `IDR 25M`, `IDR 1.5B`, `IDR 18,000` or `Rp25 juta`; null when there is none. */
export function idrInText(text: string): number | null {
  const en = text.match(/IDR\s*([\d.,]+)\s*([MB])?/i);
  if (en) {
    const value = Number(en[1].replace(/,/g, ""));
    if (!Number.isFinite(value)) return null;
    const unit = en[2]?.toUpperCase();
    return value * (unit === "B" ? 1e9 : unit === "M" ? 1e6 : 1);
  }
  const id = text.match(/Rp\s*([\d.,]+)\s*(juta|miliar)?/i);
  if (id) {
    const value = Number(id[2] ? id[1].replace(/\./g, "").replace(",", ".") : id[1].replace(/\./g, ""));
    if (!Number.isFinite(value)) return null;
    const unit = id[2]?.toLowerCase();
    return value * (unit === "miliar" ? 1e9 : unit === "juta" ? 1e6 : 1);
  }
  return null;
}

export function localizeEmptyText(text: string, locale: Locale): string {
  if (locale !== "id") return text;
  const m = text.match(/^That point is outside the (.+?) pilot grid/i);
  if (m) return `Titik tersebut berada di luar wilayah peta ${m[1]} (atau tidak ada bangunan), sehingga belum ada data skornya.`;
  if (/^Click a point inside the city boundary/i.test(text)) return "Klik titik di dalam batas kota.";
  if (/^Use [“"]Jump to area[”"]/i.test(text)) return "Gunakan pencarian area untuk langsung melompat ke kelurahan/kecamatan.";
  const filtered = text.match(/^Your (\w+) risk setting filtered everything out around (.+?): .*?(\d+) business types do have fewer/i);
  if (filtered) {
    const risk = filtered[1].toLowerCase() === "low" ? "Main aman" : "Seimbang";
    return `Semua tersaring oleh pilihan risiko “${risk}” di sekitar ${filtered[2]}: yang lolos hanya usaha yang bahkan di area mirip paling sepi pun jumlahnya lebih banyak. Tanpa saringan itu, ada ${filtered[3]} jenis usaha yang pesaingnya di sini lebih sedikit dari rata-rata area mirip.`;
  }
  if (/^Clear the risk choice or set it to High/i.test(text)) {
    return "Kosongkan pilihan risiko (atau pilih yang paling berani) untuk melihatnya, lalu hitung pesaing langsung di lapangan karena data di sini belum pasti.";
  }
  const full = text.match(/^Every business type we track is already at or above what similar areas support around (.+?)\.$/i);
  if (full) return `Di sekitar ${full[1]}, semua jenis usaha yang kami pantau sudah sebanyak atau lebih banyak daripada di area mirip.`;
  if (/^Try a point a few blocks away/i.test(text)) return "Coba titik beberapa blok dari sini: hasilnya bisa cepat berubah antarblok.";
  if (/^Switch to Recommend mode/i.test(text)) return "Pakai “Cari ide usaha” untuk menemukan peluang terdekat.";
  if (/^No populated zero-supply service desert/i.test(text)) return "Belum ada permukiman ramai tanpa layanan ini yang cocok dengan filtermu.";
  if (/^Try 'All essential services'/i.test(text)) return "Coba “Semua layanan esensial”, bukan satu jenis saja.";
  if (/^Use 'Find ideas' to see spots/i.test(text)) return "Pakai “Cari ide usaha” untuk melihat titik yang pesaingnya sedikit, bukan nol.";
  if (/^Widen or remove your distance-from-home pin/i.test(text)) return "Perlebar jarak atau hapus pin rumah.";
  if (/No business types fit/i.test(text)) return "Belum ada kategori usaha yang sesuai dengan modal dan filter yang dipilih.";
  if (/No neighborhoods met/i.test(text) || /No areas met/i.test(text)) {
    return "Belum ada area yang memenuhi semua filter yang diterapkan.";
  }
  const noType = text.match(/^No tracked business type starts at (.+?) or less/i);
  if (noType) {
    const amount = idrInText(noType[1]);
    return `Belum ada jenis usaha yang bisa dimulai dengan modal ${amount === null ? noType[1] : formatIdr(amount)} atau kurang.`;
  }
  const raise = text.match(/^Raise the budget to at least (.+?) — the lowest entry point \((.+)\)/i);
  if (raise) {
    const amount = idrInText(raise[1]);
    return `Naikkan modal ke minimal ${amount === null ? raise[1] : formatIdr(amount)}, modal awal termurah (${localBizShortWord(raise[2])}).`;
  }
  if (/Try increasing your budget/i.test(text) || /Raise the budget/i.test(text)) {
    return "Coba naikkan batas modal awal atau lihat usaha dengan modal lebih kecil.";
  }
  if (/^No area passed the feasibility/i.test(text)) {
    return "Belum ada area yang lolos saringan permintaan, ruang usaha, dan jarak.";
  }
  if (/^Try another business type/i.test(text)) {
    return "Coba jenis usaha lain: usaha ini belum punya ruang di area dengan permintaan tinggi.";
  }
  if (/^Low risk tolerance keeps only/i.test(text)) {
    return "Toleransi risiko rendah hanya menyisakan area yang paling aman datanya. Ubah risiko ke Sedang untuk melihat lebih banyak.";
  }
  if (/^Loosen a filter/i.test(text)) return "Longgarkan salah satu filter lalu jalankan lagi.";
  const near = text.match(/^Drop the condition to be near a (\w+)/i);
  if (near) return `Hapus syarat dekat ${NEAR_KIND_ID[near[1]] ?? near[1]}, atau cari di seluruh kota.`;
  if (/Increase the max distance/i.test(text) || /Widen the distance/i.test(text) || /Expand the radius/i.test(text)) {
    return "Perlebar jarak tempuh maksimal atau hapus pin rumah untuk memindai seluruh kota.";
  }
  if (/Switch risk tolerance/i.test(text) || /Try balanced risk/i.test(text)) {
    return "Coba ubah toleransi risiko ke Seimbang untuk melihat lebih banyak kandidat.";
  }
  return text;
}

export function localizeChecklistItem(task: SurveyChecklistItem, locale: Locale): SurveyChecklistItem {
  if (locale !== "id") return task;
  let title = task.title;
  let detail = task.detail;

  if (task.id === "verify-mapped-rivals") {
    const tm = title.match(/^Verify (\d+) mapped (.+?) business(?:es)? within (\d+) m$/i);
    if (tm) title = `Cek ${tm[1]} ${localBizShortWord(tm[2])} yang tercatat di peta (radius ${tm[3]} m)`;
    const dm = detail.match(/^Nearest mapped is (.+?) \(~(\d+) m\)\./i);
    if (dm) detail = `Terdekat yang tercatat: ${dm[1]} (~${dm[2]} m). Tandai jika ada yang sudah tutup permanen.`;
  } else if (task.id === "count-unmapped-rivals") {
    const tm = title.match(/^Count unmapped or home-based (.+?) shops within (\d+) m$/i);
    if (tm) title = `Hitung ${localBizShortWord(tm[1])} rumahan / belum di peta (radius ${tm[2]} m)`;
    if (/Open maps often miss/i.test(detail)) {
      detail = "Peta terbuka sering melewatkan usaha rumahan dan kios gang. Susuri jalan sekitar lalu masukkan jumlahnya di atas.";
    }
  } else if (task.id === "check-campus-seasonality") {
    const tm = title.match(/^Check weekday vs\. break-period traffic near (.+)$/i);
    if (tm) title = `Cek keramaian hari kuliah vs libur semester di dekat ${tm[1]}`;
    if (/Student-driven demand dips/i.test(detail)) {
      detail = "Permintaan berbasis mahasiswa menurun saat libur semester; pastikan warga sekitar tetap menjaga arus pelanggan.";
    }
  } else if (task.id === "check-anchor-hours") {
    const tm = title.match(/^Observe peak vs\. off-peak hours around (.+)$/i);
    if (tm) title = `Amati jam ramai vs sepi di sekitar ${tm[1]}`;
    if (/Check 20 minutes/i.test(detail)) {
      detail = "Amati 20 menit arus pejalan kaki dan motor pada jam sibuk hari kerja serta akhir pekan.";
    }
  } else if (task.id === "check-passing-traffic") {
    title = "Ukur arus pekerja dan lalu lintas jalan sekitar";
    const dm = detail.match(/within (\d+) m/i);
    detail = `Tidak ada penduduk tercatat dalam radius ${dm ? dm[1] : "500"} m, sehingga pelanggan mengandalkan pekerja atau lalu-lalang.`;
  } else if (task.id === "check-foot-traffic") {
    const tm = title.match(/^Observe street traffic and visibility in (.+)$/i);
    if (tm) title = `Amati arus lalu lintas dan visibilitas jalan di ${tm[1]}`;
    if (/Check road width/i.test(detail)) {
      detail = "Periksa lebar jalan, lahan parkir motor, dan keramaian pagi/sore di sepanjang jalan target.";
    }
  } else if (task.id === "verify-actual-rent") {
    const tm = title.match(/model assumes (.+?)\)$/i);
    title = `Tanya 2–3 pemilik kios/ruko untuk harga sewa asli per bulan (asumsi kami ${tm ? localizeMoney(tm[1]) : "bawaan"})`;
    if (/Confirm deposit terms/i.test(detail)) {
      detail = "Pastikan skema bayar (tahunan vs bulanan), daya listrik/air, serta kebutuhan renovasi.";
    }
  } else if (task.id === "check-own-premises") {
    title = "Pastikan tempatmu siap dipakai untuk usaha ini";
    detail = "Cek daya listrik, air dan saluran pembuangan, parkir motor, serta izin pemilik atau tetangga sekitar.";
  } else if (task.id === "verify-gistaru-zoning") {
    const tm = title.match(/KBLI (\S+)/i);
    title = `Verifikasi zonasi RDTR untuk KBLI ${tm ? tm[1] : ""} di GISTARU`;
    if (/Digital RDTR could not be verified/i.test(detail)) {
      detail = `Peta RDTR digital belum bisa diverifikasi otomatis. Pastikan zonasi perdagangan/campuran sebelum ${/fit-out/i.test(detail) ? "mulai renovasi" : "membayar sewa"}.`;
    }
  } else if (task.id.startsWith("special-req-")) {
    const tm = title.match(/#(\d+)$/);
    title = `Cek persyaratan khusus #${tm ? tm[1] : ""}`;
    detail = localizeSpecialRequirement(detail, locale);
  }

  return { ...task, title, detail };
}

export function localizeCompareCitiesNote(note: string, locale: Locale): string {
  if (locale !== "id") return note;
  if (/Sample mode includes Surabaya only/i.test(note)) {
    return "Mode contoh hanya memuat Surabaya. Sambungkan ke backend live untuk membandingkan Surabaya, Malang, dan Lumajang berdampingan.";
  }
  const lim = note.match(/Regions marked limited_data \((.+?)\) should be read as leads/i);
  const tail = lim
    ? ` Wilayah dengan status data terbatas (${lim[1]}) sebaiknya dibaca sebagai petunjuk awal untuk dicek langsung di lapangan.`
    : "";
  if (/Each city's Expected count is learned within that city alone/i.test(note)) {
    return `Area mirip dicari di dalam kota yang sama, jadi bandingkan “di sini” dan “area mirip” per kota, bukan antar kota.${tail}`;
  }
  return note;
}

export function localizeReadinessReason(reason: string, locale: Locale): string {
  if (locale !== "id") return reason;
  let out = reason;
  out = out.replace(
    /The model does not (?:clearly )?beat population density alone \(lift ([\d.]+)\)\./gi,
    "Model belum jelas mengungguli kepadatan penduduk saja (lift $1).",
  );
  out = out.replace(
    /Only (\d+) of (\d+) business types have enough mapped businesses \((.+?)\)\./gi,
    (_, a: string, b: string, list: string) =>
      `Baru ${a} dari ${b} kategori usaha yang memiliki data peta cukup (${list === "none" ? "belum ada" : list}).`,
  );
  out = out.replace(
    /(\d+%) of cell scores are low-confidence\./gi,
    "$1 skor sel berkeyakinan rendah.",
  );
  out = out.replace(
    /Status set to (.+?) in the region config\./gi,
    "Status diatur ke $1 pada konfigurasi wilayah.",
  );
  return out;
}

/* --------------------------------------------------- Methodology data copy */

const SOURCE_PROVIDES_ID: [RegExp, string][] = [
  [/^Existing businesses and points of interest, including closure dates$/i, "Usaha eksisting dan titik lokasi (POI), termasuk tanggal tutup"],
  [/^Existing businesses and points of interest$/i, "Usaha eksisting dan titik lokasi (POI)"],
  [/^Building footprints$/i, "Tapak bangunan (building footprints)"],
  [/^Businesses, anchors.*basemap$/i, "Usaha, pusat keramaian (kampus, stasiun, pasar, RS), dan peta dasar"],
  [/^Businesses, demand anchors, road network, land use$/i, "Usaha, pusat keramaian, jaringan jalan, dan guna lahan"],
  [/^Gridded population estimates, by age group$/i, "Estimasi populasi berbasis grid menurut kelompok usia"],
  [/^Official city and district totals used to calibrate/i, "Total penduduk resmi kota/kecamatan untuk kalibrasi grid populasi"],
  [/^Regency\/city, kecamatan and desa\/kelurahan boundaries/i, "Batas wilayah kabupaten/kota, kecamatan, dan desa/kelurahan beserta kode BPS"],
  [/^Regency\/city population totals used to calibrate/i, "Total populasi kabupaten/kota untuk kalibrasi grid populasi"],
  [/^30 m population grid with youth, elderly/i, "Grid populasi 30 m dengan lapisan usia muda, lansia, balita, perempuan, dan laki-laki"],
  [/^Population and built-up surface per 3 arc-second/i, "Populasi dan luas lahan terbangun per sel 3 arc-second (2015–2030)"],
  [/^10 m land cover/i, "Tutupan lahan 10 m (lahan pertanian, pepohonan, terbangun, perairan)"],
  [/^Relative wealth estimate per ~2\.4 km/i, "Estimasi tingkat kesejahteraan relatif per titik grid ~2,4 km"],
  [/^Fixed and mobile internet speed/i, "Kecepatan internet kabel dan seluler per tile zoom-16"],
  [/^Business classification codes, licensing risk tier/i, "Kode klasifikasi usaha (KBLI), tingkat risiko izin, dan syarat khusus"],
];

export function localizeSourceProvides(provides: string, locale: Locale): string {
  if (locale !== "id") return provides;
  for (const [re, idText] of SOURCE_PROVIDES_ID) {
    if (re.test(provides.trim())) return idText;
  }
  return provides;
}

export function localizeSourceLicense(license: string, locale: Locale): string {
  if (locale !== "id") return license;
  if (/^Public statistics \(attribution\)$/i.test(license)) return "Statistik publik (atribusi)";
  if (/^Public statistics \(BPS\) via OCHA$/i.test(license)) return "Statistik publik (BPS) via OCHA";
  if (/^Public statistics$/i.test(license)) return "Statistik publik";
  if (/^Government regulation \(public\)$/i.test(license)) return "Regulasi pemerintah (publik)";
  if (/non-commercial; research use only/i.test(license)) {
    return license.replace(/non-commercial; research use only/i, "non-komersial; hanya riset");
  }
  return license;
}

export function localizeHoldoutSeriesLabel(
  key: "model" | "population" | "activity" | "random",
  fallback: string,
  locale: Locale,
): string {
  if (locale !== "id") return fallback;
  if (key === "model") return "Skor Permintaan Citylyst";
  if (key === "population") return "Kepadatan penduduk saja";
  if (key === "activity") return "Kepadatan usaha sekitar saja";
  if (key === "random") return "Acak (random)";
  return fallback;
}

export function localizeHoldoutScope(scope: string, locale: Locale): string {
  if (locale !== "id") return scope;
  const m = scope.match(/^All (\d+) business types, pooled$/i);
  if (m) return `Gabungan semua ${m[1]} kategori usaha`;
  const averaged = scope.match(/^All (\d+) business types, averaged per type$/i);
  if (averaged) return `Rata-rata ${averaged[1]} kategori usaha`;
  return scope;
}

export function localizeHoldoutNote(note: string, locale: Locale): string {
  if (locale !== "id") return note;
  if (/Placeholder curve for layout only/i.test(note)) {
    return "Kurva ilustrasi untuk tata letak saja. Akan digantikan hasil uji holdout nyata dari pipeline live.";
  }
  return note;
}

/** Every `IDR 2.5M` in a backend sentence as `Rp2,5 juta`. */
export function localizeMoney(text: string): string {
  return text.replace(/IDR\s*[\d.,]*\d\s*[MB]?\b/g, (amount) => {
    const value = idrInText(amount);
    return value === null ? amount : formatIdr(value);
  });
}

const RISK_SHORT_ID: Record<string, string> = {
  "low risk": "Risiko rendah",
  "medium-low risk": "Risiko menengah rendah",
  "medium-high risk": "Risiko menengah tinggi",
  "high risk": "Risiko tinggi",
};

/** Whole-sentence patterns of the tool summaries (backend app/agent/tools.py), tried before the word fixes. */
const STEP_SUMMARY_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [
    /^(\d+) peer areas avg ([\d.]+) vs (\d+) actual(?: · (\d+) of (\d+) have more)?$/i,
    (m) => `${m[1]} area mirip rata-rata punya ${m[2]}, di sini ${m[3]}${m[4] ? ` · ${m[4]} dari ${m[5]} punya lebih banyak` : ""}`,
  ],
  [/^None mapped within (\d+) m$/i, (m) => `Tidak ada yang tercatat dalam ${m[1]} m`],
  [/^(\d+) within (\d+) m · nearest (.+) at (\d+) m$/i, (m) => `${m[1]} dalam ${m[2]} m · terdekat ${m[3]} (${m[4]} m)`],
  [
    /^(.+? risk) · RDTR zoning not available$/i,
    (m) => `${RISK_SHORT_ID[m[1].toLowerCase()] ?? m[1]} · zonasi RDTR belum tersedia`,
  ],
  [/^Most saturated: (.+?) · (.+?) \(.*\)$/i, (m) => `Paling padat: ${localizeCategoryName(m[1], "id")} · ${m[2]}`],
  [/^No strongly saturated business type in this area$/i, () => "Tidak ada jenis usaha yang terlalu padat di area ini"],
  [
    /^capital (.+?) · costs (.+?)\/month · break-even (.+?)\/day · payback in (\d+) months needs (\d+)\/day$/i,
    (m) =>
      `modal ${localizeMoney(m[1])} · biaya ${localizeMoney(m[2])}/bulan · impas ${m[3]}/hari · balik modal ${m[4]} bulan butuh ${m[5]}/hari`,
  ],
  [
    /^([\d,]+) residents within (\d+) m(?: · (\d+)% aged 15–24)?( · non-residential area)?$/i,
    (m) => `${m[1]} warga dalam ${m[2]} m${m[3] ? ` · ${m[3]}% usia 15–24` : ""}${m[4] ? " · bukan permukiman" : ""}`,
  ],
  [/^(\d+) existing businesses across (\d+) categories in catchment$/i, (m) => `${m[1]} usaha dari ${m[2]} jenis di sekitar titik`],
  [/^(\d+) business types ranked · top .*$/i, (m) => `${m[1]} jenis usaha diurutkan`],
  [/^(\d+) business types ranked · no open gap at this point$/i, (m) => `${m[1]} jenis usaha diurutkan · tidak ada yang lolos`],
  [
    /^(.+?) \((.+?)\): feasibility (\d+)\/100 · gap .*? \((\d+) existing vs ([\d.]+) expected\)$/i,
    (m) => `${m[1]} (${localizeCategoryName(m[2], "id")}): skor permintaan ${m[3]}/100 · ${m[4]} di sini, area mirip ${m[5]}`,
  ],
  [
    /^(GO|CAUTION|RECONSIDER) · adjusted gap .*? \((\d+) active rivals\) · (\d+) customers\/day$/i,
    (m) =>
      `${{ go: "Layak lanjut", caution: "Hati-hati", reconsider: "Pertimbangkan ulang" }[m[1].toLowerCase()]} · ${m[2]} pesaing aktif · ${m[3]} pelanggan/hari`,
  ],
  [/^(\d+) open business options at (.+?) · top: (.+?) \(.*\)$/i, (m) => `${m[1]} pilihan usaha di ${m[2]} · teratas: ${localizeCategoryName(m[3], "id")}`],
  [/^(.+?) gap \S+ vs (.+?) gap \S+ · larger gap in (.+)$/i, (m) => `${m[1]} dibanding ${m[2]} · lebih longgar di ${m[3]}`],
  [
    /^(\d+) populated service-desert zones found · top: (.+?) \(([\d,]+) residents, 0 mapped\)$/i,
    (m) => `${m[1]} permukiman tanpa layanan tercatat · teratas: ${m[2]} (${m[3]} warga)`,
  ],
];

const SIGNED_GAP = / · top (?:median gap|low-end gap|gap) [+−-]?[\d.]+/i;

export function localizeStepSummary(summary: string | undefined, locale: Locale): string {
  // The signed gap is an engine detail; no screen shows it, in either language.
  if (!summary || locale !== "id") return (summary ?? "").replace(SIGNED_GAP, "");
  for (const [pattern, write] of STEP_SUMMARY_PATTERNS) {
    const match = summary.match(pattern);
    if (match) return idNumberStyle(write(match));
  }
  let out = localizeMoney(summary);
  // The backend writes its catalogue names, "Motorcycle workshop"; the cards say "Bengkel motor".
  for (const { en, id } of Object.values(BUSINESS_LABELS)) out = out.replaceAll(en, id);
  // Before the generic "within N km" below, which would turn it into "radius 1 km of a campus".
  out = out.replace(/within 1 km of a (\w+)/i, (_, kind: string) => `≤1 km dari ${NEAR_KIND_ID[kind] ?? kind}`);
  out = out.replace(/(\d[\d,]*) hexagons? · (\d[\d,]*) residents/i, "$1 heksagon · $2 warga");
  out = out.replace(/(\d[\d,]*) cell × business pairs scored/i, "$1 pasangan blok × usaha dihitung");
  out = out.replace(/(\d[\d,]*) cell × service pairs checked · no zero-supply desert matched filters/i, "$1 pasangan blok × layanan dicek · tidak ada yang cocok");
  out = out.replace(SIGNED_GAP, "");
  out = out.replace(/· nothing passed the filters/i, "· tidak ada yang lolos filter");
  out = out.replace(/nothing affordable/gi, "belum ada yang terjangkau");
  out = out.replace(/(\d[\d,]*) cells? scored/i, "$1 blok dihitung");
  out = out.replace(/(\d+) open leads?/i, "$1 peluang terbuka");
  out = out.replace(/(\d+) crowded spots?/i, "$1 titik padat");
  out = out.replace(/(\d+) similar areas?/i, "$1 area pembanding");
  out = out.replace(/(\d+) nearby competitors?/i, "$1 pesaing sekitar");
  out = out.replace(/(\d+) competitors? within/i, "$1 pesaing dalam");
  out = out.replace(/(\d+) customers\/day/i, "$1 pelanggan/hari");
  out = out.replace(/of ([\d,]+) residents/i, "dari $1 warga");
  out = out.replace(/no residents mapped within (\d+) m \(workers or passing trade only\)/i, "tidak ada warga tercatat dalam $1 m (hanya pekerja atau lalu-lalang)");
  out = out.replace(/ index (\d+)/gi, " indeks $1");
  out = out.replace(/within (\d+) m/gi, "radius $1 m");
  out = out.replace(/within (\d+) km/gi, "radius $1 km");
  out = out.replace(/No demand anchors/i, "Tidak ada pusat keramaian");
  out = out.replace(/(\d+) (campus|campuses|schools?|hospitals?|clinics?|puskesmas|markets?|malls?|offices?|stations?|hotels?|attractions?)\b/gi, (_, n: string, kind: string) => {
    const one = kind.toLowerCase().replace(/^campuses$/, "campus").replace(/^(school|hospital|clinic|market|mall|office|station|hotel|attraction)s$/, "$1");
    return `${n} ${localizeAnchorType(one, "id")}`;
  });
  out = out.replace(/(\d[\d,]*) H3 cells · (\d+) open data layers/i, "$1 sel H3 · $2 lapisan data terbuka");
  out = out.replace(/ · limited data/i, " · data terbatas");
  return idNumberStyle(out);
}

/**
 * Backend text is English, so its numbers are too: `1,090` and `11.6`. In Indonesian they read `1.090` and
 * `11,6`. Only grouped thousands and decimals change; plain integers and ids stay as they are.
 */
/** The backend's English names of the "dekat <kind>" condition, in Indonesian. */
const NEAR_KIND_ID: Record<string, string> = {
  campus: "kampus",
  school: "sekolah",
  market: "pasar",
  mall: "mal",
  office: "perkantoran",
  station: "stasiun / terminal",
  hospital: "rumah sakit",
};

export function idNumberStyle(text: string): string {
  return text.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+/g, (num) =>
    num.replace(/[,.]/g, (sep) => (sep === "," ? "." : ",")),
  );
}
