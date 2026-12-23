"use client";

import {
  BadgeConfidence,
  BadgeFit,
  BlueprintFrame,
  Button,
  CurrencyDisplay,
  FixtureBadge,
  HumanUnderline,
  MonoLabel,
  SectionHeading,
  SourceTag,
} from "@/components/blueprint/primitives";
import { DualScoreMeters } from "@/components/charts/DualScoreMeters";
import { TopNav } from "@/components/layout/TopNav";
import { GAP_STOPS } from "@/components/map/layers";
import { PlaygroundInteractive } from "@/components/playground/PlaygroundInteractive";
import type { SpotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";

export function PlaygroundContent() {
  const { locale } = useI18n();

  const swatches: { token: string; hex: string; role: string; dark?: boolean }[] = [
    { token: "--bg-canvas", hex: "#F6F4EF", role: "Canvas" },
    { token: "--bg-surface", hex: "#FDFCFA", role: "Panels, cards" },
    { token: "--bg-subtle", hex: "#EDEAE2", role: "Table heads, tracks" },
    { token: "--border-hairline", hex: "#D8D3C8", role: "1px blueprint lines" },
    { token: "--ink-primary", hex: "#161513", role: "Titles, numbers", dark: true },
    { token: "--ink-secondary", hex: "#57534E", role: "Body copy", dark: true },
    { token: "--ink-muted", hex: "#6B655C", role: "Technical labels (AA)", dark: true },
    { token: "--signal-orange", hex: "#E85A2A", role: "CTA, high gap" },
    { token: "--signal-orange-text", hex: "#B8370E", role: "Orange as text (AA)", dark: true },
    { token: "--signal-orange-soft", hex: "#FDECE6", role: "Lead card" },
    { token: "--blueprint-blue", hex: "#2457C5", role: "Anchors, links", dark: true },
    { token: "--status-fit", hex: "#16794F", role: "Good fit / high", dark: true },
    { token: "--status-warn", hex: "#B86E00", role: "Conditional (marks)", dark: true },
    { token: "--status-avoid", hex: "#B83227", role: "Avoid / low", dark: true },
  ];

  return (
    <div className="min-h-dvh">
      <TopNav />
      <main className="mx-auto max-w-[1180px] space-y-10 px-4 py-8 sm:px-6">
        <header>
          <MonoLabel tone="signal">{"Internal · design system"}</MonoLabel>
          <h1 className="mt-2 text-[32px] font-bold tracking-[-0.03em]">
            Urban Blueprint <HumanUnderline>{"primitives"}</HumanUnderline>
          </h1>
          <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-ink-2">
            {"Warm drafting paper, hairline borders, signal orange, and two type families: Plus Jakarta Sans for reading, JetBrains Mono for anything technical."}
          </p>
        </header>

        <section>
          <SectionHeading index="A" title={"Colour tokens"} />
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {swatches.map((swatch) => (
              <li key={swatch.token} className="border border-hairline bg-surface">
                <div
                  className="flex h-14 items-end p-1.5 font-mono text-[10px]"
                  style={{ background: `var(${swatch.token})`, color: swatch.dark ? "#FDFCFA" : "#161513" }}
                >
                  {swatch.hex}
                </div>
                <div className="p-1.5">
                  <p className="truncate font-mono text-[10px] text-ink">{swatch.token}</p>
                  <p className="text-[11.5px] leading-snug text-ink-2">{swatch.role}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 border border-hairline bg-surface p-3">
            <MonoLabel>{"Opportunity gap ramp"}</MonoLabel>
            <div className="mt-2 flex">
              {GAP_STOPS.map((stop) => (
                <div key={stop.gap} className="flex-1">
                  <div className="h-6" style={{ background: `rgb(${stop.color.join(" ")})` }} />
                  <p className="mt-1 text-center font-mono text-[10.5px] text-ink-2">{stop.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section>
          <SectionHeading index="B" title={"Typography"} />
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <BlueprintFrame className="p-4">
              <MonoLabel>{"Plus Jakarta Sans · UI and editorial"}</MonoLabel>
              <p className="mt-2 text-[34px] font-bold leading-none tracking-[-0.03em]">
                {"Find what is missing."}
              </p>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
                {"Body copy stays calm and readable in dense panels. ₹10L in Chennai, near T. Nagar."}
              </p>
            </BlueprintFrame>
            <BlueprintFrame className="p-4">
              <MonoLabel>{"JetBrains Mono · tabular technical data"}</MonoLabel>
              <p className="mt-2 font-mono text-[34px] font-semibold leading-none">86/100 · +3.4</p>
              <p className="mt-3 font-mono text-[12px] leading-relaxed text-ink-2">
                {"H3 8964a4c2a3fffff · NIC 2008 96100 · 500m · 42/day · 0.84%"}
                <br />
                {"1,111,111.11 / 8,888,888.88 — digits align in columns"}
              </p>
            </BlueprintFrame>
          </div>
        </section>

        <section>
          <SectionHeading index="C" title={"Frames, badges and provenance tags"} />
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <BlueprintFrame marks className="p-4">
              <MonoLabel>BlueprintFrame · marks</MonoLabel>
              <p className="mt-2 text-[14px] text-ink-2">
                {"Corner registration marks are reserved for hero cards and key panels."}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <BadgeFit level="good_fit" locale={locale} />
                <BadgeFit level="conditional_fit" locale={locale} />
                <BadgeFit level="low_fit" locale={locale} />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <BadgeConfidence level="high" locale={locale} />
                <BadgeConfidence level="medium" locale={locale} />
                <BadgeConfidence level="low" locale={locale} />
              </div>
            </BlueprintFrame>
            <BlueprintFrame marks strong tone="soft" className="p-4">
              <MonoLabel tone="ink">BlueprintFrame · strong · soft</MonoLabel>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <SourceTag source="Overture" asOf="2026-10" locale={locale} />
                <SourceTag source="WorldPop" asOf="2025" locale={locale} />
                <SourceTag source="assumption" locale={locale} />
                <FixtureBadge locale={locale} />
              </div>
              <p className="mt-3 text-[14px]">
                {"Budget"} <CurrencyDisplay inr={1_000_000} className="text-[14px]" />
              </p>
              <p className="mt-1 text-[14px]">
                {"Ticket"} <CurrencyDisplay inr={180} compact={false} className="text-[14px]" />
              </p>
            </BlueprintFrame>
          </div>
        </section>

        <section>
          <SectionHeading index="D" title={"Controls and micro-sounds"} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary">{"Primary action"}</Button>
            <Button variant="secondary">{"Secondary"}</Button>
            <Button variant="ghost">{"Ghost"}</Button>
            <Button variant="primary" disabled>
              {"Disabled"}
            </Button>
          </div>
          <PlaygroundInteractive />
        </section>

        <section>
          <SectionHeading index="E" title={"Dual score meters"} />
          <div className="mt-3 max-w-[400px]">
            <DualScoreMeters
              locale={locale}
              businessLabel="laundry"
              figures={{ demand: 86, existing: 1, expected: 5.1, room: "roomier", inputs: { catchment_population: 9200 } } as SpotFigures}
              density={{ city_residents_per_business: 10100 }}
            />
            <p className="mt-2 text-[12px] text-ink-3">
              {"Sample values for layout only."}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
