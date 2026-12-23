"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BlueprintFrame, HumanUnderline, MonoLabel, buttonClass, cx } from "@/components/blueprint/primitives";
import { HeroEntry, HeroMapFrame, ModeLink, TransparencyStrip } from "@/components/landing/HeroEntry";
import { AttributionBar } from "@/components/layout/AttributionBar";
import { TopNav } from "@/components/layout/TopNav";
import { useI18n } from "@/lib/useI18n";

const STORY_EN: { step: string; title: string; body: string; log: string }[] = [
  {
    step: "01",
    title: "He asks a simple question",
    body: "Mr. A is 35, was laid off last month, and has Rp50 million in severance. He wants to open a small business in his city, but has no idea what people actually still need.",
    log: "“Rp50M in Surabaya — what should I open?”",
  },
  {
    step: "02",
    title: "The advisor checks real local data",
    body: "It checks nearby residents, existing competitors across 16 MSME categories, similar neighborhoods, and Indonesian permit rules. Every step appears live so you can inspect the numbers yourself.",
    log: "Local demand → Similar neighborhoods → Permits & costs",
  },
  {
    step: "03",
    title: "He gets a clear plan, not a guess",
    body: "A ranked shortlist showing local demand, rivals compared with similar areas, realistic risks, permit steps, 3-scenario stress tests, and how many daily customers he needs to break even — all editable and printable.",
    log: "Demand · Rivals · Stress test · Launch PDF",
  },
];

const STORY_ID: { step: string; title: string; body: string; log: string }[] = [
  {
    step: "01",
    title: "Ia mulai dari pertanyaan sederhana",
    body: "Pak A berusia 35 tahun, baru terkena PHK bulan lalu, dan punya pesangon Rp50 juta. Ia ingin membuka usaha kecil di kotanya, tetapi belum tahu kebutuhan warga yang masih kosong.",
    log: "“Rp50 juta di Surabaya — usaha apa yang cocok?”",
  },
  {
    step: "02",
    title: "Penasihat AI mengecek data lokal nyata",
    body: "Sistem memeriksa jumlah warga sekitar, kompetitor eksisting di 16 kategori UMKM, lingkungan pembanding di seluruh kota, serta aturan izin OSS-RBA. Setiap langkah tampil transparan.",
    log: "Permintaan lokal → Area pembanding → Izin & biaya",
  },
  {
    step: "03",
    title: "Ia dapat rencana nyata, bukan tebakan",
    body: "Daftar peluang terurut lengkap dengan skor permintaan, jumlah pesaing dibanding area mirip, risiko, uji 3 skenario, alokasi modal, survei lapangan, hingga cetak Blueprint Peluncuran 30 Hari.",
    log: "Permintaan · Pesaing · Uji skenario · Blueprint PDF",
  },
];

const DIFFERENCES_EN: { title: string; body: string }[] = [
  {
    title: "Two scores, always shown apart",
    body: "Local demand asks whether a business can survive in an area. The rival count, compared with similar areas, asks whether there is still room. An empty street is not an opportunity unless both agree, and the ranking shows how much each one counted.",
  },
  {
    title: "Compared against real neighborhoods",
    body: "Every area is benchmarked against a dozen similar neighborhoods. “Similar areas have five laundries; this one has one” is a claim you can check on the map.",
  },
  {
    title: "Shows what is already crowded",
    body: "The same data that finds openings also flags oversaturated areas, listed separately so nobody opens the fortieth café on the same street.",
  },
  {
    title: "Honest about what it cannot see",
    body: "Public maps miss some home-based shops, zoning maps are incomplete in places, and population figures are estimates. Every result shows its data confidence, sources, and field-check recalibration.",
  },
];

const DIFFERENCES_ID: { title: string; body: string }[] = [
  {
    title: "Dua skor, selalu ditampilkan terpisah",
    body: "Permintaan lokal menilai apakah usaha bisa hidup di suatu blok. Jumlah pesaing dibanding area mirip menilai apakah tempatnya masih longgar. Jalan yang kosong bukan peluang jika permintaannya tidak ada, dan peringkatnya menunjukkan bobot masing-masing.",
  },
  {
    title: "Dibandingkan dengan lingkungan nyata",
    body: "Setiap blok dibandingkan dengan 12 lingkungan paling mirip di kota yang sama. Klaim seperti “area mirip punya lima laundry; di sini baru satu” bisa langsung kamu cek di peta.",
  },
  {
    title: "Menunjukkan area yang sudah padat",
    body: "Data yang sama juga menandai titik yang sudah jenuh dan menampilkannya terpisah agar tidak ada yang membuka kafe ke-40 di jalan yang sama.",
  },
  {
    title: "Jujur soal keterbatasan data",
    body: "Peta publik bisa melewatkan usaha rumahan dan peta zonasi RDTR perlu dicek langsung. Setiap hasil menampilkan tingkat keyakinan data, sumber, serta fitur Cek Lapangan untuk hitung ulang.",
  },
];

export default function HomePage() {
  const { locale, t, bi } = useI18n();
  const story = locale === "id" ? STORY_ID : STORY_EN;
  const differences = locale === "id" ? DIFFERENCES_ID : DIFFERENCES_EN;

  return (
    <div className="min-h-dvh">
      <TopNav active="home" />

      <main>
        {/* ---------------------------------------------------------- hero */}
        <section className="bp-grid border-b border-hairline">
          <div className="mx-auto grid max-w-[1360px] gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:gap-10 lg:py-12">
            <div className="flex flex-col justify-center">
              <MonoLabel tone="signal">{t("landing.kicker")}</MonoLabel>
              <h1 className="mt-4 max-w-[14ch] text-[clamp(2.5rem,5.4vw,4.4rem)] font-bold leading-[0.98] tracking-[-0.035em] text-ink">
                {t("landing.headlineLead")} <HumanUnderline>{t("landing.headlineAccent")}</HumanUnderline>
              </h1>
              <p className="mt-5 max-w-[52ch] text-[16.5px] leading-relaxed text-ink-2">{t("landing.subtitle")}</p>
              <div className="mt-7 max-w-[560px]">
                <HeroEntry />
              </div>
            </div>
            <HeroMapFrame />
          </div>
        </section>

        {/* ------------------------------------------------- transparency */}
        <section
          aria-label={bi("Why you can trust the numbers", "Mengapa angkanya bisa dipercaya")}
          className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:py-10"
        >
          <TransparencyStrip />
        </section>

        {/* -------------------------------------------------------- story */}
        <section className="border-y border-hairline bg-surface">
          <div className="mx-auto max-w-[1360px] px-4 py-10 sm:px-6 lg:py-14">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] lg:gap-12">
              <div>
                <MonoLabel>{t("landing.storyKicker")}</MonoLabel>
                <h2 className="mt-3 text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-[1.05] tracking-[-0.025em]">
                  {t("landing.storyTitle")}
                </h2>
                <p className="mt-3 max-w-[40ch] text-[15px] leading-relaxed text-ink-2">{t("landing.storyLead")}</p>
                <p className="mt-4 border-l-2 border-signal pl-3 text-[13px] leading-relaxed text-ink-3">
                  {t("landing.storyNote")}
                </p>
              </div>
              <ol className="grid gap-px border border-hairline bg-hairline md:grid-cols-3">
                {story.map((item) => (
                  <li key={item.step} className="flex flex-col bg-surface p-4 lg:p-5">
                    <span className="font-mono text-[28px] font-semibold leading-none text-ink">{item.step}</span>
                    <h3 className="mt-3 text-[16px] font-semibold tracking-tight">{item.title}</h3>
                    <p className="mt-2 flex-1 text-[13.5px] leading-relaxed text-ink-2">{item.body}</p>
                    <p className="mt-4 border-t border-hairline pt-2.5 font-mono text-[11px] leading-snug text-ink-3">
                      {item.log}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------- modes */}
        <section className="mx-auto max-w-[1360px] px-4 py-10 sm:px-6 lg:py-14">
          <MonoLabel>{t("landing.modesKicker")}</MonoLabel>
          <h2 className="mt-3 max-w-[22ch] text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-[1.05] tracking-[-0.025em]">
            {t("landing.modesTitle")}
          </h2>
          <div className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <ModeLink
              code={bi("01 · RECOMMEND", "01 · REKOMENDASI")}
              title={bi("What should I open?", "Usaha apa yang cocok?")}
              body={bi(
                "Enter your budget, optionally pin your home, and set max travel distance. Get the top five ideas across 16 categories — plus crowded spots to avoid.",
                "Masukkan modal, tandai rumah bila perlu, dan atur jarak tempuh. Dapatkan 5 peluang teratas dari 16 kategori — beserta titik jenuh yang perlu dihindari.",
              )}
              cta={bi("Recommend for me", "Rekomendasikan")}
              href="/explore"
            />
            <ModeLink
              code={bi("02 · FIND A SPOT", "02 · CARI LOKASI")}
              title={bi("Where should I open it?", "Di mana lokasi terbaiknya?")}
              body={bi(
                "Already have a pharmacy, salon, tutoring centre, or bakery in mind? Pick the category and see which neighborhoods have strong demand with room to spare.",
                "Sudah punya ide seperti apotek, salon, bimbel, atau toko roti? Pilih jenis usahanya dan lihat lingkungan dengan permintaan tinggi dan pesaing yang masih sedikit.",
              )}
              cta={bi("Find a location", "Cari lokasi")}
              href="/explore?mode=find"
            />
            <ModeLink
              code={bi("03 · CHECK YOUR SPOT", "03 · CEK LOKASI")}
              title={bi("I already have a spot here.", "Saya sudah punya tempat.")}
              body={bi(
                "Own a shop-house, garage, or empty lot? Click it on the map to see which business types fit that exact neighborhood best.",
                "Punya ruko, garasi, atau lahan kosong? Klik titiknya di peta untuk melihat jenis usaha apa yang paling cocok di blok tersebut.",
              )}
              cta={bi("Check my spot", "Cek lokasiku")}
              href="/explore?mode=inspect"
            />
            <ModeLink
              code={bi("04 · SERVICE DESERTS", "04 · ZONA KOSONG")}
              title={bi("Where are essential services missing?", "Di mana layanan masih kosong?")}
              body={bi(
                "Scan populated neighborhoods with zero mapped pharmacies, laundries, workshops, or barbershops — ideal for high-impact community MSMEs.",
                "Pindai permukiman padat yang tercatat 0 apotek, laundry, bengkel, atau pangkas rambut — ideal untuk UMKM kebutuhan harian warga.",
              )}
              cta={bi("Find service deserts", "Cari zona kosong")}
              href="/explore?mode=desert"
            />
          </div>
        </section>

        {/* -------------------------------------------------- differences */}
        <section className="border-t border-hairline bg-surface">
          <div className="mx-auto max-w-[1360px] px-4 py-10 sm:px-6 lg:py-14">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <MonoLabel>{t("landing.diffKicker")}</MonoLabel>
                <h2 className="mt-3 max-w-[24ch] text-[clamp(1.75rem,3vw,2.5rem)] font-bold leading-[1.05] tracking-[-0.025em]">
                  {t("landing.diffTitle")}
                </h2>
              </div>
              <Link href="/methodology" className={cx(buttonClass("secondary", "md"))}>
                {t("landing.seeHowItWorks")}
                <ArrowRight aria-hidden size={14} strokeWidth={1.5} />
              </Link>
            </div>
            <dl className="mt-7 grid gap-x-10 gap-y-6 md:grid-cols-2">
              {differences.map((item, i) => (
                <div key={item.title} className="grid grid-cols-[auto_1fr] gap-x-3 border-t border-hairline pt-4">
                  <span className="font-mono text-[11px] text-ink-3">{String.fromCharCode(65 + i)}</span>
                  <div>
                    <dt className="text-[16px] font-semibold tracking-tight">{item.title}</dt>
                    <dd className="mt-1.5 max-w-[56ch] text-[14px] leading-relaxed text-ink-2">{item.body}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* ---------------------------------------------------------- CTA */}
        <section className="bp-grid border-t border-hairline">
          <div className="mx-auto max-w-[1360px] px-4 py-10 sm:px-6 lg:py-12">
            <BlueprintFrame
              marks
              strong
              className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:justify-between lg:p-7"
            >
              <div>
                <h2 className="text-[22px] font-bold tracking-tight">
                  {bi("See it in action.", "Lihat langsung cara kerjanya.")}
                </h2>
                <p className="mt-1 text-[14.5px] text-ink-2">
                  {bi(
                    "Open the workspace with Mr. A's Rp50M scenario ready to explore on the map.",
                    "Buka workspace dengan skenario pesangon Rp50 juta Pak A yang siap dijelajahi di peta.",
                  )}
                </p>
              </div>
              <Link href="/explore?preset=mr-a" className={buttonClass("primary", "lg")}>
                {bi("Open the workspace", "Buka workspace")}
                <ArrowRight aria-hidden size={16} strokeWidth={1.75} />
              </Link>
            </BlueprintFrame>
          </div>
        </section>
      </main>

      <AttributionBar showWordmark />
    </div>
  );
}
