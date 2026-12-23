"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronDown,
  Compass,
  MapPin,
  MessageSquareText,
  Pencil,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { Button, MonoLabel, cx } from "@/components/blueprint/primitives";
import { CITY_SWITCHING, DEFAULT_CITY, cityMeta, featuredAreaNames, useCurrentCity } from "@/lib/city";
import { NEAR_ANCHOR_LABELS, intentNotes, readIntent, savePendingLaunch } from "@/lib/intent";
import { formatCoord, formatIdr, formatUsdApprox } from "@/lib/format";
import { parseArea, parseBudgetIdr, parseDistanceKm } from "@/lib/query";
import { useI18n } from "@/lib/useI18n";
import { MR_A_PRESET, useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { AppMode, BusinessType, CityProfile, IntentResult } from "@/types/citylyst";
import { PlaceSearchBox } from "./PlaceSearchBox";
import { ProfileIntake, profileSummary } from "./ProfileIntake";

const BUDGET_MIN = 5;
const BUDGET_MAX = 250;
const BUDGET_STEP = 5;
const BUDGET_PRESETS = [25, 50, 100];

type CategoryGroup = "all" | "food" | "service" | "retail";

/** Mirrors engine.ESSENTIAL_DESERT_TYPES. */
const ESSENTIAL_IDS = new Set(["pharmacy", "grocery", "laundry", "moto_repair", "barbershop"]);
const FOOD_IDS = new Set(["eatery", "coffee_shop", "bakery"]);
const RETAIL_IDS = new Set(["grocery", "pharmacy", "phone_counter", "building_supply", "pet_shop"]);

function groupForBusiness(id: string): Exclude<CategoryGroup, "all"> {
  if (FOOD_IDS.has(id)) return "food";
  if (RETAIL_IDS.has(id)) return "retail";
  return "service";
}

function rangeFill(value: number, min: number, max: number): React.CSSProperties {
  return { ["--fill" as string]: `${((value - min) / (max - min)) * 100}%` };
}

/* ----------------------------------------------------------- goal picker */

const GOALS: {
  id: AppMode;
  Icon: typeof Sparkles;
  titleEn: string;
  titleId: string;
  subEn: string;
  subId: string;
}[] = [
  {
    id: "recommend",
    Icon: Sparkles,
    titleEn: "Find ideas",
    titleId: "Cari ide usaha",
    subEn: "Start from budget",
    subId: "Mulai dari modal",
  },
  {
    id: "find_location",
    Icon: Search,
    titleEn: "Find a spot",
    titleId: "Cari lokasi",
    subEn: "Pick a business",
    subId: "Sudah tahu usaha",
  },
  {
    id: "inspect_point",
    Icon: MapPin,
    titleEn: "Check my spot",
    titleId: "Cek tempatku",
    subEn: "Have a place",
    subId: "Sudah punya tempat",
  },
  {
    id: "service_desert",
    Icon: Compass,
    titleEn: "Low rivalry",
    titleId: "Minim pesaing",
    subEn: "Missing services",
    subId: "Area belum terlayani",
  },
];

function GoalPicker({ compact = false }: { compact?: boolean }) {
  const mode = useWorkspaceStore((s) => s.mode);
  const setMode = useWorkspaceStore((s) => s.setMode);
  const { locale, bi } = useI18n();

  if (compact) {
    return (
      <div
        role="group"
        aria-label={bi("What would you like to do?", "Apa yang ingin kamu cari?")}
        className="grid grid-cols-4 gap-1 border-b border-hairline bg-canvas px-2.5 py-2"
      >
        {GOALS.map((goal) => {
          const active = goal.id === mode;
          const Icon = goal.Icon;
          const label = locale === "id" ? goal.titleId : goal.titleEn;
          return (
            <button
              key={goal.id}
              type="button"
              aria-pressed={active}
              title={locale === "id" ? `${goal.titleId} — ${goal.subId}` : `${goal.titleEn} — ${goal.subEn}`}
              onClick={() => setMode(goal.id)}
              className={cx(
                "flex flex-col items-center justify-center gap-0.5 rounded-bp border px-1 py-1.5 text-center transition-colors duration-150 ease-bp",
                active
                  ? "border-strong bg-ink text-surface"
                  : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
              )}
            >
              <Icon aria-hidden size={13} strokeWidth={1.75} />
              <span className="w-full truncate text-[10.5px] font-medium leading-tight">{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="border-b border-hairline bg-canvas px-3.5 pb-3 pt-3">
      <p className="text-[12px] font-medium text-ink-2">
        {bi("Choose how you want to start", "Pilih cara memulai")}
      </p>
      <div
        role="group"
        aria-label={bi("Choose how you want to start", "Pilih cara memulai")}
        className="mt-2 grid grid-cols-2 gap-1.5"
      >
        {GOALS.map((goal) => {
          const active = goal.id === mode;
          const Icon = goal.Icon;
          return (
            <button
              key={goal.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(goal.id)}
              className={cx(
                "flex items-start gap-2 rounded-bp border px-2.5 py-2 text-left transition-colors duration-150 ease-bp",
                active
                  ? "border-strong bg-ink text-surface"
                  : "border-hairline bg-surface text-ink hover:border-strong",
              )}
            >
              <Icon
                aria-hidden
                size={14}
                strokeWidth={1.75}
                className={cx("mt-0.5 shrink-0", active ? "text-signal" : "text-ink-3")}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-semibold leading-tight">
                  {locale === "id" ? goal.titleId : goal.titleEn}
                </span>
                <span
                  className={cx(
                    "mt-0.5 block truncate text-[11px] leading-tight",
                    active ? "text-surface/75" : "text-ink-3",
                  )}
                >
                  {locale === "id" ? goal.subId : goal.subEn}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* --------------------------------------------------------- shared fields */

function BudgetField({ stepNumber }: { stepNumber?: string }) {
  const budgetIdr = useWorkspaceStore((s) => s.budgetIdr);
  const setBudget = useWorkspaceStore((s) => s.setBudget);
  const { locale, t, bi } = useI18n();
  const id = useId();
  const millions = budgetIdr / 1e6;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          {stepNumber && (
            <span className="inline-flex size-4 items-center justify-center rounded-[2px] bg-ink font-mono text-[10px] text-surface">
              {stepNumber}
            </span>
          )}
          {t("composer.budget")}
        </label>
        {locale === "en" && <span className="font-mono text-[11px] text-ink-3">{formatUsdApprox(budgetIdr)}</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="flex h-9 w-[124px] shrink-0 items-center rounded-bp border border-hairline bg-surface focus-within:border-strong focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-blueprint">
          <span className="pl-2 font-mono text-[11px] text-ink-3">Rp</span>
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={1}
            max={5000}
            step={5}
            value={Number.isFinite(millions) ? millions : ""}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next) && next >= 0) setBudget(next * 1e6);
            }}
            className="tnum w-full min-w-0 bg-transparent px-1.5 text-right font-mono text-[13px] font-medium text-ink outline-none"
          />
          <span className="pr-2 font-mono text-[11px] text-ink-3">{bi("M", "jt")}</span>
        </div>
        <input
          type="range"
          aria-label={bi("Starting budget in million rupiah", "Modal awal dalam juta rupiah")}
          min={BUDGET_MIN}
          max={BUDGET_MAX}
          step={BUDGET_STEP}
          value={Math.min(BUDGET_MAX, Math.max(BUDGET_MIN, millions))}
          onChange={(event) => setBudget(Math.round(Number(event.target.value) / BUDGET_STEP) * BUDGET_STEP * 1e6)}
          className="bp-range"
          style={rangeFill(Math.min(BUDGET_MAX, Math.max(BUDGET_MIN, millions)), BUDGET_MIN, BUDGET_MAX)}
        />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        {BUDGET_PRESETS.map((preset) => {
          const active = Math.round(millions) === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => setBudget(preset * 1e6)}
              className={cx(
                "flex-1 rounded-bp border py-1 font-mono text-[11.5px] transition-colors duration-150 ease-bp",
                active
                  ? "border-strong bg-ink text-surface"
                  : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
              )}
            >
              Rp{preset} {bi("M", "jt")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HomeDisclosure() {
  const home = useWorkspaceStore((s) => s.home);
  const homeLabel = useWorkspaceStore((s) => s.homeLabel);
  const pinMode = useWorkspaceStore((s) => s.pinMode);
  const maxDistanceKm = useWorkspaceStore((s) => s.maxDistanceKm);
  const nearAnchorType = useWorkspaceStore((s) => s.nearAnchorType);
  const setNearAnchorType = useWorkspaceStore((s) => s.setNearAnchorType);
  const setPinMode = useWorkspaceStore((s) => s.setPinMode);
  const setHome = useWorkspaceStore((s) => s.setHome);
  const setMaxDistance = useWorkspaceStore((s) => s.setMaxDistance);
  const flyTo = useWorkspaceStore((s) => s.flyTo);
  const { t, bi } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();

  useEffect(() => {
    if (pinMode) setOpen(true);
  }, [pinMode]);

  const nearLabel = nearAnchorType ? bi(...NEAR_ANCHOR_LABELS[nearAnchorType]) : null;
  const activeSummary =
    [
      home ? `${homeLabel ?? formatCoord(home[1], home[0], 3)} · ${bi(`max ${maxDistanceKm} km`, `maks ${maxDistanceKm} km`)}` : null,
      nearLabel,
    ]
      .filter(Boolean)
      .join(" · ") || null;

  return (
    <div className="border-t border-hairline pt-2">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left"
        >
          <MapPin aria-hidden size={13} strokeWidth={1.75} className={cx("shrink-0", home ? "text-blueprint" : "text-ink-3")} />
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium text-ink">
              {bi("Search near a specific area", "Fokus dekat rumah / area tertentu")}
            </span>
            <span
              className={cx(
                "block truncate text-[11.5px]",
                home || nearAnchorType ? "font-medium text-blueprint" : "text-ink-3",
              )}
            >
              {activeSummary ?? bi("Optional — search whole city by default", "Opsional — bawaan mencari seluruh kota")}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            size={14}
            strokeWidth={1.5}
            className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", open && "rotate-180")}
          />
        </button>
        {home && !open && (
          <button
            type="button"
            onClick={() => setHome(null)}
            aria-label={bi("Remove home pin", "Hapus pin area")}
            className="flex size-7 shrink-0 items-center justify-center rounded-bp text-ink-3 hover:bg-subtle hover:text-ink"
          >
            <X aria-hidden size={13} strokeWidth={1.75} />
          </button>
        )}
      </div>
      {nearAnchorType && (
        <div className="mt-1 flex pl-[21px]">
          <span
            className="inline-flex items-center gap-1 rounded-full border border-blueprint/40 bg-surface py-0.5 pl-2 pr-0.5 text-[11.5px] font-medium text-blueprint"
            title={bi(
              "Only spots within 1 km of one of the main places of this kind on the map",
              "Hanya titik dalam 1 km dari salah satu tempat utama jenis ini di peta",
            )}
          >
            {nearLabel} · ≤1 km
            <button
              type="button"
              onClick={() => setNearAnchorType(null)}
              aria-label={bi(`Remove the condition: ${nearLabel}`, `Hapus syarat: ${nearLabel}`)}
              className="flex size-5 items-center justify-center rounded-full text-blueprint hover:bg-subtle"
            >
              <X aria-hidden size={11} strokeWidth={2} />
            </button>
          </span>
        </div>
      )}

      {open && (
        <div className="space-y-2 pb-1 pt-2">
          <PlaceSearchBox
            compact
            clearOnSelect
            placeholder={t("composer.searchPlace")}
            ariaLabel={bi("Search a place to set as your home pin", "Cari tempat untuk dijadikan pin rumah")}
            onSelect={(place) => {
              setHome(place.position, bi(`near ${place.name}`, `dekat ${place.name}`));
              flyTo(place.position, 13.8);
            }}
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={pinMode}
              onClick={() => setPinMode(!pinMode)}
              className={cx(pinMode && "border-blueprint text-blueprint")}
            >
              <MapPin aria-hidden size={13} strokeWidth={1.5} />
              {pinMode ? t("composer.tapMap") : home ? t("composer.moveHomePin") : t("composer.pinOnMap")}
            </Button>
            {home && (
              <>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-2">
                  {homeLabel ?? formatCoord(home[1], home[0], 3)}
                </span>
                <button
                  type="button"
                  onClick={() => setHome(null)}
                  aria-label={bi("Remove home pin", "Hapus pin rumah")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-bp text-ink-3 hover:bg-subtle hover:text-ink"
                >
                  <X aria-hidden size={14} strokeWidth={1.5} />
                </button>
              </>
            )}
          </div>
          {home && (
            <div>
              <div className="flex items-baseline justify-between">
                <label htmlFor={id} className="text-[12px] text-ink-2">
                  {t("composer.maxDistance")}
                </label>
                <span className="font-mono text-[12px] font-medium text-ink">{maxDistanceKm} km</span>
              </div>
              <input
                id={id}
                type="range"
                min={1}
                max={10}
                step={0.5}
                value={maxDistanceKm}
                onChange={(event) => setMaxDistance(Number(event.target.value))}
                className="bp-range"
                style={rangeFill(maxDistanceKm, 1, 10)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProfileDisclosure() {
  const profile = useWorkspaceStore((s) => s.profile);
  const { locale, t, bi } = useI18n();
  const [open, setOpen] = useState(false);
  const summary = profileSummary(profile, locale);

  return (
    <div className="border-t border-hairline pt-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-8 w-full items-center gap-2 text-left"
      >
        <SlidersHorizontal
          aria-hidden
          size={13}
          strokeWidth={1.75}
          className={cx("shrink-0", summary ? "text-signal-text" : "text-ink-3")}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-medium text-ink">{t("composer.personalize")}</span>
          <span className={cx("block truncate text-[11.5px]", summary ? "text-ink-2" : "text-ink-3")}>
            {summary || bi("Optional — skills, time, risk & income goal", "Opsional — keahlian, waktu, risiko & target")}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          size={14}
          strokeWidth={1.5}
          className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="pb-1 pt-2.5">
          <ProfileIntake />
        </div>
      )}
    </div>
  );
}

function RunButton({ label, disabled, onRun }: { label: string; disabled?: boolean; onRun?: () => void }) {
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const run = useWorkspaceStore((s) => s.run);
  const cancelRun = useWorkspaceStore((s) => s.cancelRun);
  const { t } = useI18n();
  if (runStatus === "running") {
    return (
      <Button variant="secondary" className="w-full" onClick={cancelRun}>
        <Square aria-hidden size={12} strokeWidth={1.75} />
        {t("composer.stopSearch")}
      </Button>
    );
  }
  return (
    <Button variant="primary" className="w-full" disabled={disabled} onClick={() => (onRun ? onRun() : void run())}>
      <Play aria-hidden size={13} strokeWidth={1.75} />
      {label}
    </Button>
  );
}

/* ---------------------------------------------------------------- M1 form */

function RecommendForm({ city }: { city: CityProfile | null }) {
  const cityId = useCurrentCity();
  const queryText = useWorkspaceStore((s) => s.queryText);
  const budgetIdr = useWorkspaceStore((s) => s.budgetIdr);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const setQueryText = useWorkspaceStore((s) => s.setQueryText);
  const setBudget = useWorkspaceStore((s) => s.setBudget);
  const setHome = useWorkspaceStore((s) => s.setHome);
  const setMaxDistance = useWorkspaceStore((s) => s.setMaxDistance);
  const applyMrAPreset = useWorkspaceStore((s) => s.applyMrAPreset);
  const applyIntent = useWorkspaceStore((s) => s.applyIntent);
  const clearBusinessPreference = useWorkspaceStore((s) => s.clearBusinessPreference);
  const run = useWorkspaceStore((s) => s.run);
  const { locale, t, bi, bizName } = useI18n();
  const [noteOpen, setNoteOpen] = useState(() => queryText.trim().length > 0);
  const [understood, setUnderstood] = useState<string[]>([]);
  const [otherCity, setOtherCity] = useState<{ id: string; intent: IntentResult; text: string } | null>(null);
  const textId = useId();
  const parseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const parseSeq = useRef(0);
  /** A note typed but not read yet. A search started now has to read it first. */
  const unread = useRef<string | null>(null);
  const [reading, setReading] = useState(false);
  const exampleArea = featuredAreaNames(cityId, city?.featured_areas)[0] ?? cityMeta(cityId).label;

  useEffect(() => {
    if (queryText.trim().length > 0) setNoteOpen(true);
  }, [queryText]);

  useEffect(
    () => () => {
      if (parseTimer.current) clearTimeout(parseTimer.current);
    },
    [],
  );

  function handleText(text: string) {
    setQueryText(text);
    // Instant local read (digits, words, area names), then the backend's fuller read once typing pauses.
    const notes: string[] = [];
    const budget = parseBudgetIdr(text);
    if (budget) {
      setBudget(budget);
      notes.push(formatIdr(budget));
    }
    const area = city ? parseArea(text, city.area_names) : null;
    if (area) {
      setHome(area.position, bi(`near ${area.name}`, `dekat ${area.name}`));
      notes.push(bi(`near ${area.name}`, `dekat ${area.name}`));
    }
    const km = parseDistanceKm(text);
    if (km) {
      setMaxDistance(Math.min(10, Math.max(1, km)));
      notes.push(bi(`max ${km} km`, `maks ${km} km`));
    }
    setUnderstood(notes);
    setOtherCity(null);
    if (parseTimer.current) clearTimeout(parseTimer.current);
    parseSeq.current += 1; // whatever is still being read belongs to an older sentence
    if (!text.trim()) {
      unread.current = null;
      clearBusinessPreference();
      return;
    }
    unread.current = text;
    parseTimer.current = setTimeout(() => void readNote(text), 450);
  }

  /** Reads the note into the form. False when the search should wait: the note is about another city. */
  async function readNote(text: string): Promise<boolean> {
    if (parseTimer.current) clearTimeout(parseTimer.current);
    const seq = ++parseSeq.current;
    const intent = await readIntent(text, cityId, city?.area_names);
    if (seq !== parseSeq.current) return false; // a newer keystroke owns the chips
    unread.current = null;
    if (intent.city_id && intent.city_source === "text" && intent.city_id !== cityId) {
      setOtherCity({ id: intent.city_id, intent, text });
      return false;
    }
    applyIntent(intent, { switchMode: false });
    setUnderstood(intentNotes(intent, locale, (id) => bizName(id, id)));
    return true;
  }

  /** Someone quick on the button used to search on half a sentence: the budget was in, the business was not. */
  async function submit() {
    if (reading) return;
    if (unread.current !== null) {
      setReading(true);
      const ready = await readNote(unread.current);
      setReading(false);
      if (!ready) return;
    }
    await run();
  }

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-snug text-ink-2">
        {bi(
          `Enter your starting budget to see the top 5 business opportunities in ${cityMeta(cityId).label}.`,
          `Masukkan modal awalmu untuk melihat 5 peluang usaha teratas di ${cityMeta(cityId).label}.`,
        )}
      </p>

      <BudgetField />

      <div className="space-y-2">
        <HomeDisclosure />
        <ProfileDisclosure />

        {/* Optional natural-language note */}
        <div className="border-t border-hairline pt-2">
          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            aria-expanded={noteOpen}
            className="flex min-h-8 w-full items-center gap-2 text-left"
          >
            <MessageSquareText
              aria-hidden
              size={13}
              strokeWidth={1.75}
              className={cx("shrink-0", queryText.trim() ? "text-ink" : "text-ink-3")}
            />
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-medium text-ink">
                {bi("Add a custom note", "Tulis rencana / catatan bebas")}
              </span>
              <span className="block truncate text-[11.5px] text-ink-3">
                {queryText.trim() || bi("Optional — e.g. near a campus or quiet street", "Opsional — mis. dekat kampus atau jalan ramai")}
              </span>
            </span>
            <ChevronDown
              aria-hidden
              size={14}
              strokeWidth={1.5}
              className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", noteOpen && "rotate-180")}
            />
          </button>
          {noteOpen && (
            <div className="pb-1 pt-2">
              <label htmlFor={textId} className="sr-only">
                {t("composer.recommendLabel")}
              </label>
              <textarea
                id={textId}
                rows={2}
                value={queryText}
                onChange={(event) => handleText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
                }}
                placeholder={bi(
                  `e.g. I have Rp50M, want a food business near ${exampleArea}, max 3 km, not laundry`,
                  `mis. Modal 50 juta, mau buka kuliner dekat ${exampleArea}, maks 3 km, bukan laundry`,
                )}
                className="block w-full resize-none rounded-bp border border-hairline bg-surface px-2.5 py-2 text-[13px] leading-snug text-ink placeholder:text-ink-3 focus:border-strong"
              />
              {understood.length > 0 && (
                <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-ink-3">
                  {bi("Detected:", "Terbaca:")}
                  {understood.map((note) => (
                    <span
                      key={note}
                      className="rounded-bp border border-hairline bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-2"
                    >
                      {note}
                    </span>
                  ))}
                </p>
              )}
              {otherCity && (
                <p role="status" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-2">
                  {bi(
                    `This note is about ${cityMeta(otherCity.id).label}.`,
                    `Catatan ini menyebut ${cityMeta(otherCity.id).label}.`,
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      savePendingLaunch(otherCity.id, otherCity.text, otherCity.intent);
                      window.location.assign(`/explore?city=${encodeURIComponent(otherCity.id)}&run=1`);
                    }}
                    className="rounded-bp border border-strong bg-surface px-1.5 py-0.5 font-medium text-ink hover:bg-subtle"
                  >
                    {bi(`Switch to ${cityMeta(otherCity.id).label} & run`, `Pindah ke ${cityMeta(otherCity.id).label} & jalankan`)}
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-2 pt-0.5">
        <RunButton
          label={reading ? bi("Reading your note…", "Membaca catatanmu…") : t("composer.recommendBtn")}
          disabled={budgetIdr <= 0 || reading}
          onRun={() => void submit()}
        />
        {runStatus === "idle" && (
          <button
            type="button"
            onClick={() => {
              if (CITY_SWITCHING && cityId !== DEFAULT_CITY) {
                window.location.assign(`/explore?city=${DEFAULT_CITY}&preset=mr-a`);
                return;
              }
              applyMrAPreset();
              setUnderstood([]);
              void useWorkspaceStore.getState().run();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-bp border border-dashed border-hairline bg-canvas px-3 py-2 text-left transition-colors hover:border-strong"
          >
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-ink">
                {bi("New here? Try Mr. A's Rp50M story", "Baru mencoba? Lihat contoh Pak A")}
              </span>
              <span className="block text-[11px] text-ink-3">
                {bi(`Pre-filled ${MR_A_PRESET.label} example`, "Langsung simulasi modal pesangon Rp50 juta")}
              </span>
            </span>
            <Play aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-signal-text" />
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- M3 form */

/** "Check my spot" is for a place someone has, so it asks whether they own it: that decides the rent in every figure. */
function PremisesChoice() {
  const owns = useWorkspaceStore((s) => s.profile.assets?.includes("owns_space") ?? false);
  const toggleAsset = useWorkspaceStore((s) => s.toggleAsset);
  const { bi } = useI18n();
  const options = [
    { own: true, label: bi("I own it (no rent)", "Milik sendiri (sewa Rp0)") },
    { own: false, label: bi("I would rent it", "Masih menyewa") },
  ];
  return (
    <div>
      <p className="text-[13px] font-semibold text-ink">{bi("Is the place yours?", "Tempatnya milik sendiri?")}</p>
      <div role="group" aria-label={bi("Is the place yours?", "Tempatnya milik sendiri?")} className="mt-1.5 grid grid-cols-2 gap-1.5">
        {options.map((option) => (
          <button
            key={String(option.own)}
            type="button"
            aria-pressed={owns === option.own}
            onClick={() => {
              if (owns !== option.own) toggleAsset("owns_space");
            }}
            className={cx(
              "rounded-bp border px-2 py-1.5 text-[12px] font-medium transition-colors duration-150 ease-bp",
              owns === option.own ? "border-strong bg-ink text-surface" : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function InspectForm({ city }: { city: CityProfile | null }) {
  const cityId = useCurrentCity();
  const flyTo = useWorkspaceStore((s) => s.flyTo);
  const inspectPoint = useWorkspaceStore((s) => s.inspectPoint);
  const inspectAt = useWorkspaceStore((s) => s.inspectAt);
  const result = useWorkspaceStore((s) => s.result);
  const { bi } = useI18n();

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-snug text-ink-2">
        {bi(
          "Already have a shop-house, garage, or empty lot? Search its landmark or tap directly on the map.",
          "Sudah punya ruko, garasi, atau lahan? Cari nama area di bawah atau klik langsung titiknya di peta.",
        )}
      </p>

      <div>
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <span className="inline-flex size-4 items-center justify-center rounded-[2px] bg-ink font-mono text-[10px] text-surface">
            1
          </span>
          {bi("Pick your spot", "Pilih titik lokasi")}
        </p>
        <PlaceSearchBox
          placeholder={bi(
            `Search area or landmark, e.g. ${featuredAreaNames(cityId, city?.featured_areas).slice(0, 2).join(", ")}…`,
            `Cari kelurahan atau landmark, mis. ${featuredAreaNames(cityId, city?.featured_areas).slice(0, 2).join(", ")}…`,
          )}
          ariaLabel={bi("Search neighborhood or landmark to inspect", "Cari kelurahan atau landmark untuk dicek")}
          className="mt-1.5"
          onSelect={(place) => {
            flyTo(place.position, 14.3, 15);
            void inspectAt(place.position);
          }}
        />
        <p className="mt-1.5 text-[11.5px] text-ink-3">
          {inspectPoint
            ? bi(
                `Selected: ${result?.inspected_point?.area_name ?? formatCoord(inspectPoint[1], inspectPoint[0], 3)}. Click another spot on the map to move it.`,
                `Titik terpilih: ${result?.inspected_point?.area_name ?? formatCoord(inspectPoint[1], inspectPoint[0], 3)}. Klik titik lain di peta untuk memindahkan.`,
              )
            : bi("Or click any spot directly on the map.", "Atau langsung klik titik mana saja di peta.")}
        </p>
      </div>

      <BudgetField stepNumber="2" />
      <PremisesChoice />
      <ProfileDisclosure />

      {inspectPoint && (
        <Button variant="secondary" className="w-full" onClick={() => void inspectAt(inspectPoint)}>
          <Play aria-hidden size={13} strokeWidth={1.75} />
          {bi("Update results for this spot", "Perbarui hasil untuk titik ini")}
        </Button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- M4 form */

function DesertForm({ businessTypes }: { businessTypes: BusinessType[] }) {
  const desertBusinessId = useWorkspaceStore((s) => s.desertBusinessId);
  const runServiceDeserts = useWorkspaceStore((s) => s.runServiceDeserts);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const { t, bi, bizShort } = useI18n();
  // Daily needs first (what "all essential services" scans), then the other businesses one by one.
  const essentials = businessTypes
    .filter((b) => b.competition_pattern === "dispersed")
    .sort((a, b) => Number(ESSENTIAL_IDS.has(b.id)) - Number(ESSENTIAL_IDS.has(a.id)));

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-snug text-ink-2">
        {bi(
          "Find busy residential neighborhoods where everyday services (like a pharmacy, laundry, or repair shop) are still missing.",
          "Temukan permukiman padat warga yang belum tercatat memiliki layanan harian seperti apotek, laundry, atau bengkel.",
        )}
      </p>

      <div>
        <p className="text-[13px] font-semibold text-ink">
          {bi("Which everyday service?", "Pilih kebutuhan harian")}
        </p>
        <div
          role="group"
          aria-label={bi("Everyday service category", "Kategori kebutuhan harian")}
          className="mt-1.5 grid grid-cols-2 gap-1.5"
        >
          <button
            type="button"
            aria-pressed={desertBusinessId === null}
            disabled={runStatus === "running"}
            onClick={() => void runServiceDeserts(null)}
            className={cx(
              "col-span-2 rounded-bp border px-2.5 py-2 text-left transition-colors duration-150 ease-bp",
              desertBusinessId === null
                ? "border-strong bg-ink text-surface"
                : "border-hairline bg-surface hover:border-strong",
            )}
          >
            <span className="block text-[12.5px] font-semibold">{t("composer.allEssential")}</span>
            <span
              className={cx(
                "mt-0.5 block text-[11px]",
                desertBusinessId === null ? "text-surface/75" : "text-ink-3",
              )}
            >
              {bi("Pharmacy, groceries, laundry, motorbike repair, haircut", "Apotek, kelontong, laundry, bengkel motor, pangkas rambut")}
            </span>
          </button>
          {essentials.map((b) => {
            const active = b.id === desertBusinessId;
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={active}
                disabled={runStatus === "running"}
                onClick={() => void runServiceDeserts(b.id)}
                className={cx(
                  "rounded-bp border px-2.5 py-1.5 text-left transition-colors duration-150 ease-bp",
                  active ? "border-strong bg-ink text-surface" : "border-hairline bg-surface hover:border-strong",
                )}
              >
                <span className="block truncate text-[12.5px] font-medium leading-tight">
                  {bizShort(b.id, b.short_name)}
                </span>
                <span className={cx("block text-[10.5px]", active ? "text-surface/75" : "text-ink-3")}>
                  {bi(`0 within ${b.catchment_radius_m} m`, `0 dlm ${b.catchment_radius_m} m`)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <BudgetField />
      <HomeDisclosure />
      <ProfileDisclosure />
      <RunButton label={bi("Scan underserved areas", "Cari area minim pesaing")} />
    </div>
  );
}

/* ---------------------------------------------------------------- M2 form */

function FindForm({ businessTypes }: { businessTypes: BusinessType[] }) {
  const findBusinessId = useWorkspaceStore((s) => s.findBusinessId);
  const findLocationsFor = useWorkspaceStore((s) => s.findLocationsFor);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const { bi, bizShort } = useI18n();
  const [group, setGroup] = useState<CategoryGroup>("all");

  const groups: { id: CategoryGroup; label: string }[] = [
    { id: "all", label: bi(`All (${businessTypes.length})`, `Semua (${businessTypes.length})`) },
    { id: "food", label: bi("Food", "Kuliner") },
    { id: "service", label: bi("Services", "Jasa") },
    { id: "retail", label: bi("Shops", "Toko") },
  ];

  const visible =
    group === "all" ? businessTypes : businessTypes.filter((b) => groupForBusiness(b.id) === group);

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-snug text-ink-2">
        {bi(
          "Pick the business you want to open. We will show areas with strong demand and fewer rivals than similar areas.",
          "Pilih jenis usaha yang ingin kamu buka. Kami tunjukkan lokasi dengan permintaan tinggi dan pesaing lebih sedikit dari area mirip.",
        )}
      </p>

      <div>
        <div role="tablist" aria-label={bi("Filter business categories", "Filter kategori usaha")} className="flex gap-1">
          {groups.map((g) => {
            const active = group === g.id;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setGroup(g.id)}
                className={cx(
                  "flex-1 rounded-bp border py-1 text-[11.5px] font-medium transition-colors duration-150 ease-bp",
                  active
                    ? "border-strong bg-ink text-surface"
                    : "border-hairline bg-canvas text-ink-2 hover:border-strong hover:text-ink",
                )}
              >
                {g.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={bi("Business type", "Jenis usaha")}
          className="mt-2 grid grid-cols-2 gap-1.5"
        >
          {visible.map((b) => {
            const active = b.id === findBusinessId;
            const minLabel = formatIdr(b.capital_min_idr).replace(/^IDR\s*/, "Rp");
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={active}
                disabled={runStatus === "running"}
                onClick={() => void findLocationsFor(b.id)}
                className={cx(
                  "rounded-bp border px-2.5 py-2 text-left transition-colors duration-150 ease-bp",
                  active ? "border-strong bg-ink text-surface" : "border-hairline bg-surface hover:border-strong",
                )}
              >
                <span className="block truncate text-[12.5px] font-medium leading-tight">
                  {bizShort(b.id, b.short_name)}
                </span>
                <span className={cx("mt-0.5 block text-[10.5px]", active ? "text-surface/75" : "text-ink-3")}>
                  {bi("From", "Mulai")} {minLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <BudgetField />
      <HomeDisclosure />
      <ProfileDisclosure />
    </div>
  );
}

/* --------------------------------------------------------------- composer */

export function QueryComposer({
  city,
  businessTypes,
}: {
  city: CityProfile | null;
  businessTypes: BusinessType[];
}) {
  const mode = useWorkspaceStore((s) => s.mode);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const lastRequest = useWorkspaceStore((s) => s.lastRequest);
  const homeLabel = useWorkspaceStore((s) => s.homeLabel);
  const { locale, bi, bizName } = useI18n();
  const [collapsed, setCollapsed] = useState(false);

  // After a recommend or service_desert run starts, fold the form away so results get the room.
  useEffect(() => {
    if ((mode === "recommend" || mode === "service_desert") && runStatus === "running") setCollapsed(true);
    if (runStatus === "idle" || runStatus === "error") setCollapsed(false);
  }, [mode, runStatus]);

  if ((mode === "recommend" || mode === "service_desert") && collapsed && lastRequest) {
    const profile = profileSummary(lastRequest.profile, locale);
    return (
      <section aria-label={bi("Your search", "Pencarianmu")} className="border-b border-hairline">
        <GoalPicker compact />
        <div className="flex items-start gap-2 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <MonoLabel as="p">{bi("Active search", "Pencarian aktif")}</MonoLabel>
            <p className="mt-0.5 font-mono text-[12.5px] leading-snug text-ink">
              {formatIdr(lastRequest.budget_idr)} · {cityMeta(lastRequest.city).label}
              {lastRequest.home
                ? bi(
                    ` · ${homeLabel ?? "near pin"}, max ${lastRequest.max_distance_km} km`,
                    ` · ${homeLabel ?? "dekat pin"}, maks ${lastRequest.max_distance_km} km`,
                  )
                : ""}
              {lastRequest.near_anchor_type ? ` · ${bi(...NEAR_ANCHOR_LABELS[lastRequest.near_anchor_type])}` : ""}
              {(lastRequest.preferred_business_ids?.length ?? 0) > 3
                ? ` · ${lastRequest.preferred_business_ids?.length} ${bi("business types", "jenis usaha")}`
                : (lastRequest.preferred_business_ids ?? []).map((id) => ` · ${bizName(id, id)}`)}
            </p>
            {profile && <p className="mt-0.5 truncate text-[12px] text-ink-3">{profile}</p>}
          </div>
          <Button size="sm" variant="secondary" onClick={() => setCollapsed(false)}>
            <Pencil aria-hidden size={12} strokeWidth={1.5} />
            {bi("Edit", "Ubah")}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={bi("Your search", "Pencarianmu")} className="border-b border-hairline">
      <GoalPicker />
      <div className="px-3.5 py-3">
        {mode === "recommend" && <RecommendForm city={city} />}
        {mode === "inspect_point" && <InspectForm city={city} />}
        {mode === "find_location" && <FindForm businessTypes={businessTypes} />}
        {mode === "service_desert" && <DesertForm businessTypes={businessTypes} />}
      </div>
    </section>
  );
}
