"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BlueprintFrame, MonoLabel, buttonClass } from "@/components/blueprint/primitives";
import { AttributionBar } from "@/components/layout/AttributionBar";
import { TopNav } from "@/components/layout/TopNav";
import { ExplodedDiagram } from "@/components/methodology/ExplodedDiagram";
import { CoverageTable, HoldoutPanel, SourcesTable, SpatialCvPanel } from "@/components/methodology/ValidationPanels";
import { useI18n } from "@/lib/useI18n";

const SECTIONS_EN = [
  { id: "scores", label: "How scores work" },
  { id: "holdout", label: "Accuracy tests" },
  { id: "data", label: "Data & licences" },
  { id: "responsible-ai", label: "Responsible AI" },
];

const SECTIONS_ID = [
  { id: "scores", label: "Cara kerja skor" },
  { id: "holdout", label: "Uji akurasi" },
  { id: "data", label: "Data & lisensi" },
  { id: "responsible-ai", label: "AI bertanggung jawab" },
];

const HOLDOUT_STEPS_EN: { title: string; body: string }[] = [
  {
    title: "Hide 20% of real businesses",
    body: "For each business type, a random fifth of the existing locations is removed from the data before scoring.",
  },
  {
    title: "Re-score the whole city",
    body: "The demand score is recomputed for every hexagon without knowing where the hidden businesses are.",
  },
  {
    title: "Count how many are recovered",
    body: "If the score is meaningful, the hidden businesses should sit in the highest-ranked areas far more often than chance.",
  },
];

const HOLDOUT_STEPS_ID: { title: string; body: string }[] = [
  {
    title: "Sembunyikan 20% usaha nyata",
    body: "Untuk setiap jenis usaha, seperlima lokasi eksisting dihapus secara acak dari data sebelum perhitungan skor.",
  },
  {
    title: "Hitung ulang seluruh kota",
    body: "Skor permintaan dihitung ulang di setiap heksagon tanpa mengetahui di mana usaha yang disembunyikan berada.",
  },
  {
    title: "Hitung berapa yang ditemukan kembali",
    body: "Jika skor memang akurat, usaha yang disembunyikan seharusnya jatuh di area peringkat teratas jauh lebih sering daripada tebakan acak.",
  },
];

const SCORE_CARDS_EN = [
  {
    kicker: "Similarity",
    title: "Weights are learned, then shown",
    body: "Each area is compared with 12 others in the city, at most two from the same kelurahan and none from its own. Two areas are similar when demand, anchors and (where available) purchasing power are similar. How much each factor counts is fitted on the city's own data and displayed on every card.",
  },
  {
    kicker: "Competition pattern",
    title: "Laundries repel, cafés cluster",
    body: "Dispersed types (laundry, pharmacy, grocery) lose customers to neighbours, so the difference with similar areas is used as-is. Clustered types (cafés, eateries) are only ranked where a scene already exists.",
  },
  {
    kicker: "Ranking",
    title: "Filter first, then one open index",
    body: "Budget and distance from home remove candidates, and only the top quarter of the city by local demand is considered. The rest are ordered by the opportunity index: fewer rivals than similar areas 30%, demand 20%, payback 18%, capital fit 12%, data confidence 10%, permits 5%, purchasing power 5%. Zoning is not checked for you; every card links to the official map.",
  },
];

const SCORE_CARDS_ID = [
  {
    kicker: "Kemiripan area",
    title: "Bobot dipelajari, lalu ditampilkan",
    body: "Setiap area dibandingkan dengan 12 area lain di kota yang sama, paling banyak dua dari satu kelurahan dan tidak ada yang dari kelurahannya sendiri. Dua area dianggap mirip bila permintaan, pusat keramaian, dan (jika ada) daya belinya serupa. Besar bobot tiap faktor dipelajari dari data kota itu sendiri dan ditampilkan di setiap kartu.",
  },
  {
    kicker: "Pola persaingan",
    title: "Laundry menyebar, kafe mengumpul",
    body: "Usaha menyebar (laundry, apotek, kelontong) berbagi pelanggan dengan pesaing sekitar, sehingga selisihnya dengan area mirip dipakai langsung. Usaha mengumpul (kafe, warung makan) hanya diurutkan di kawasan yang sudah hidup.",
  },
  {
    kicker: "Pemeringkatan",
    title: "Saring dulu, lalu satu indeks terbuka",
    body: "Modal dan jarak dari rumah menyaring kandidat, dan hanya seperempat kota teratas menurut permintaan yang dipertimbangkan. Sisanya diurutkan dengan indeks peluang: pesaing lebih sedikit dari area mirip 30%, permintaan 20%, balik modal 18%, kecocokan modal 12%, keyakinan data 10%, izin 5%, daya beli 5%. Zonasi tidak kami cek; setiap kartu menautkan ke peta resminya.",
  },
];

const COMMITMENTS_EN: { title: string; body: string }[] = [
  {
    title: "No invented numbers",
    body: "Every figure in an AI answer is matched against the tool output. If one does not match, or the text promises income, the AI rewrites it once; if it still fails, you get a plain summary written without AI. The check matches numbers, not meaning, so open the source step when a claim matters to you.",
  },
  {
    title: "Source and date on every figure",
    body: "Each number in a recommendation carries its source and vintage, or an explicit ASSUMPTION tag where the user can edit it.",
  },
  {
    title: "Uncertainty is shown",
    body: "Every result has a confidence level that asks two things: is this area well mapped, and is this kind of business well mapped? It is only high when at least 50% of such businesses are estimated to be on the map.",
  },
  {
    title: "Claims stop where proof stops",
    body: "Only the demand score is validated, by a random holdout and by spatial block cross-validation. The rival count is shown as open arithmetic — expected minus existing — with no claim that it has been proven.",
  },
  {
    title: "Aggregate and open data only",
    body: "No personal data is used. Every source is openly licensed and attributed on the map and on each card.",
  },
  {
    title: "External text is treated as data",
    body: "Place names and other third-party text are never interpreted as instructions by the language model.",
  },
];

const COMMITMENTS_ID: { title: string; body: string }[] = [
  {
    title: "Tanpa angka karangan",
    body: "Setiap angka pada jawaban AI dicocokkan dengan keluaran alat data. Kalau ada yang tidak cocok, atau teksnya menjanjikan penghasilan, AI menulis ulang satu kali; kalau masih gagal, kamu mendapat ringkasan tanpa AI. Yang dicek angkanya, bukan maknanya, jadi buka langkah sumbernya untuk klaim yang penting buatmu.",
  },
  {
    title: "Sumber dan tanggal pada setiap angka",
    body: "Setiap angka rekomendasi menyertakan sumber dan tahun data, atau label PERKIRAAN yang bisa langsung diubah sendiri oleh pengguna.",
  },
  {
    title: "Ketidakpastian ditampilkan terbuka",
    body: "Tingkat keyakinan menjawab dua hal: apakah area ini terpetakan dengan baik, dan apakah jenis usaha ini terpetakan dengan baik? Nilainya tinggi hanya jika minimal 50% usaha sejenis diperkirakan sudah tercatat.",
  },
  {
    title: "Klaim berhenti di batas bukti",
    body: "Hanya skor permintaan yang divalidasi lewat holdout acak dan validasi blok spasial. Selisih jumlah pesaing ditampilkan sebagai hitungan terbuka — wajar dikurangi eksisting — tanpa klaim prediksi omzet.",
  },
  {
    title: "Hanya data agregat dan terbuka",
    body: "Tidak ada data pribadi yang dipakai. Seluruh sumber berlisensi terbuka dan tercantum atribusinya di peta maupun di setiap kartu.",
  },
  {
    title: "Teks eksternal diperlakukan sebagai data",
    body: "Nama tempat dan teks pihak ketiga tidak pernah dijalankan sebagai instruksi oleh model bahasa (AI).",
  },
];

const LIMITATIONS_EN: { title: string; body: string }[] = [
  {
    title: "Small businesses are under-mapped",
    body: "Open sources miss many informal and home-based businesses, and still list some that have closed, so an apparent gap can be a mapping gap. Count rivals on foot before you decide.",
  },
  {
    title: "Zoning data is patchy",
    body: "Detailed spatial plans (RDTR) are not published for every district. Where missing, Citylyst says so and links to GISTARU rather than guessing.",
  },
  {
    title: "Population is an estimate",
    body: "Gridded population is modelled, not counted, and purchasing power relies on a coarse proxy that may be dropped entirely.",
  },
  {
    title: "City-wide shortages are invisible",
    body: "“Expected” is learned from the same city. If a business type is scarce everywhere, the comparison cannot reveal it.",
  },
  {
    title: "The herd effect is real",
    body: "If many people follow the same recommendation the gap closes, and nearby small businesses are affected. Cards always show who is already there.",
  },
  {
    title: "Bias toward well-off areas",
    body: "Data is denser where money is. Showing the reason behind every score, and our Service Deserts mode, are the counterweights.",
  },
];

const LIMITATIONS_ID: { title: string; body: string }[] = [
  {
    title: "Usaha kecil belum seluruhnya terdata",
    body: "Sumber terbuka kerap melewatkan usaha informal dan rumahan, dan kadang masih memuat usaha yang sudah tutup, sehingga celah yang terlihat bisa saja celah pemetaan. Hitung pesaing langsung di lapangan sebelum memutuskan.",
  },
  {
    title: "Data zonasi belum seragam",
    body: "Rencana Detail Tata Ruang (RDTR) digital belum tersedia untuk semua kecamatan. Saat tidak tersedia, Citylyst menyatakannya terus terang dan menautkan ke GISTARU alih-alih menebak.",
  },
  {
    title: "Populasi adalah hasil estimasi",
    body: "Populasi grid merupakan hasil pemodelan, bukan sensus langsung, dan proksi daya beli bersifat kasar sehingga digunakan secara hati-hati.",
  },
  {
    title: "Kekurangan merata se-kota tidak terlihat",
    body: "Nilai “wajar” (Expected) dipelajari dari kota yang sama. Jika suatu jenis usaha langka di seluruh kota, perbandingan internal kota tidak bisa mendeteksinya.",
  },
  {
    title: "Efek ikut-ikutan itu nyata",
    body: "Jika banyak orang mengikuti rekomendasi yang sama, celah cepat tertutup dan berdampak pada UMKM sekitar. Setiap kartu selalu menampilkan usaha yang sudah ada.",
  },
  {
    title: "Bias ke kawasan mapan",
    body: "Pemetaan cenderung lebih padat di kawasan berdaya beli tinggi. Menampilkan alasan di balik setiap skor serta mode Zona Kosong menjadi penyeimbangnya.",
  },
];

function SectionTitle({ id, kicker, title, lede }: { id: string; kicker: string; title: string; lede?: string }) {
  return (
    <div id={id} className="scroll-mt-20">
      <MonoLabel tone="signal">{kicker}</MonoLabel>
      <h2 className="mt-2.5 max-w-[26ch] text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold leading-[1.08] tracking-[-0.025em]">
        {title}
      </h2>
      {lede && <p className="mt-3 max-w-[68ch] text-[15.5px] leading-relaxed text-ink-2">{lede}</p>}
    </div>
  );
}

export function MethodologyContent() {
  const { locale, bi } = useI18n();
  const sections = locale === "id" ? SECTIONS_ID : SECTIONS_EN;
  const holdoutSteps = locale === "id" ? HOLDOUT_STEPS_ID : HOLDOUT_STEPS_EN;
  const scoreCards = locale === "id" ? SCORE_CARDS_ID : SCORE_CARDS_EN;
  const commitments = locale === "id" ? COMMITMENTS_ID : COMMITMENTS_EN;
  const limitations = locale === "id" ? LIMITATIONS_ID : LIMITATIONS_EN;

  return (
    <div className="min-h-dvh">
      <TopNav active="methodology" />

      <main>
        <header className="bp-grid border-b border-hairline">
          <div className="mx-auto max-w-[1180px] px-4 py-10 sm:px-6 lg:py-14">
            <MonoLabel>{bi("How it works · accuracy · responsible AI", "Cara kerja · akurasi · AI bertanggung jawab")}</MonoLabel>
            <h1 className="mt-4 max-w-[18ch] text-[clamp(2.2rem,4.6vw,3.6rem)] font-bold leading-[1.0] tracking-[-0.035em]">
              {bi(
                "How the scores are made, and how we test them.",
                "Bagaimana skor dibuat, dan bagaimana kami mengujinya.",
              )}
            </h1>
            <p className="mt-5 max-w-[64ch] text-[16.5px] leading-relaxed text-ink-2">
              {bi(
                "Citylyst splits the work cleanly: transparent data models turn open city maps into numbers, while AI helps summarize the findings in plain language — without inventing a single figure.",
                "Citylyst memisahkan peran secara tegas: model data transparan mengubah peta kota terbuka menjadi angka, sementara AI membantu merangkum temuan dalam bahasa sehari-hari — tanpa pernah mengarang satu pun angka.",
              )}
            </p>
            <nav aria-label={bi("On this page", "Di halaman ini")} className="mt-6 flex flex-wrap gap-1.5">
              {sections.map((section, i) => (
                <a key={section.id} href={`#${section.id}`} className={buttonClass("secondary", "sm")}>
                  <span className="font-mono text-[10.5px] text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                  {section.label}
                </a>
              ))}
            </nav>
          </div>
        </header>

        {/* ------------------------------------------------------ scores */}
        <section className="mx-auto max-w-[1180px] px-4 py-10 sm:px-6 lg:py-14">
          <SectionTitle
            id="scores"
            kicker={bi("01 · Scores", "01 · Skor")}
            title={bi("Two numbers per hexagon, always shown apart.", "Dua angka per heksagon, selalu ditampilkan terpisah.")}
            lede={bi(
              "The city is split into H3 hexagons about 175 metres across. For every hexagon h and business type b, Citylyst estimates how many such businesses an area like this would normally support, then compares that with how many are actually there.",
              "Kota dibagi menjadi heksagon H3 selebar sekitar 175 meter. Untuk tiap heksagon h dan jenis usaha b, Citylyst memperkirakan berapa banyak usaha serupa yang biasanya ditampung area mirip, lalu membandingkannya dengan jumlah yang benar-benar ada di sana.",
            )}
          />

          {/* The scroller lives inside the frame: overflow on the frame itself would clip its corner marks. */}
          <BlueprintFrame marks className="mt-6 p-3 lg:p-5">
            <div className="overflow-x-auto">
              <ExplodedDiagram />
            </div>
          </BlueprintFrame>

          <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
            <pre
              tabIndex={0}
              className="overflow-x-auto border border-strong bg-surface p-4 font-mono text-[12.5px] leading-[1.75] text-ink"
            >
              {bi(
                `Expected(h, b)    = businesses of type b that areas
                    similar to h normally have
Existing(h, b)    = businesses of type b actually
                    inside h's catchment

Demand(h, b)      = half a Poisson model of residents,
                    buildings, roads and landmarks,
                    half nearby business density
                    (93 = beats 93% of the city's areas)
Rivals(h, b)      = Expected(h, b) − Existing(h, b)`,
                `Expected(h, b)    = jumlah usaha jenis b yang biasanya
                    ada di area yang mirip dengan h
Existing(h, b)    = jumlah usaha jenis b yang tercatat
                    di dalam radius jangkauan h

Permintaan(h, b)  = separuh model Poisson dari warga,
                    bangunan, jalan, dan pusat keramaian,
                    separuh kepadatan usaha sekitar
                    (93 = mengungguli 93% area di kota)
Pesaing(h, b)     = Expected(h, b) − Existing(h, b)`,
              )}
            </pre>
            <dl className="grid content-start gap-4">
              <div className="border-l-2 border-ink pl-3">
                <dt className="text-[15px] font-semibold">
                  {bi("Demand score", "Skor permintaan")}
                </dt>
                <dd className="mt-1 text-[14px] leading-relaxed text-ink-2">
                  {bi(
                    "Does this neighborhood look like places where this business usually thrives? Driven by nearby residents, customer age groups, roads, buildings, and nearby crowd pullers.",
                    "Apakah lingkungan ini mirip dengan tempat usaha tersebut biasanya berkembang? Dipengaruhi warga sekitar, kelompok usia, jaringan jalan, bangunan, dan pusat keramaian terdekat.",
                  )}
                </dd>
              </div>
              <div className="border-l-2 border-signal pl-3">
                <dt className="text-[15px] font-semibold">
                  {bi("Rivals compared with similar areas", "Pesaing dibanding area mirip")}
                </dt>
                <dd className="mt-1 text-[14px] leading-relaxed text-ink-2">
                  {bi(
                    "Does this area have fewer or more of these shops than similar neighborhoods? The cards say it in words (roomier, similar, more crowded) with both counts next to it.",
                    "Apakah usaha sejenis di sini lebih sedikit atau lebih banyak daripada di area yang mirip? Kartu menuliskannya dengan kata (lebih longgar, setara, lebih padat) beserta kedua jumlahnya.",
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-8 grid gap-px border border-hairline bg-hairline md:grid-cols-3">
            {scoreCards.map((card) => (
              <div key={card.title} className="bg-surface p-4 lg:p-5">
                <MonoLabel>{card.kicker}</MonoLabel>
                <h3 className="mt-2 text-[16px] font-semibold tracking-tight">{card.title}</h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">{card.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ----------------------------------------------------- holdout */}
        <section className="border-y border-hairline bg-surface">
          <div className="mx-auto max-w-[1180px] px-4 py-10 sm:px-6 lg:py-14">
            <SectionTitle
              id="holdout"
              kicker={bi("02 · Holdout validation", "02 · Validasi holdout")}
              title={bi(
                "Hide real businesses. See if the score finds them.",
                "Sembunyikan usaha nyata. Lihat apakah skor menemukannya.",
              )}
              lede={bi(
                "A location score is easy to make and hard to trust. The test below asks a simple question: if we remove businesses that genuinely exist, does the demand score still rank their locations highly?",
                "Skor lokasi mudah dibuat, tetapi sulit dipercaya tanpa bukti. Pengujian di bawah menjawab pertanyaan sederhana: jika usaha yang benar-benar ada kami hapus dari data, apakah skor Permintaan tetap menempatkan lokasinya di peringkat atas?",
              )}
            />

            <ol className="mt-6 grid gap-px border border-hairline bg-hairline md:grid-cols-3">
              {holdoutSteps.map((step, i) => (
                <li key={step.title} className="bg-canvas p-4">
                  <span className="font-mono text-[22px] font-semibold leading-none">{String(i + 1).padStart(2, "0")}</span>
                  <h3 className="mt-2.5 text-[15px] font-semibold tracking-tight">{step.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{step.body}</p>
                </li>
              ))}
            </ol>

            <div className="mt-6">
              <HoldoutPanel />
            </div>

            <div className="mt-10 max-w-[78ch]">
              <h3 className="text-[17px] font-semibold tracking-tight">
                {bi("A stricter test: hide whole neighbourhoods", "Uji lebih ketat: sembunyikan satu blok kawasan penuh")}
              </h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">
                {bi(
                  "A hidden business usually has visible neighbours, which flatters the test above. Here whole blocks of the city (H3 resolution 6, about 36 km²) are hidden at once and nothing within a catchment of them is used for training. Moran's I on the residuals then asks whether any spatial pattern is left unexplained.",
                  "Usaha yang disembunyikan secara acak biasanya masih bertetangga dengan usaha yang terlihat, sehingga memudahkan uji di atas. Pada uji ini, seluruh blok kota (H3 resolusi 6, sekitar 36 km²) disembunyikan sekaligus tanpa memakai data sekitarnya untuk pelatihan. Moran's I pada residu lalu mengecek apakah masih ada pola spasial yang belum terjelaskan.",
                )}
              </p>
            </div>
            <div className="mt-4">
              <SpatialCvPanel />
            </div>

            <div className="mt-6 max-w-[78ch] border-l-2 border-signal pl-4">
              <h3 className="text-[15.5px] font-semibold">
                {bi("Why only the demand score is validated this way", "Mengapa hanya skor Permintaan yang diuji dengan cara ini")}
              </h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">
                {bi(
                  "Hidden businesses sit in areas that are already busy, and the “fewer rivals” part is low precisely in busy areas. Scoring it against them would punish it for doing its job. So the rival count is published as transparent arithmetic, and Citylyst does not claim it is proven.",
                  "Usaha yang disembunyikan berada di kawasan yang memang sudah ramai, sedangkan nilai “pesaing lebih sedikit” justru rendah di kawasan yang sudah penuh. Mengujinya dengan cara ini sama saja menghukumnya karena bekerja sesuai fungsinya. Karena itu selisih jumlah pesaing disajikan sebagai hitungan terbuka, dan Citylyst tidak mengklaimnya sebagai ramalan pasti.",
                )}
              </p>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------- data */}
        <section className="mx-auto max-w-[1180px] px-4 py-10 sm:px-6 lg:py-14">
          <SectionTitle
            id="data"
            kicker={bi("03 · Data & licences", "03 · Data & lisensi")}
            title={bi("Open sources only, attributed in full.", "Hanya sumber terbuka, teratribusi penuh.")}
            lede={bi(
              "Existing businesses come from openly licensed datasets that are merged and de-duplicated. Google Places is deliberately not used because its terms restrict storing results and combining them with non-Google maps.",
              "Data usaha eksisting berasal dari himpunan data berlisensi terbuka yang digabungkan dan dibersihkan duplikatnya. Google Places sengaja tidak digunakan karena ketentuannya melarang penyimpanan data dan penggabungan dengan peta non-Google.",
            )}
          />
          <div className="mt-6 space-y-8">
            <CoverageTable />
            <div>
              <MonoLabel tone="ink" className="mb-2 block">
                {bi("Sources and licences", "Sumber data dan lisensi")}
              </MonoLabel>
              <SourcesTable />
            </div>
          </div>
        </section>

        {/* --------------------------------------------- responsible AI */}
        <section className="border-t border-hairline bg-surface">
          <div className="mx-auto max-w-[1180px] px-4 py-10 sm:px-6 lg:py-14">
            <SectionTitle
              id="responsible-ai"
              kicker={bi("04 · Responsible AI", "04 · AI bertanggung jawab")}
              title={bi("What we commit to, and what we cannot see.", "Komitmen kami, dan keterbatasan yang perlu diketahui.")}
            />
            <div className="mt-6 grid gap-8 lg:grid-cols-2">
              <div>
                <h3 className="mono-label text-ink">{bi("Commitments", "Komitmen")}</h3>
                <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
                  {commitments.map((item) => (
                    <li key={item.title} className="py-3">
                      <p className="text-[14.5px] font-semibold">{item.title}</p>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{item.body}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mono-label text-ink">{bi("Known limitations", "Keterbatasan yang diketahui")}</h3>
                <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
                  {limitations.map((item) => (
                    <li key={item.title} className="py-3">
                      <p className="text-[14.5px] font-semibold">{item.title}</p>
                      <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{item.body}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <BlueprintFrame marks strong tone="canvas" className="mt-8 flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-[60ch] text-[14.5px] leading-relaxed text-ink-2">
                {bi(
                  "Citylyst is a research aid for people deciding what to open and where. It is not financial, investment or legal advice, and it does not forecast revenue.",
                  "Citylyst adalah alat bantu riset untuk membantu menentukan jenis dan lokasi usaha. Ini bukan nasihat keuangan, investasi, atau hukum, serta bukan ramalan omzet.",
                )}
              </p>
              <Link href="/explore?preset=mr-a" className={buttonClass("primary", "md")}>
                {bi("See it on the map", "Lihat langsung di peta")}
                <ArrowRight aria-hidden size={15} strokeWidth={1.75} />
              </Link>
            </BlueprintFrame>
          </div>
        </section>
      </main>

      <AttributionBar />
    </div>
  );
}
