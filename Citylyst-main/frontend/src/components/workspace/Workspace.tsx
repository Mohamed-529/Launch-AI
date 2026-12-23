"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { AgentSynthesis, AgentTimeline } from "@/components/agent/AgentTimeline";
import { FollowUpBar } from "@/components/agent/FollowUpBar";
import { QueryComposer } from "@/components/agent/QueryComposer";
import { cx } from "@/components/blueprint/primitives";
import { TopNav } from "@/components/layout/TopNav";
import { CityBenchmarkModal } from "@/components/results/CityBenchmarkModal";
import { CompareModal } from "@/components/results/CompareModal";
import { InspectorDrawer } from "@/components/results/InspectorDrawer";
import { RecommendationList } from "@/components/results/RecommendationList";
import { ShortlistModal } from "@/components/results/ShortlistModal";
import { CITY_SWITCHING, DEFAULT_CITY, cityMeta, currentCity } from "@/lib/city";
import { api } from "@/lib/api/client";
import { useIsDesktop, useMounted, usePrefersReducedMotion, useWebGl } from "@/lib/hooks";
import { intentNotice, takePendingLaunch } from "@/lib/intent";
import { decodeSharePayload } from "@/lib/shareSpot";
import { localizeReadinessReason } from "@/lib/i18nData";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { BusinessType, CityProfile } from "@/types/citylyst";

function CityMapLoading() {
  const { bi } = useI18n();
  return (
    <div className="bp-grid flex h-full w-full items-center justify-center bg-canvas">
      <p className="mono-label bp-pulse text-ink-3">{bi("Loading map canvas…", "Memuat kanvas peta…")}</p>
    </div>
  );
}

const CityMapCanvas = dynamic(() => import("@/components/map/CityMapCanvas"), {
  ssr: false,
  loading: () => <CityMapLoading />,
});

const EASE = [0.22, 1, 0.36, 1] as const;

type SheetTab = "search" | "results" | "inspector" | "ai";
type SheetSnap = "peek" | "half" | "full";

const SNAP_HEIGHT: Record<SheetSnap, string> = {
  peek: "92px",
  half: "52dvh",
  full: "calc(100dvh - 148px)",
};

/** Some forms stay open above the results (check my spot). When a run ends below the fold, bring the answer up. */
function ResultsAnchor() {
  const ref = useRef<HTMLDivElement>(null);
  const done = useWorkspaceStore((s) => s.runStatus === "done" && s.result !== null);
  useEffect(() => {
    const anchor = ref.current;
    const scroller = anchor?.closest("aside");
    if (!done || !anchor || !scroller) return;
    const top = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (top > scroller.clientHeight * 0.45) scroller.scrollTo({ top: scroller.scrollTop + top, behavior: "smooth" });
  }, [done]);
  return <div ref={ref} aria-hidden />;
}

/** Says what the sentence asked for that the results cannot answer, above the results themselves. */
function IntentNote() {
  const intent = useWorkspaceStore((s) => s.lastIntent);
  const budgetIdr = useWorkspaceStore((s) => s.lastRequest?.budget_idr ?? s.budgetIdr);
  const ready = useWorkspaceStore((s) => s.result !== null || s.runStatus === "running");
  const { locale } = useI18n();
  const setCityBenchmarkOpen = useWorkspaceStore((s) => s.setCityBenchmarkOpen);
  const text = intent && ready ? intentNotice(locale, intent, budgetIdr) : null;
  const otherCities = ready ? (intent?.other_city_ids ?? []).map((id) => cityMeta(id).label) : [];
  if (!text && otherCities.length === 0) return null;
  return (
    <div role="status" className="border-b border-hairline border-l-2 border-l-signal bg-canvas px-3.5 py-2.5 text-[12.5px] leading-snug text-ink">
      {text && <p>{text}</p>}
      {otherCities.length > 0 && (
        <p>
          {locale === "id"
            ? `Kamu juga menyebut ${otherCities.join(" dan ")}. Hasil di bawah untuk ${cityMeta().label}. `
            : `You also mentioned ${otherCities.join(" and ")}. The results below are for ${cityMeta().label}. `}
          <button type="button" onClick={() => setCityBenchmarkOpen(true)} className="font-medium text-blueprint underline underline-offset-2">
            {locale === "id" ? "Bandingkan kotanya" : "Compare the cities"}
          </button>
        </p>
      )}
    </div>
  );
}

function LeftPanel({ city, businessTypes }: { city: CityProfile | null; businessTypes: BusinessType[] }) {
  return (
    <>
      <QueryComposer city={city} businessTypes={businessTypes} />
      <ResultsAnchor />
      <IntentNote />
      <AgentTimeline />
      <AgentSynthesis />
      <RecommendationList />
    </>
  );
}

/** Tabs over the right column when both the spot details and the chat have something to show. */
function RightPanelTabs() {
  const discussionOpen = useWorkspaceStore((s) => s.discussionOpen);
  const setDiscussionOpen = useWorkspaceStore((s) => s.setDiscussionOpen);
  const count = useWorkspaceStore((s) => s.discussionMessages.length);
  const { bi } = useI18n();
  const tabs = [
    { id: "details", label: bi("Spot details", "Rincian lokasi"), active: !discussionOpen },
    { id: "chat", label: `Citylyst AI${count ? ` (${count})` : ""}`, active: discussionOpen },
  ];
  return (
    <div role="tablist" aria-label={bi("Right panel", "Panel kanan")} className="flex shrink-0 border-b border-hairline bg-surface px-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.active}
          onClick={() => setDiscussionOpen(tab.id === "chat")}
          className={cx(
            "-mb-px h-9 flex-1 border-b-2 px-2 text-[12.5px] font-medium transition-colors",
            tab.active ? "border-signal text-ink" : "border-transparent text-ink-3 hover:text-ink",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function MobileSheet({
  city,
  businessTypes,
  mapless,
}: {
  city: CityProfile | null;
  businessTypes: BusinessType[];
  /** No WebGL, so no map: the panel takes the whole screen instead of leaving half of it blank. */
  mapless: boolean;
}) {
  const selected = useWorkspaceStore((s) => s.selected);
  const discussionOpen = useWorkspaceStore((s) => s.discussionOpen);
  const setDiscussionOpen = useWorkspaceStore((s) => s.setDiscussionOpen);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const result = useWorkspaceStore((s) => s.result);
  const resultNonce = useWorkspaceStore((s) => s.resultNonce);
  const pinMode = useWorkspaceStore((s) => s.pinMode);
  const openStepId = useWorkspaceStore((s) => s.openStepId);
  const { bi } = useI18n();
  const [tab, setTab] = useState<SheetTab>("search");
  const [snap, setSnap] = useState<SheetSnap>("half");
  const dragStart = useRef<number | null>(null);

  // A question sent from the results or details tab opens the chat tab, where the answer streams in.
  useEffect(() => {
    if (discussionOpen) {
      setTab("ai");
      setSnap((current) => (current === "peek" ? "half" : current));
    }
  }, [discussionOpen]);

  // Follow the flow: results when a run lands, details when something is picked, steps when a citation is clicked.
  useEffect(() => {
    if (selected) {
      setTab("inspector");
      setSnap("half");
    }
  }, [selected]);
  useEffect(() => {
    if (runStatus === "running") {
      setTab("search");
      setSnap("half");
    } else if (runStatus === "done" && useWorkspaceStore.getState().result) {
      setTab("results");
      setSnap("half");
    }
    // Keyed on resultNonce, not the result: a language switch rewrites the summary of the same run, and the
    // sheet then stays on whatever tab is open.
  }, [runStatus, resultNonce]);
  // Out of the way while the person aims at the map, then back where it was: once the pin is down they go on with
  // the form (distance, then run), which a sheet left at peek hid behind its tab row.
  const snapBeforePin = useRef<SheetSnap | null>(null);
  useEffect(() => {
    if (pinMode) {
      setSnap((current) => {
        snapBeforePin.current = current;
        return "peek";
      });
    } else if (snapBeforePin.current) {
      const previous = snapBeforePin.current;
      snapBeforePin.current = null;
      setSnap(previous === "peek" ? "half" : previous);
    }
  }, [pinMode]);
  useEffect(() => {
    if (openStepId) {
      setTab("search");
      setSnap("full");
    }
  }, [openStepId]);

  const order: SheetSnap[] = ["peek", "half", "full"];
  const step = (direction: 1 | -1) =>
    setSnap((current) => order[Math.min(2, Math.max(0, order.indexOf(current) + direction))]);

  const tabs: { id: SheetTab; label: string; disabled?: boolean }[] = [
    { id: "search", label: bi("Search", "Cari") },
    { id: "results", label: bi("Results", "Hasil"), disabled: !result && runStatus !== "running" },
    { id: "inspector", label: bi("Details", "Rincian"), disabled: !selected },
    { id: "ai", label: bi("AI", "AI"), disabled: !result },
  ];

  return (
    <section
      aria-label={bi("Workspace panels", "Panel workspace")}
      className="absolute inset-x-0 bottom-0 z-20 flex flex-col border-t border-strong bg-surface shadow-float transition-[height] duration-300 ease-bp"
      style={{ height: mapless ? "100%" : SNAP_HEIGHT[snap] }}
    >
      {mapless ? (
        <p className="border-b border-hairline bg-canvas px-3.5 py-1.5 text-[11.5px] leading-snug text-ink-2">
          {bi(
            "This browser cannot draw the map (WebGL is off). Every result and number still works.",
            "Browser ini tidak bisa menampilkan peta (WebGL mati). Semua hasil dan angka tetap bisa dipakai.",
          )}
        </p>
      ) : (
      <button
        type="button"
        aria-label={snap === "full" ? bi("Collapse panel", "Kecilkan panel") : bi("Expand panel", "Perbesar panel")}
        onClick={() => setSnap((current) => (current === "peek" ? "half" : current === "half" ? "full" : "peek"))}
        onPointerDown={(event) => {
          dragStart.current = event.clientY;
        }}
        onPointerUp={(event) => {
          if (dragStart.current === null) return;
          const delta = event.clientY - dragStart.current;
          dragStart.current = null;
          if (Math.abs(delta) > 24) {
            event.preventDefault();
            step(delta < 0 ? 1 : -1);
          }
        }}
        className="flex h-6 w-full shrink-0 touch-none items-center justify-center"
      >
        <span aria-hidden className="h-1 w-10 rounded-full bg-hairline" />
      </button>
      )}
      <div role="tablist" aria-label={bi("Panels", "Panel")} className="flex shrink-0 border-b border-hairline px-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            disabled={t.disabled}
            onClick={() => {
              setTab(t.id);
              setDiscussionOpen(t.id === "ai");
              if (snap === "peek") setSnap("half");
            }}
            className={cx(
              "mono-label -mb-px h-10 flex-1 border-b-2 px-1 transition-colors duration-200 ease-bp disabled:opacity-40",
              tab === t.id ? "border-signal text-ink" : "border-transparent text-ink-3",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "ai" ? (
        <div role="tabpanel" className="min-h-0 flex-1">
          <FollowUpBar variant="panel" />
        </div>
      ) : (
      <div role="tabpanel" className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {tab === "search" && (
          <>
            <QueryComposer city={city} businessTypes={businessTypes} />
            <AgentTimeline />
          </>
        )}
        {tab === "results" && (
          <>
            <IntentNote />
            <AgentSynthesis />
            <RecommendationList />
          </>
        )}
        {tab === "inspector" && selected && <InspectorDrawer key={selected.id} item={selected} />}
      </div>
      )}
      {(tab === "results" || tab === "inspector") && result && <FollowUpBar />}
    </section>
  );
}

export function Workspace() {
  const isDesktop = useIsDesktop();
  const mounted = useMounted();
  const webgl = useWebGl();
  const reducedMotion = usePrefersReducedMotion();
  const router = useRouter();
  const searchParams = useSearchParams();
  const selected = useWorkspaceStore((s) => s.selected);
  const result = useWorkspaceStore((s) => s.result);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const discussionOpen = useWorkspaceStore((s) => s.discussionOpen);
  const chatWide = useWorkspaceStore((s) => s.chatWide);
  const hasChat = useWorkspaceStore((s) => s.discussionMessages.length > 0 || s.discussionStatus !== "idle");
  const { locale, bi } = useI18n();
  const [city, setCity] = useState<CityProfile | null>(null);
  const [businessTypes, setBusinessTypes] = useState<BusinessType[]>([]);
  const [bootError, setBootError] = useState(false);
  const presetHandled = useRef(false);
  // A shared link shows that it is loading instead of an empty form that jumps away seconds later.
  const [openingShared, setOpeningShared] = useState(() => Boolean(searchParams.get("share")));

  useEffect(() => {
    useWorkspaceStore.getState().hydrateLocalWorkspace();
    let alive = true;
    Promise.all([api.cityProfile(), api.businessTypes()])
      .then(([profile, types]) => {
        if (!alive) return;
        setCity(profile);
        setBusinessTypes(types);
      })
      .catch(() => alive && setBootError(true));
    return () => {
      alive = false;
    };
  }, []);

  // One-click entry from landing page or shared snapshot links (?share=..., ?preset=mr-a, ?mode=...).
  useEffect(() => {
    if (presetHandled.current) return;
    presetHandled.current = true;
    const store = useWorkspaceStore.getState();
    const shareToken = searchParams.get("share");
    if (shareToken) {
      const payload = decodeSharePayload(shareToken);
      const cityParam = searchParams.get("city");
      router.replace(cityParam ? `/explore?city=${encodeURIComponent(cityParam)}` : "/explore", { scroll: false });
      if (payload) {
        void store.openSharedSpot(payload).finally(() => setOpeningShared(false));
      } else {
        setOpeningShared(false);
        store.setNotice(
          store.locale === "id"
            ? "Tautan yang dibagikan tampak tidak lengkap atau kedaluwarsa."
            : "That shared link looks incomplete or expired.",
        );
      }
      return;
    }
    const mode = searchParams.get("mode");
    if (mode === "inspect" || mode === "find" || mode === "desert") {
      store.setMode(mode === "inspect" ? "inspect_point" : mode === "desert" ? "service_desert" : "find_location");
      router.replace("/explore", { scroll: false });
    } else if (searchParams.get("preset") === "mr-a" && CITY_SWITCHING && currentCity() !== DEFAULT_CITY) {
      // Mr. A lives in Surabaya, whatever city this browser looked at last.
      window.location.replace(`/explore?city=${DEFAULT_CITY}&preset=mr-a`);
    } else if (searchParams.get("preset") === "mr-a") {
      store.applyMrAPreset();
      router.replace("/explore", { scroll: false });
      void useWorkspaceStore.getState().run();
    } else if (searchParams.get("run") === "1" && store.runStatus === "idle") {
      // A landing prompt that named another city reloaded the app here; its parsed inputs rode along.
      const pending = takePendingLaunch(currentCity());
      if (pending) {
        store.setMode("recommend");
        store.setQueryText(pending.text);
        store.applyIntent(pending.intent);
      }
      router.replace("/explore", { scroll: false });
      void useWorkspaceStore.getState().run();
    }
  }, [router, searchParams]);

  // The chat column is a little wider than the details so tables in replies fit; "Expand" widens it further.
  const rightWidth = discussionOpen ? (chatWide ? 600 : 440) : 416;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      <TopNav variant="workspace" />
      {bootError && (
        <p role="alert" className="border-b border-avoid/40 bg-surface px-4 py-1.5 text-[12.5px] text-avoid">
          {bi("Could not load the city profile. Reload the page to try again.", "Gagal memuat data kota. Muat ulang halaman untuk mencoba lagi.")}
        </p>
      )}
      {city?.readiness?.status === "limited_data" && (
        <p role="status" className="border-b border-warn/50 bg-surface px-4 py-1.5 text-[12.5px] leading-snug text-ink-2">
          <span className="font-medium text-ink">
            {bi(`Limited data for ${cityMeta().label}.`, `Data terbatas untuk ${cityMeta().label}.`)}
          </span>{" "}
          {bi(
            "Read results as leads to check on the ground, not final recommendations.",
            "Jadikan hasil sebagai petunjuk awal untuk dicek langsung di lapangan.",
          )}{" "}
          {city.readiness.reasons.map((r) => localizeReadinessReason(r, locale)).join(" ")}
        </p>
      )}

      {!mounted ? (
        // Layout depends on the viewport, which the server cannot know: hold a neutral
        // canvas until hydration instead of flashing the wrong layout.
        <div className="bp-grid flex min-h-0 flex-1 items-center justify-center">
          <p className="mono-label bp-pulse text-ink-3">{bi("Preparing workspace…", "Menyiapkan aplikasi…")}</p>
        </div>
      ) : openingShared ? (
        <div role="status" className="bp-grid flex min-h-0 flex-1 items-center justify-center">
          <p className="mono-label bp-pulse text-ink-3">{bi("Opening the shared analysis…", "Membuka analisis yang dibagikan…")}</p>
        </div>
      ) : isDesktop ? (
        <>
          <div className="flex min-h-0 flex-1">
            <aside
              aria-label={bi("Search and results", "Pencarian dan hasil")}
              className="scroll-thin w-[360px] shrink-0 overflow-y-auto border-r border-hairline bg-surface"
            >
              <LeftPanel city={city} businessTypes={businessTypes} />
            </aside>
            <main className="relative min-w-0 flex-1">
              <CityMapCanvas businessTypes={businessTypes} />
            </main>
            {/* One right column: spot details or the chat, side by side with the map instead of over it. */}
            <AnimatePresence initial={false}>
              {(selected || discussionOpen) && (
                <motion.aside
                  key="right-panel"
                  aria-label={discussionOpen ? "Citylyst AI" : bi("Location details", "Rincian lokasi")}
                  initial={reducedMotion ? false : { width: 0, opacity: 0 }}
                  animate={{ width: rightWidth, opacity: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { width: 0, opacity: 0 }}
                  transition={{ duration: 0.26, ease: EASE }}
                  className="shrink-0 overflow-hidden border-l border-hairline bg-surface"
                >
                  <div className="flex h-full flex-col" style={{ width: rightWidth }}>
                    {selected && hasChat && <RightPanelTabs />}
                    <div className="min-h-0 flex-1">
                      {discussionOpen ? (
                        <FollowUpBar variant="panel" />
                      ) : (
                        selected && <InspectorDrawer key={selected.id} item={selected} />
                      )}
                    </div>
                  </div>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
          {(result || runStatus === "running") && !discussionOpen && <FollowUpBar />}
        </>
      ) : (
        <div className="relative min-h-0 flex-1">
          <div className="absolute inset-0">
            {webgl && <CityMapCanvas businessTypes={businessTypes} compact />}
          </div>
          <MobileSheet city={city} businessTypes={businessTypes} mapless={!webgl} />
        </div>
      )}

      <CompareModal />
      <ShortlistModal />
      <CityBenchmarkModal businessTypes={businessTypes} />
    </div>
  );
}
