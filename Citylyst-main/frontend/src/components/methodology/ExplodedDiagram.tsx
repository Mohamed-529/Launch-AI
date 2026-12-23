"use client";

import { useI18n } from "@/lib/useI18n";

const IS_FIXTURE = process.env.NEXT_PUBLIC_DATA_MODE !== "live";

/**
 * "Exploded blueprint": the four data layers stacked over one H3 cell, feeding
 * the similar-area model, which yields the two separate scores.
 * Static SVG; all labels are real text so it stays crisp and selectable.
 */

type Glyph = "grid" | "pop" | "anchor" | "poi";

function Plane({ y, glyph }: { y: number; glyph: Glyph }) {
  // Isometric parallelogram, 200 wide.
  const d = `M40 ${y + 26} L140 ${y} L240 ${y + 26} L140 ${y + 52} Z`;
  return (
    <g>
      <path d={d} fill="var(--bg-surface)" stroke="var(--ink-primary)" strokeWidth="1" />
      {glyph === "grid" &&
        [0.2, 0.4, 0.6, 0.8].map((t) => (
          <g key={t} stroke="var(--border-hairline)" strokeWidth="1">
            {/* one family of lines parallel to each isometric edge */}
            <line x1={40 + 100 * t} y1={y + 26 + 26 * t} x2={140 + 100 * t} y2={y + 26 * t} />
            <line x1={40 + 100 * t} y1={y + 26 - 26 * t} x2={140 + 100 * t} y2={y + 52 - 26 * t} />
          </g>
        ))}
      {glyph === "grid" && (
        <path
          d={`M126 ${y + 26} l7 -4.5 h14 l7 4.5 l-7 4.5 h-14 Z`}
          fill="var(--signal-orange)"
          stroke="var(--ink-primary)"
          strokeWidth="1"
        />
      )}
      {glyph === "pop" &&
        [
          [96, 24, 3],
          [118, 18, 4.5],
          [140, 27, 6.5],
          [163, 20, 5],
          [186, 28, 3.5],
          [128, 36, 4],
          [156, 38, 3],
        ].map(([cx, cy, r], i) => (
          <circle key={i} cx={cx} cy={y + cy} r={r} fill="var(--ink-primary)" fillOpacity={0.14 + r * 0.06} />
        ))}
      {glyph === "anchor" &&
        [
          [112, 22],
          [150, 16],
          [176, 30],
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={y + cy} r="5" fill="var(--bg-surface)" stroke="var(--blueprint-blue)" strokeWidth="2" />
        ))}
      {glyph === "poi" &&
        [
          [104, 26],
          [122, 18],
          [137, 31],
          [152, 22],
          [170, 28],
          [186, 24],
          [145, 12],
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={y + cy} r="2.6" fill="var(--ink-primary)" stroke="var(--bg-surface)" strokeWidth="1" />
        ))}
    </g>
  );
}

export function ExplodedDiagram() {
  const { bi } = useI18n();

  const layers: { label: string; note: string; y: number; glyph: Glyph }[] = [
    {
      label: bi("EXISTING SHOPS", "USAHA EKSISTING"),
      note: IS_FIXTURE
        ? bi("Overture · Foursquare OS · OSM, merged", "Overture · Foursquare OS · OSM, digabung")
        : bi("Overture · OpenStreetMap, de-duplicated", "Overture · OpenStreetMap, tanpa duplikat"),
      y: 34,
      glyph: "poi",
    },
    {
      label: bi("CROWD PULLERS", "PUSAT KERAMAIAN"),
      note: bi("campuses, stations, markets, hospitals", "kampus, stasiun, pasar, rumah sakit"),
      y: 98,
      glyph: "anchor",
    },
    {
      label: bi("POPULATION MAP", "PETA POPULASI"),
      note: IS_FIXTURE
        ? bi("WorldPop, calibrated to BPS totals", "WorldPop, dikalibrasi ke total BPS")
        : bi("Meta HRSL 30 m, calibrated to BPS totals", "Meta HRSL 30 m, dikalibrasi ke total BPS"),
      y: 162,
      glyph: "pop",
    },
    {
      label: bi("NEIGHBORHOOD GRID", "GRID LINGKUNGAN"),
      note: bi("~175 m H3 cells, ~3,100+ per city", "sel H3 ~175 m, ~3.100+ per kota"),
      y: 226,
      glyph: "grid",
    },
  ];

  return (
    <figure>
      <svg
        viewBox="0 0 890 320"
        className="block h-auto w-full min-w-[640px]"
        role="img"
        aria-labelledby="diagram-title diagram-desc"
      >
        <title id="diagram-title">{bi("From city to score", "Dari data kota menjadi skor")}</title>
        <desc id="diagram-desc">
          {bi(
            "Four data layers — the H3 grid, population, demand anchors and existing businesses — feed a similar-area model that estimates the expected number of businesses. Where an area ranks in the city becomes the demand score, and expected minus existing shows whether it has fewer or more rivals than similar areas.",
            "Empat lapisan data — grid H3, populasi, pusat keramaian, dan usaha eksisting — masuk ke model area pembanding yang memperkirakan jumlah usaha wajar. Posisi suatu area di dalam kota menjadi skor permintaan, dan selisih wajar dikurangi eksisting menunjukkan pesaingnya lebih sedikit atau lebih banyak dari area mirip.",
          )}
        </desc>

        {/* vertical registration line through the stack */}
        <line x1="140" y1="20" x2="140" y2="296" stroke="var(--ink-faint)" strokeWidth="1" strokeDasharray="2 4" />

        {layers.map((layer) => (
          <g key={layer.glyph}>
            <Plane y={layer.y} glyph={layer.glyph} />
            <line x1="240" y1={layer.y + 26} x2="270" y2={layer.y + 26} stroke="var(--ink-primary)" strokeWidth="1" />
            <text x="276" y={layer.y + 23} fontFamily="var(--font-mono)" fontSize="10.5" letterSpacing="0.8" fill="var(--ink-primary)">
              {layer.label}
            </text>
            <text x="276" y={layer.y + 37} fontFamily="var(--font-sans)" fontSize="11" fill="var(--ink-secondary)">
              {layer.note}
            </text>
          </g>
        ))}

        {/* flow into the model */}
        <path d="M510 160 H548" stroke="var(--ink-primary)" strokeWidth="1" fill="none" />
        <path d="M543 156 l6 4 l-6 4" stroke="var(--ink-primary)" strokeWidth="1" fill="none" />

        <g>
          <rect x="550" y="118" width="128" height="84" fill="var(--bg-surface)" stroke="var(--ink-primary)" strokeWidth="1" />
          <text x="560" y="137" fontFamily="var(--font-mono)" fontSize="9.5" letterSpacing="0.8" fill="var(--ink-muted)">
            {bi("SIMILAR-AREA MODEL", "MODEL AREA MIRIP")}
          </text>
          <text x="560" y="160" fontFamily="var(--font-mono)" fontSize="15" fontWeight="600" fill="var(--ink-primary)">
            Expected(h, b)
          </text>
          <text x="560" y="178" fontFamily="var(--font-sans)" fontSize="10.5" fill="var(--ink-secondary)">
            {bi("mean of the 12 most", "rata-rata 12 area")}
          </text>
          <text x="560" y="191" fontFamily="var(--font-sans)" fontSize="10.5" fill="var(--ink-secondary)">
            {bi("similar areas", "yang paling mirip")}
          </text>
        </g>

        {/* split into two scores */}
        <path d="M678 146 H700 V92 H716" stroke="var(--ink-primary)" strokeWidth="1" fill="none" />
        <path d="M678 174 H700 V228 H716" stroke="var(--ink-primary)" strokeWidth="1" fill="none" />

        <g>
          <rect x="716" y="58" width="162" height="68" fill="var(--bg-surface)" stroke="var(--ink-primary)" strokeWidth="1" />
          <text x="726" y="77" fontFamily="var(--font-mono)" fontSize="9.5" letterSpacing="0.8" fill="var(--ink-muted)">
            {bi("DEMAND SCORE", "SKOR PERMINTAAN")}
          </text>
          <text x="726" y="98" fontFamily="var(--font-mono)" fontSize="13" fontWeight="600" fill="var(--ink-primary)">
            {bi("rank in city", "peringkat di kota")}
          </text>
          <text x="726" y="114" fontFamily="var(--font-sans)" fontSize="10.5" fill="var(--ink-secondary)">
            {bi("0–100 per city · validated", "0–100 per kota · tervalidasi")}
          </text>
        </g>

        <g>
          <rect x="716" y="194" width="162" height="68" fill="var(--signal-orange-soft)" stroke="var(--ink-primary)" strokeWidth="1" />
          <text x="726" y="213" fontFamily="var(--font-mono)" fontSize="9.5" letterSpacing="0.8" fill="var(--ink-muted)">
            {bi("RIVALS VS SIMILAR", "PESAING VS AREA MIRIP")}
          </text>
          <text x="726" y="234" fontFamily="var(--font-mono)" fontSize="13" fontWeight="600" fill="var(--ink-primary)">
            Expected − Existing
          </text>
          <text x="726" y="250" fontFamily="var(--font-sans)" fontSize="10.5" fill="var(--ink-secondary)">
            {bi("open arithmetic · not validated", "hitung terbuka · bukan prediksi")}
          </text>
        </g>

        {/* corner registration marks */}
        {[
          [8, 8],
          [882, 8],
          [8, 312],
          [882, 312],
        ].map(([x, y]) => (
          <path key={`${x}-${y}`} d={`M${x - 5} ${y}h10M${x} ${y - 5}v10`} stroke="var(--ink-primary)" strokeWidth="1" />
        ))}
      </svg>
      <figcaption className="mt-2 text-[12.5px] leading-snug text-ink-3">
        {bi(
          <>
            Fig. 2 — One hexagon <span className="font-mono">h</span> and one business type{" "}
            <span className="font-mono">b</span>. The same pipeline runs for every pair in the city.
          </>,
          <>
            Gbr. 2 — Satu heksagon <span className="font-mono">h</span> dan satu jenis usaha{" "}
            <span className="font-mono">b</span>. Alur yang sama dijalankan untuk seluruh pasangan di kota.
          </>,
        )}
      </figcaption>
    </figure>
  );
}
