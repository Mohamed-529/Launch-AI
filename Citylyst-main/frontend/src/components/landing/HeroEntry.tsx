"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Play } from "lucide-react";
import { BlueprintFrame, Button, FixtureBadge, buttonClass, cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE, api } from "@/lib/api/client";
import { cityMeta, featuredAreaNames, useCurrentCity } from "@/lib/city";
import { formatDecimal, formatIdr, formatUsdApprox } from "@/lib/format";
import { followIntentLanguage, readIntent, savePendingLaunch, unsupportedCityNotice } from "@/lib/intent";
import { useI18n } from "@/lib/useI18n";
import { MR_A_PRESET, useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { MethodologyReport } from "@/types/citylyst";

function HeroPreviewLoading() {
  const { bi } = useI18n();
  return (
    <div className="bp-grid flex h-full w-full items-center justify-center bg-canvas">
      <p className="mono-label bp-pulse text-ink-3">
        {bi("Loading live preview…", "Memuat pratinjau peta…")}
      </p>
    </div>
  );
}

const HeroPreviewMap = dynamic(() => import("./HeroPreviewMap"), {
  ssr: false,
  loading: () => <HeroPreviewLoading />,
});

export function HeroMapFrame() {
  return (
    <BlueprintFrame marks strong tone="none" className="h-[380px] sm:h-[460px] lg:h-full lg:min-h-[520px]">
      <HeroPreviewMap />
    </BlueprintFrame>
  );
}

/** Direct prompt box plus the one-click Mr. A scenario. Both land in /explore already running. */
export function HeroEntry() {
  const router = useRouter();
  const cityId = useCurrentCity();
  const cityLabel = cityMeta(cityId).label;
  const { locale, t } = useI18n();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Example prompts name this city's own busiest districts, never another city's.
  const areas = featuredAreaNames(cityId);
  const [areaA, areaB] = [areas[0] ?? cityLabel, areas[1] ?? areas[0] ?? cityLabel];
  const examples =
    locale === "id"
      ? [
          `Modal 30 juta di ${cityLabel}, dekat ${areaA}`,
          `Saya punya dana 50 juta, usaha apa yang cocok di ${cityLabel} untuk jangka panjang?`,
          `Rp100 juta, mau buka kuliner dekat ${areaB}`,
        ]
      : [
          `Rp30M in ${cityLabel}, near ${areaA}`,
          `I have Rp50M — which business suits ${cityLabel} for the long term?`,
          `Rp100M, a food business near ${areaB}`,
        ];

  async function submitValue(raw: string) {
    const value = raw.trim();
    if (!value) {
      setError(t("landing.errEmpty"));
      return;
    }
    setBusy(true);
    try {
      let areaNames: { name: string; position: [number, number] }[] = [];
      try {
        areaNames = (await api.cityProfile()).area_names;
      } catch {
        // the backend parser does not need it; only the offline fallback does
      }
      const intent = await readIntent(value, cityId, areaNames);
      if (intent.unsupported_city && intent.city_source === "default") {
        setError(unsupportedCityNotice(locale, intent.unsupported_city));
        return;
      }
      followIntentLanguage(intent, useWorkspaceStore.getState());
      const target = intent.city_id ?? cityId;
      if (target !== cityId) {
        // Another city: reload there so every cache starts clean; the parsed inputs ride along.
        savePendingLaunch(target, value, intent);
        window.location.assign(`/explore?city=${encodeURIComponent(target)}&run=1`);
        return;
      }
      const store = useWorkspaceStore.getState();
      store.setMode("recommend");
      store.setQueryText(value);
      store.applyIntent(intent);
      router.push("/explore?run=1");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    await submitValue(text);
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor="hero-query" className="mono-label text-ink-3">
          {t("landing.inputLabel")}
        </label>
        <div className="mt-1.5 flex items-stretch border border-strong bg-surface focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-blueprint">
          <input
            id="hero-query"
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (error) setError(null);
            }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "hero-query-error" : undefined}
            placeholder={t("landing.inputPlaceholder", { city: cityLabel, area: areaA })}
            className="h-12 min-w-0 flex-1 bg-transparent px-3 text-[15px] text-ink outline-none placeholder:text-ink-3"
          />
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="flex shrink-0 items-center gap-1.5 border-l border-strong bg-ink px-4 text-[14px] font-medium text-surface transition-colors duration-200 ease-bp hover:bg-ink-2 disabled:opacity-70"
          >
            {t("landing.explore")}
            <ArrowRight aria-hidden size={15} strokeWidth={1.75} />
          </button>
        </div>
        {error && (
          <p id="hero-query-error" role="alert" className="mt-1.5 text-[13px] text-avoid">
            {error}
          </p>
        )}
      </form>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[12px] text-ink-3">{t("landing.try")}</span>
        {examples.map((sample) => (
          <button
            key={sample}
            type="button"
            onClick={() => {
              setText(sample);
              setError(null);
              void submitValue(sample);
            }}
            className="rounded-bp border border-hairline bg-surface px-2 py-1 text-[12px] text-ink-2 transition-colors duration-200 ease-bp hover:border-strong hover:text-ink"
          >
            {sample}
          </button>
        ))}
      </div>

      <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button variant="primary" size="lg" onClick={() => router.push("/explore?preset=mr-a")}>
          <Play aria-hidden size={15} strokeWidth={1.75} />
          {t("landing.mrAButton")}
          <span className="font-mono text-[12.5px] font-normal">
            {formatIdr(MR_A_PRESET.budgetIdr)} / {formatUsdApprox(MR_A_PRESET.budgetIdr)}
          </span>
        </Button>
        <span className="text-[13px] text-ink-3">{t("landing.noSignup")}</span>
      </div>
    </div>
  );
}

/* ----------------------------------------------------- transparency strip */

function StripCell({
  kicker,
  value,
  body,
  href,
  linkLabel,
  badge,
}: {
  kicker: string;
  value: string;
  body: string;
  href?: string;
  linkLabel?: string;
  badge?: boolean;
}) {
  const { locale, bi } = useI18n();
  return (
    <div className="flex flex-col border-b border-hairline p-4 last:border-b-0 md:border-b-0 md:border-r md:last:border-r-0 lg:p-5">
      <p className="mono-label flex items-center gap-2 text-ink-3">
        {kicker}
        {badge && <FixtureBadge locale={locale} label={bi("Fixture", "Contoh")} />}
      </p>
      <p className="mt-2 font-mono text-[26px] font-semibold leading-none tracking-tight text-ink">{value}</p>
      <p className="mt-2 max-w-[38ch] text-[13.5px] leading-relaxed text-ink-2">{body}</p>
      {href && linkLabel && (
        <Link
          href={href}
          className="mt-3 inline-flex min-h-7 items-center gap-1 self-start text-[13px] font-medium text-blueprint underline underline-offset-4"
        >
          {linkLabel}
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.5} />
        </Link>
      )}
    </div>
  );
}

function shortSourceName(name: string): string {
  return name
    .replace(/^Meta High Resolution Settlement Layer.*$/, "Meta HRSL")
    .replace(/^BPS population projection.*$/, "BPS")
    .replace(/^OCHA COD-AB.*$/, "OCHA COD-AB")
    .replace(/^OSS-RBA \/ KBLI.*$/, "OSS KBLI")
    .replace(/^Overture Maps /, "Overture ")
    .replace(/ \(.*\)$/, "");
}

export function TransparencyStrip() {
  const { bi } = useI18n();
  const [report, setReport] = useState<MethodologyReport | null>(null);
  const [loading, setLoading] = useState(!IS_FIXTURE);

  useEffect(() => {
    let alive = true;
    api
      .methodology()
      .then((data) => {
        if (alive) setReport(data);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // The strict test when there is one: whole city blocks hidden, not random shops with visible neighbours.
  const strict = report?.spatial_cv?.status === "measured" ? report.spatial_cv : null;
  const holdout = report?.holdout ?? null;
  const measured = holdout?.status === "measured";
  const lift = strict?.headline.lift_vs_population ?? holdout?.headline.lift_vs_population ?? 0;
  // The harder comparison goes next to the flattering one: nearby business density alone can do as well.
  const activity = strict?.headline.activity_recall_pct;
  const harder =
    strict && activity !== undefined
      ? bi(
          ` Our score finds ${strict.headline.model_recall_pct}% of them; nearby business density alone finds ${activity}%.`,
          ` Skor kami menemukan ${formatDecimal(strict.headline.model_recall_pct)}%; kepadatan usaha sekitar saja ${formatDecimal(activity)}%.`,
        )
      : "";
  const sourceNames = report?.sources.map((s) => shortSourceName(s.name));
  const sourceCount = report?.sources.length ?? (IS_FIXTURE ? 4 : 7);
  const fallbackSources = IS_FIXTURE
    ? "Overture Maps · Foursquare OS · OpenStreetMap · WorldPop"
    : "Overture Places · OpenStreetMap · Meta HRSL · BPS · Overture Buildings · OCHA COD-AB · OSS KBLI";
  // Every source by name: "7 sources" next to four of them raised the question which the other three are.
  const sourceList = (sourceNames?.length ? sourceNames : fallbackSources.split(" · ")).join(" · ");

  const holdoutKicker =
    measured || !IS_FIXTURE
      ? bi("Tested on real shops", "Teruji pada toko nyata")
      : bi("Accuracy check", "Uji akurasi");

  const holdoutValue =
    measured && holdout
      ? `${formatDecimal(lift, 2)}×`
      : !IS_FIXTURE
        ? loading
          ? "…"
          : bi("Measured", "Terukur")
        : bi("Pending", "Menunggu");

  const holdoutBody =
    measured && holdout
      ? strict
        ? bi(
            `as good as population density alone at finding real shops when whole city blocks are hidden (top ${strict.headline.k}% of areas).`,
            `dibanding kepadatan penduduk saja dalam menemukan toko nyata saat satu blok kota penuh disembunyikan (${strict.headline.k}% area teratas).`,
          )
        : bi(
            `Compared with population density alone at finding real businesses we hid (${holdout.holdout_share_pct}% held out) in the top ${holdout.headline.k}% of areas.`,
            `Dibanding kepadatan penduduk saja dalam menemukan usaha nyata yang disembunyikan (${holdout.holdout_share_pct}% holdout) di ${holdout.headline.k}% area teratas.`,
          )
      : !IS_FIXTURE
        ? bi(
            "Measured by hiding 20% of real mapped businesses across 16 categories and checking how many fall in the top 25% of ranked neighborhoods.",
            "Diukur dengan menyembunyikan 20% usaha nyata di 16 kategori bisnis lalu menguji berapa banyak yang masuk di 25% area teratas.",
          )
        : bi(
            "We hide 20% of real shops and test whether our score still ranks their locations near the top.",
            "Kami menyembunyikan 20% usaha nyata lalu menguji apakah skor tetap menempatkannya di urutan atas.",
          );

  return (
    <BlueprintFrame marks className="grid md:grid-cols-3">
      <StripCell
        kicker={bi("AI that shows its work", "AI yang bisa dicek")}
        value={bi("Checked", "Dicek")}
        body={bi(
          "Scores come from open city data, not from AI. Every figure the AI writes is matched against that data; text that fails is replaced by a plain summary.",
          "Skor berasal dari data kota terbuka, bukan dari AI. Setiap angka yang ditulis AI dicocokkan dengan data itu; teks yang gagal diganti ringkasan tanpa AI.",
        )}
      />
      <StripCell
        kicker={holdoutKicker}
        value={holdoutValue}
        body={holdoutBody + harder}
        href="/methodology#holdout"
        linkLabel={bi("See the test results", "Lihat hasil pengujian")}
      />
      <StripCell
        kicker={bi("Open public data only", "Data publik terbuka")}
        value={bi(`${sourceCount} sources`, `${sourceCount} sumber`)}
        body={bi(
          `${sourceList}. Fully attributed, never scraped.`,
          `${sourceList}. Teratribusi penuh, bukan scraping.`,
        )}
        href="/methodology#data"
        linkLabel={bi("Sources & licences", "Sumber & lisensi")}
      />
    </BlueprintFrame>
  );
}

export function ModeLink({
  code,
  title,
  body,
  cta,
  href,
  className,
}: {
  code: string;
  title: string;
  body: string;
  cta: string;
  href: string;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col border border-hairline bg-surface p-4", className)}>
      <p className="font-mono text-[11px] tracking-widest text-signal-text">{code}</p>
      <h3 className="mt-1.5 text-[17px] font-semibold tracking-tight">{title}</h3>
      <p className="mt-1.5 flex-1 text-[13.5px] leading-relaxed text-ink-2">{body}</p>
      <Link href={href} className={cx(buttonClass("secondary", "sm"), "mt-3 self-start")}>
        {cta}
        <ArrowRight aria-hidden size={13} strokeWidth={1.5} />
      </Link>
    </div>
  );
}
