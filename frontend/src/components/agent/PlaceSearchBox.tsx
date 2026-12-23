"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Building2, GraduationCap, MapPin, Search, X } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { api } from "@/lib/api/client";
import { useI18n } from "@/lib/useI18n";
import type { SearchPlaceResult } from "@/types/launchgrid";

const KIND_BADGE: Record<string, { en: string }> = {
  area: { en: "AREA" },
  zone: { en: "ZONE" },
  ward: { en: "WARD" },
  campus: { en: "CAMPUS" },
  station: { en: "TRANSIT" },
  hospital: { en: "HOSPITAL" },
  market: { en: "MARKET" },
  mall: { en: "MALL" },
  office: { en: "OFFICE" },
  school: { en: "SCHOOL" },
  health_centre: { en: "CLINIC" },
  clinic: { en: "CLINIC" },
};

function PlaceIcon({ kind }: { kind: string }) {
  if (kind === "campus" || kind === "school") return <GraduationCap aria-hidden size={12} className="shrink-0 text-blueprint" />;
  if (kind === "mall" || kind === "office" || kind === "market") return <Building2 aria-hidden size={12} className="shrink-0 text-ink-3" />;
  return <MapPin aria-hidden size={12} className="shrink-0 text-signal-text" />;
}

function localizeSubtitle(subtitle: string, _locale: "en" = "en"): string {
  return subtitle;
}

/**
 * Instant local autocomplete over districts, ward/zone, campuses,
 * markets, malls, hospitals, and transit stations (zero external API keys).
 */
export function PlaceSearchBox({
  placeholder,
  ariaLabel,
  onSelect,
  className,
  compact = false,
  clearOnSelect = false,
}: {
  placeholder?: string;
  ariaLabel?: string;
  onSelect: (place: SearchPlaceResult) => void;
  className?: string;
  compact?: boolean;
  clearOnSelect?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchPlaceResult[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { locale } = useI18n();
  const effectivePlaceholder = placeholder ?? "Search campus, district, or landmark…";
  const effectiveAriaLabel = ariaLabel ?? "Search places in this city";

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .searchPlaces(query, 8, ctrl.signal)
        .then((rows) => {
          if (!ctrl.signal.aborted) {
            setResults(rows);
            setActiveIndex(rows.length > 0 ? 0 : -1);
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, query ? 110 : 0);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, open]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function pick(place: SearchPlaceResult) {
    onSelect(place);
    setQuery(clearOnSelect ? "" : place.name);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className={cx("relative", className)}>
      <div
        className={cx(
          "flex items-center rounded-bp border border-hairline bg-surface focus-within:border-strong focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-blueprint",
          compact ? "h-8" : "h-9",
        )}
      >
        <Search aria-hidden size={13} strokeWidth={1.75} className="ml-2 shrink-0 text-ink-3" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={effectiveAriaLabel}
          value={query}
          placeholder={effectivePlaceholder}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
              setOpen(true);
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((idx) => (results.length === 0 ? -1 : (idx + 1) % results.length));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((idx) => (results.length === 0 ? -1 : (idx - 1 + results.length) % results.length));
            } else if (event.key === "Enter" && activeIndex >= 0 && results[activeIndex]) {
              event.preventDefault();
              pick(results[activeIndex]);
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
          className={cx(
            "h-full min-w-0 flex-1 bg-transparent px-2 text-ink outline-none placeholder:text-ink-3",
            compact ? "text-[12.5px]" : "text-[13px]",
          )}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setOpen(true);
            }}
            aria-label={"Clear search"}
            className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-bp text-ink-3 hover:bg-subtle hover:text-ink"
          >
            <X aria-hidden size={12} />
          </button>
        )}
      </div>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="scroll-thin absolute left-0 right-0 top-full z-40 mt-1 max-h-60 overflow-y-auto border border-strong bg-surface shadow-float"
        >
          {loading && results.length === 0 ? (
            <li className="mono-label px-2.5 py-2 text-ink-3">
              {"Searching local places…"}
            </li>
          ) : results.length === 0 ? (
            <li className="px-2.5 py-2 text-[12px] text-ink-3">
              {"No matching area or landmark in this city."}
            </li>
          ) : (
            results.map((place, idx) => (
              <li key={place.id} role="option" aria-selected={idx === activeIndex}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => pick(place)}
                  className={cx(
                    "flex w-full items-start gap-2 border-b border-hairline/70 px-2.5 py-1.5 text-left last:border-b-0",
                    idx === activeIndex ? "bg-signal-soft" : "hover:bg-canvas",
                  )}
                >
                  <span className="mt-1">
                    <PlaceIcon kind={place.kind} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-ink">{place.name}</span>
                    <span className="block truncate text-[11px] text-ink-3">
                      {localizeSubtitle(place.subtitle, locale)}
                    </span>
                  </span>
                  <span className="mono-label mt-0.5 shrink-0 rounded-[2px] bg-subtle px-1 py-0.5 text-[9px] text-ink-2">
                    {KIND_BADGE[place.kind]
                      ? KIND_BADGE[place.kind].en
                      : place.kind.toUpperCase()}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
