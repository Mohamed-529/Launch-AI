import type { ComponentPropsWithoutRef, ElementType, ReactNode } from "react";
import { formatIdr, formatUsdApprox } from "@/lib/format";
import { localizeConfidenceLabel, localizeFitLabel } from "@/lib/i18n";
import type { ConfidenceLevel, Locale, UserFitBasis, UserFitLevel } from "@/types/citylyst";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* --------------------------------------------------------- BlueprintFrame */

function RegistrationMark({ className }: { className: string }) {
  return (
    <svg
      aria-hidden
      width="9"
      height="9"
      viewBox="0 0 9 9"
      className={cx("pointer-events-none absolute text-ink", className)}
    >
      <path d="M4.5 0v9M0 4.5h9" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

type FrameProps<T extends ElementType> = {
  as?: T;
  /** Corner `+` registration marks. Reserve for hero cards and key panels. */
  marks?: boolean;
  tone?: "surface" | "canvas" | "soft" | "none";
  strong?: boolean;
  children: ReactNode;
  className?: string;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "children" | "className">;

export function BlueprintFrame<T extends ElementType = "div">({
  as,
  marks = false,
  tone = "surface",
  strong = false,
  className,
  children,
  ...rest
}: FrameProps<T>) {
  const Tag: ElementType = as ?? "div";
  return (
    <Tag
      className={cx(
        "relative border",
        strong ? "border-strong" : "border-hairline",
        tone === "surface" && "bg-surface",
        tone === "canvas" && "bg-canvas",
        tone === "soft" && "bg-signal-soft",
        className,
      )}
      {...rest}
    >
      {marks && (
        <>
          <RegistrationMark className="-left-[5px] -top-[5px]" />
          <RegistrationMark className="-right-[5px] -top-[5px]" />
          <RegistrationMark className="-bottom-[5px] -left-[5px]" />
          <RegistrationMark className="-bottom-[5px] -right-[5px]" />
        </>
      )}
      {children}
    </Tag>
  );
}

/* -------------------------------------------------------------- MonoLabel */

export function MonoLabel({
  children,
  tone = "muted",
  className,
  as: Tag = "span",
}: {
  children: ReactNode;
  tone?: "muted" | "ink" | "signal" | "blue";
  className?: string;
  as?: ElementType;
}) {
  return (
    <Tag
      className={cx(
        "mono-label",
        tone === "muted" && "text-ink-3",
        tone === "ink" && "text-ink",
        tone === "signal" && "text-signal-text",
        tone === "blue" && "text-blueprint",
        className,
      )}
    >
      {children}
    </Tag>
  );
}

/* ----------------------------------------------------------------- Badges */

const FIT_META: Record<
  UserFitLevel,
  { label: string; compactLabel: string; className: string; dot: string; tip: string; tipId: string }
> = {
  good_fit: {
    label: "Great fit for you",
    compactLabel: "Great fit",
    className: "border-fit/40 text-fit",
    dot: "bg-fit",
    // Not "matches your experience": many types need no particular skill, so nothing was matched.
    tip: "Fits your budget, and nothing in your profile works against it.",
    tipId: "Sesuai dengan modalmu, dan tidak ada kendala pada profilmu.",
  },
  conditional_fit: {
    label: "Fit with conditions",
    compactLabel: "Needs prep",
    className: "border-warn/50 text-warn-text",
    dot: "bg-warn",
    tip: "Viable with extra steps, staff, or a specific licence.",
    tipId: "Layak dijalankan dengan langkah tambahan, tenaga kerja, atau izin khusus.",
  },
  low_fit: {
    label: "Tougher fit",
    compactLabel: "Tougher fit",
    className: "border-avoid/40 text-avoid",
    dot: "bg-avoid",
    tip: "Does not match your stated budget, time, or risk comfort.",
    tipId: "Kurang sesuai dengan modal, waktu, atau toleransi risiko yang dipilih.",
  },
};

/** With no profile only the budget was checked, so a good fit must not claim more than that. */
const BUDGET_ONLY_FIT = {
  label: "Fits your budget",
  compactLabel: "Fits budget",
  tip: "Only your budget was checked. Add your time, risk and skills for a personal fit check.",
  tipId: "Baru modal yang dicek. Tambahkan waktu, risiko, dan keahlian untuk cek kecocokan personal.",
};

export function BadgeFit({
  level,
  basis = "profile",
  compact = false,
  locale = "en",
}: {
  level: UserFitLevel;
  basis?: UserFitBasis;
  compact?: boolean;
  locale?: Locale;
}) {
  const meta = level === "good_fit" && basis === "budget" ? { ...FIT_META[level], ...BUDGET_ONLY_FIT } : FIT_META[level];
  const label = locale === "id" ? localizeFitLabel(level, basis, "id") : compact ? meta.compactLabel : meta.label;
  return (
    <span
      title={locale === "id" ? meta.tipId : meta.tip}
      className={cx(
        "mono-label inline-flex items-center gap-1.5 rounded-bp border bg-surface whitespace-nowrap",
        compact ? "px-1.5 py-0.5" : "px-2 py-1",
        meta.className,
      )}
    >
      <span aria-hidden className={cx("size-1.5 rounded-full", meta.dot)} />
      {label}
    </span>
  );
}

const CONFIDENCE_META: Record<
  ConfidenceLevel,
  { label: string; compactLabel: string; className: string; bars: number; tip: string; tipId: string }
> = {
  high: {
    label: "Fair data coverage",
    compactLabel: "Fair data",
    className: "border-fit/40 text-fit",
    bars: 3,
    tip: "More than half of this trade is on the open maps. Still count rivals on foot.",
    tipId: "Lebih dari separuh usaha jenis ini ada di peta terbuka. Tetap hitung pesaing di lapangan.",
  },
  medium: {
    label: "Partial data coverage",
    compactLabel: "Partial data",
    className: "border-warn/50 text-warn-text",
    bars: 2,
    tip: "Moderate map coverage — verify nearby shops on foot.",
    tipId: "Cakupan peta cukup — tetap cek usaha sekitar secara langsung.",
  },
  low: {
    label: "Low data confidence",
    compactLabel: "Low data",
    className: "border-avoid/40 text-avoid",
    bars: 1,
    tip: "Sparse public mapping here — check the street yourself before deciding.",
    tipId: "Pemetaan publik di sini masih tipis — survei jalanan secara langsung sebelum memutuskan.",
  },
};

export function BadgeConfidence({
  level,
  compact = false,
  locale = "en",
}: {
  level: ConfidenceLevel;
  compact?: boolean;
  locale?: Locale;
}) {
  const meta = CONFIDENCE_META[level];
  const label = locale === "id" ? localizeConfidenceLabel(level, "id") : compact ? meta.compactLabel : meta.label;
  return (
    <span
      title={locale === "id" ? meta.tipId : meta.tip}
      className={cx(
        "mono-label inline-flex items-center gap-1.5 rounded-bp border bg-surface whitespace-nowrap",
        compact ? "px-1.5 py-0.5" : "px-2 py-1",
        meta.className,
      )}
    >
      <span aria-hidden className="flex items-end gap-px">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={cx("w-[3px] bg-current", i >= meta.bars && "opacity-25")}
            style={{ height: 4 + i * 2.5 }}
          />
        ))}
      </span>
      {label}
    </span>
  );
}

/* -------------------------------------------------------------- SourceTag */

/**
 * Provenance marker for a number. `assumption` renders dashed so an editable
 * guess can never be mistaken for a sourced fact.
 */
export function SourceTag({
  source,
  asOf,
  locale = "en",
}: {
  source: "assumption" | string;
  asOf?: string;
  locale?: Locale;
}) {
  const isAssumption = source === "assumption";
  const isUserAdjusted = source === "user adjusted";
  const isFieldVerified = source === "field verified";
  // Values the person gave in their profile ("your budget", "your target", "your own premises").
  const isYours = source.startsWith("your ");
  const isUnset = source === "not set";
  const isId = locale === "id";
  return (
    <span
      className={cx(
        // Shrinks with an ellipsis where room is short (the full source stays in the title), instead of
        // squeezing the label beside it: "Nearby residents" was cut to "Ne…" next to the HRSL source on a phone.
        "mono-label inline-flex min-w-0 max-w-full items-center rounded-bp border px-1.5 py-0.5 whitespace-nowrap",
        isAssumption
          ? "border-dashed border-warn/70 text-warn-text"
          : isFieldVerified
            ? "border-fit/50 bg-fit/10 text-fit"
            : "border-hairline bg-subtle text-ink-3",
      )}
      title={
        isAssumption
          ? isId
            ? "Perkiraan yang bisa kamu ubah sendiri"
            : "Editable estimate, not sourced data"
          : isFieldVerified
            ? isId
              ? "Diverifikasi langsung dari survei lapangan"
              : "Verified directly from field survey"
            : isUserAdjusted
              ? isId
                ? "Diubah langsung oleh kamu"
                : "Adjusted by you"
              : isYours
                ? isId
                  ? `Dari profilmu: ${source.slice(5)}`
                  : `From your profile: ${source.slice(5)}`
                : isUnset
                  ? isId
                    ? "Belum diatur di profil"
                    : "Not set in your profile"
                  : `${isId ? "Sumber" : "Source"}: ${source}`
      }
    >
      <span className="truncate">
        {isAssumption
          ? isId
            ? "Perkiraan"
            : "Estimate"
          : isFieldVerified
            ? isId
              ? "Survei"
              : "Surveyed"
            : isUserAdjusted
              ? isId
                ? "Diubah"
                : "Edited"
              : isYours
                ? isId
                  ? "Kamu"
                  : "You"
                : isUnset
                  ? isId
                    ? "Belum diatur"
                    : "Not set"
                  : `${isId ? "Sumber" : "Src"}: ${source}${asOf ? ` · ${asOf}` : ""}`}
      </span>
    </span>
  );
}

/* --------------------------------------------------------- HumanUnderline */

/** A slightly imperfect pen stroke under a phrase — the one hand-made accent. */
export function HumanUnderline({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("relative inline-block whitespace-nowrap", className)}>
      {children}
      <svg
        aria-hidden
        viewBox="0 0 200 12"
        preserveAspectRatio="none"
        className="pointer-events-none absolute -bottom-[0.18em] left-0 h-[0.42em] w-full text-signal"
      >
        <path
          d="M2 7.5c18-3.6 37-4.8 58-3.4 22 1.5 41 4.1 66 2.6 25-1.5 49-4.6 72-2.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="bp-draw"
          style={{ ["--dash" as string]: 220 }}
        />
      </svg>
    </span>
  );
}

/* -------------------------------------------------------- CurrencyDisplay */

export function CurrencyDisplay({
  idr,
  className,
  compact = true,
}: {
  idr: number;
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={cx("font-mono tnum whitespace-nowrap", className)}>
      {formatIdr(idr, { compact })}
      <span className="text-ink-3"> · {formatUsdApprox(idr)}</span>
    </span>
  );
}

/* ----------------------------------------------------------------- Button */

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
};

export const buttonClass = (variant: ButtonProps["variant"] = "secondary", size: ButtonProps["size"] = "md") =>
  cx(
    "inline-flex items-center justify-center gap-2 rounded-bp border font-medium whitespace-nowrap",
    "transition-[background-color,border-color,color,transform] duration-200 ease-bp",
    "active:translate-y-px disabled:opacity-45 disabled:active:translate-y-0",
    size === "sm" && "h-8 px-2.5 text-[12.5px]",
    size === "md" && "h-10 px-3.5 text-[13.5px]",
    size === "lg" && "h-12 px-5 text-[15px]",
    // Ink on orange: 5.2:1. White on this orange would fail AA.
    variant === "primary" && "border-strong bg-signal text-ink hover:bg-signal-dark hover:text-surface",
    variant === "secondary" && "border-hairline bg-surface text-ink hover:border-strong",
    variant === "ghost" && "border-transparent text-ink-2 hover:bg-subtle hover:text-ink",
  );

export function Button({ variant, size, className, type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={cx(buttonClass(variant, size), className)} {...rest} />;
}

/* ------------------------------------------------------------------- Chip */

export function Chip({
  pressed,
  className,
  children,
  ...rest
}: ComponentPropsWithoutRef<"button"> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cx(
        "inline-flex h-8 items-center rounded-bp border px-2.5 text-[12.5px] whitespace-nowrap",
        "transition-colors duration-200 ease-bp",
        pressed
          ? "border-strong bg-ink text-surface"
          : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------ FixtureBadge */

/**
 * Shown wherever fixture data is on screen, so a recording or a judge can
 * never mistake synthetic numbers for measured ones.
 */
export function FixtureBadge({
  className,
  label,
  locale = "en",
}: {
  className?: string;
  label?: string;
  locale?: Locale;
}) {
  const isId = locale === "id";
  const text = label ?? (isId ? "Data contoh" : "Sample data");
  return (
    <span
      className={cx(
        "mono-label inline-flex items-center gap-1.5 rounded-bp border border-dashed border-strong bg-surface px-1.5 py-0.5 text-ink",
        className,
      )}
      title={
        isId
          ? "Angka contoh ilustrasi di atas peta kota asli. Diganti data kota live saat tersambung."
          : "Illustrative sample numbers on a real neighborhood map. Replaced by live city data when connected."
      }
    >
      <span aria-hidden className="size-1.5 bg-signal" />
      {text}
    </span>
  );
}

/* ---------------------------------------------------------- SectionHeading */

export function SectionHeading({
  index,
  title,
  aside,
  className,
}: {
  index?: string;
  title: string;
  aside?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex items-center gap-2", className)}>
      {index && <span className="mono-label text-signal-text">[{index}]</span>}
      <h3 className="mono-label text-ink">{title}</h3>
      <span aria-hidden className="h-px flex-1 bg-hairline" />
      {aside}
    </div>
  );
}
