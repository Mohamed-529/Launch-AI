"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Bookmark, Box, Square, Volume2, VolumeX } from "lucide-react";
import { buttonClass, cx } from "@/components/blueprint/primitives";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { CitySwitcher } from "./CitySwitcher";
import type { AppMode } from "@/types/launchgrid";

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 64 64" fill="none" className="shrink-0">
      {/* Back-top corner block */}
      <polygon points="20.91,14.66 32,21.06 32,46.66 20.91,40.26" fill="#161513" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="43.09,14.66 32,21.06 32,46.66 43.09,40.26" fill="#22201d" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="32,8.26 43.09,14.66 32,21.06 20.91,14.66" fill="#fdfcfa" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <line x1="20.91" y1="27.46" x2="32" y2="33.86" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      <line x1="43.09" y1="27.46" x2="32" y2="33.86" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      {/* Front-left wing block */}
      <polygon points="9.83,21.06 20.91,27.46 20.91,53.06 9.83,46.66" fill="#161513" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="32,21.06 20.91,27.46 20.91,53.06 32,46.66" fill="#22201d" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="20.91,14.66 32,21.06 20.91,27.46 9.83,21.06" fill="#fdfcfa" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <line x1="9.83" y1="33.86" x2="20.91" y2="40.26" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      <line x1="32" y1="33.86" x2="20.91" y2="40.26" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      {/* Back-right base block */}
      <polygon points="32,21.06 43.09,27.46 43.09,53.06 32,46.66" fill="#161513" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="54.17,21.06 43.09,27.46 43.09,53.06 54.17,46.66" fill="#22201d" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="43.09,14.66 54.17,21.06 43.09,27.46 32,21.06" fill="#fdfcfa" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <line x1="32" y1="33.86" x2="43.09" y2="40.26" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      <line x1="54.17" y1="33.86" x2="43.09" y2="40.26" stroke="#2457c5" strokeWidth="2.1" strokeLinecap="round" />
      {/* Rising signal-orange opportunity prism */}
      <polygon points="38.43,8.26 44.86,11.97 44.86,50.37 38.43,46.66" fill="#e85a2a" stroke="#e85a2a" strokeWidth="0.6" strokeLinejoin="round" />
      <polygon points="51.29,8.26 44.86,11.97 44.86,50.37 51.29,46.66" fill="#c9461b" stroke="#c9461b" strokeWidth="0.6" strokeLinejoin="round" />
      <polygon points="44.86,4.55 51.29,8.26 44.86,11.97 38.43,8.26" fill="#e85a2a" stroke="#e85a2a" strokeWidth="0.6" strokeLinejoin="round" />
      <polygon points="44.86,6.34 48.18,8.26 44.86,10.18 41.53,8.26" fill="#fdfcfa" />
      {/* Front-bottom stepped courtyard block */}
      <polygon points="20.91,40.26 32,46.66 32,59.46 20.91,53.06" fill="#161513" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="43.09,40.26 32,46.66 32,59.46 43.09,53.06" fill="#22201d" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="32,33.86 43.09,40.26 32,46.66 20.91,40.26" fill="#fdfcfa" stroke="#2457c5" strokeWidth="2.1" strokeLinejoin="round" />
      <polygon points="32,33.86 37.76,37.19 32,40.52 26.24,37.19" fill="#f2efe8" stroke="#2457c5" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  );
}

export function SfxToggle({ compact = false }: { compact?: boolean }) {
  const sfxEnabled = useWorkspaceStore((s) => s.sfxEnabled);
  const toggleSfx = useWorkspaceStore((s) => s.toggleSfx);
  const { t } = useI18n();
  const Icon = sfxEnabled ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      onClick={toggleSfx}
      aria-pressed={sfxEnabled}
      aria-label={sfxEnabled ? "Turn interface sounds off" : "Turn interface sounds on"}
      title={sfxEnabled ? "Interface sounds: On (click to mute)" : "Interface sounds: Off (click to enable)"}
      className={cx(
        "mono-label inline-flex h-8 items-center justify-center gap-1.5 rounded-bp border transition-colors duration-200 ease-bp",
        compact ? "w-8 px-0" : "px-2",
        sfxEnabled ? "border-strong bg-ink text-surface" : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
      )}
    >
      <Icon aria-hidden size={13} strokeWidth={1.5} />
      {!compact && <span className="hidden sm:inline">{sfxEnabled ? t("nav.soundOn") : t("nav.soundOff")}</span>}
    </button>
  );
}

export function ViewToggle({ compact = false }: { compact?: boolean }) {
  const view3d = useWorkspaceStore((s) => s.view3d);
  const toggle3d = useWorkspaceStore((s) => s.toggle3d);
  return (
    <div
      role="group"
      aria-label="Map view"
      className={cx(
        "inline-flex overflow-hidden rounded-bp border border-hairline bg-surface",
        compact ? "h-7 shadow-float" : "h-8 p-0.5",
      )}
    >
      {[
        { label: "2D", active: !view3d, Icon: Square },
        { label: "3D", active: view3d, Icon: Box },
      ].map(({ label, active, Icon }) => (
        <button
          key={label}
          type="button"
          aria-pressed={active}
          onClick={() => !active && toggle3d()}
          title={label === "3D" ? "3D view: taller columns mean stronger local demand" : "Flat 2D map"}
          className={cx(
            "mono-label inline-flex items-center gap-1 transition-colors duration-150 ease-bp",
            compact ? "px-1.5" : "rounded-[2px] px-2",
            active ? "bg-ink text-surface" : "text-ink-2 hover:text-ink",
          )}
        >
          <Icon aria-hidden size={compact ? 11 : 12} strokeWidth={1.5} />
          {label}
        </button>
      ))}
    </div>
  );
}

const MODES: { id: AppMode; labelKey: MessageKey; shortKey: MessageKey; hintKey: MessageKey }[] = [
  { id: "recommend", labelKey: "nav.recommend", shortKey: "nav.recommendShort", hintKey: "nav.recommendHint" },
  {
    id: "find_location",
    labelKey: "nav.findLocation",
    shortKey: "nav.findLocationShort",
    hintKey: "nav.findLocationHint",
  },
  {
    id: "inspect_point",
    labelKey: "nav.inspectPoint",
    shortKey: "nav.inspectPointShort",
    hintKey: "nav.inspectPointHint",
  },
  {
    id: "service_desert",
    labelKey: "nav.serviceDesert",
    shortKey: "nav.serviceDesertShort",
    hintKey: "nav.serviceDesertHint",
  },
];

export function ModeSwitcher({ className }: { className?: string }) {
  const mode = useWorkspaceStore((s) => s.mode);
  const setMode = useWorkspaceStore((s) => s.setMode);
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label="Analysis mode"
      className={cx("flex h-8 rounded-bp border border-hairline bg-surface p-0.5", className)}
    >
      {MODES.map((m) => {
        const active = m.id === mode;
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={active}
            onClick={() => setMode(m.id)}
            title={t(m.hintKey)}
            className={cx(
              "inline-flex flex-1 items-center justify-center rounded-[2px] px-2.5 text-[12.5px] font-medium whitespace-nowrap",
              "transition-colors duration-200 ease-bp",
              active ? "bg-ink text-surface" : "text-ink-2 hover:text-ink",
            )}
          >
            <span className="xl:hidden">{t(m.shortKey)}</span>
            <span className="hidden xl:inline">{t(m.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ShortlistButton() {
  const count = useWorkspaceStore((s) => s.shortlist.length);
  const setShortlistOpen = useWorkspaceStore((s) => s.setShortlistOpen);
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setShortlistOpen(true)}
      title={t("nav.shortlistTitle")}
      className={cx(
        "mono-label inline-flex h-8 items-center gap-1.5 rounded-bp border px-2 transition-colors duration-200 ease-bp",
        count > 0
          ? "border-strong bg-signal-soft text-ink hover:bg-signal"
          : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
      )}
    >
      <Bookmark aria-hidden size={12} strokeWidth={1.75} fill={count > 0 ? "currentColor" : "none"} />
      <span className="hidden sm:inline">{t("nav.shortlist")}</span>
      {count > 0 && (
        <span className="inline-flex size-4 items-center justify-center rounded-[2px] bg-ink font-mono text-[10px] font-semibold text-surface">
          {count}
        </span>
      )}
    </button>
  );
}

export function TopNav({ variant = "site", active }: { variant?: "site" | "workspace"; active?: "home" | "methodology" }) {
  const isWorkspace = variant === "workspace";
  const { t } = useI18n();
  let right: ReactNode;
  if (isWorkspace) {
    right = (
      <>
        <ShortlistButton />
        <Link
          href="/methodology"
          className={cx(buttonClass("ghost", "sm"), "px-2")}
          title="How scores are calculated and tested"
        >
          <span className="hidden md:inline">{t("nav.howItWorks")}</span>
          <span className="md:hidden">{t("nav.guide")}</span>
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.5} />
        </Link>
        <SfxToggle compact />
      </>
    );
  } else {
    right = (
      <>
        <Link
          href="/methodology"
          aria-current={active === "methodology" ? "page" : undefined}
          className={cx(buttonClass("ghost", "sm"), "px-2 sm:px-3", active === "methodology" && "bg-subtle text-ink")}
        >
          <span className="sm:hidden">{t("nav.guide")}</span>
          <span className="hidden sm:inline">{t("nav.howItWorks")}</span>
        </Link>
        <span className="hidden sm:inline-flex">
          <SfxToggle compact />
        </span>
        <Link href="/explore" className={buttonClass("primary", "sm")}>
          <span className="sm:hidden">{t("landing.explore")}</span>
          <span className="hidden sm:inline">{t("nav.openApp")}</span>
        </Link>
      </>
    );
  }

  return (
    <header className="relative z-30 shrink-0 border-b border-hairline bg-surface">
      {/* Wraps instead of overflowing: below ~420 px the controls drop to a second row. */}
      <div className="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="LaunchGrid home">
          <BrandMark />
          <span className="text-[15px] font-bold tracking-[0.04em]">LAUNCHGRID</span>
          {!isWorkspace && <span className="mono-label hidden text-ink-3 sm:inline">v1.0</span>}
        </Link>
        <CitySwitcher className="flex border-l border-hairline pl-2.5 sm:pl-3" />
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">{right}</div>
      </div>
    </header>
  );
}
