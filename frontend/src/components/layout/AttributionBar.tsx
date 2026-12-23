"use client";

import Link from "next/link";
import { BrandMark } from "@/components/layout/TopNav";
import { USD_RATE_NOTE } from "@/lib/format";
import { localizeSourceLicense } from "@/lib/i18nData";

const IS_FIXTURE = process.env.NEXT_PUBLIC_DATA_MODE !== "live";

const FIXTURE_SOURCES: { name: string; license: string; url: string }[] = [
  { name: "Overture Maps", license: "CDLA Permissive 2.0", url: "https://overturemaps.org" },
  { name: "Foursquare OS Places", license: "Apache 2.0", url: "https://opensource.foursquare.com/os-places/" },
  { name: "OpenStreetMap India", license: "ODbL", url: "https://www.openstreetmap.org/copyright" },
  { name: "WorldPop / Census India", license: "CC BY 4.0", url: "https://www.worldpop.org" },
];

const LIVE_SOURCES: { name: string; license: string; url: string }[] = [
  { name: "Overture Maps", license: "CDLA Permissive 2.0", url: "https://overturemaps.org" },
  { name: "OpenStreetMap India", license: "ODbL", url: "https://www.openstreetmap.org/copyright" },
  { name: "Meta HRSL", license: "CC BY 4.0", url: "https://dataforgood.facebook.com" },
  { name: "Census of India & NIC 2008", license: "Public statistics", url: "https://censusindia.gov.in/" },
];

/** Site footer: brand identity, open-data attribution, navigation, and optional giant watermark wordmark. */
export function AttributionBar({ showWordmark = false }: { showWordmark?: boolean }) {
  const sources = IS_FIXTURE ? FIXTURE_SOURCES : LIVE_SOURCES;
  return (
    <footer className="overflow-hidden border-t border-hairline bg-surface">
      <div className="mx-auto max-w-[1360px] px-4 pt-10 pb-6 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]">
          {/* Brand summary */}
          <div className="max-w-sm">
            <Link href="/" className="inline-flex items-center gap-2.5" aria-label="LaunchGrid home">
              <BrandMark size={26} />
              <span className="text-[15.5px] font-bold tracking-[0.03em] text-ink">LaunchGrid</span>
            </Link>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
              Spatial AI commercial site-selection platform for Indian metros — scoring every 175 m city hexagon across
              Chennai, Bengaluru, Hyderabad, and Delhi with auditable open-data math and grounded field verification.
            </p>
            <p className="mt-2.5 text-[12px] leading-relaxed text-ink-3">
              {`Estimates daily customers needed to break even — not revenue forecasts or financial/legal advice. ${USD_RATE_NOTE}.`}
            </p>
          </div>

          {/* Open public data */}
          <div>
            <p className="mono-label text-ink">Open public data</p>
            <ul className="mt-2.5 space-y-1.5 text-[13px] text-ink-2">
              {sources.map((source) => (
                <li key={source.name}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline decoration-hairline underline-offset-4 hover:text-ink hover:decoration-ink"
                  >
                    {source.name}
                  </a>{" "}
                  <span className="font-mono text-[11px] text-ink-3">
                    {localizeSourceLicense(source.license, "en")}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Navigation */}
          <nav aria-label="Footer" className="flex flex-col gap-2 text-[13px] text-ink-2 lg:min-w-[140px]">
            <p className="mono-label text-ink">Product</p>
            <Link href="/explore" className="hover:text-ink">
              Workspace
            </Link>
            <Link href="/explore?mode=desert" className="hover:text-ink">
              Service Deserts
            </Link>
            <Link href="/methodology" className="hover:text-ink">
              How it works
            </Link>
          </nav>
        </div>

        {/* Bottom meta strip */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-5 text-[12px] text-ink-3">
          <span>© 2026 LaunchGrid. Spatial site-selection &amp; viability platform for India.</span>
          <span className="font-mono text-[11px] text-ink-3">LAUNCHGRID INDIA</span>
        </div>

        {/* Giant editorial outline-fade wordmark (landing page footer) */}
        {showWordmark && (
          <div
            aria-hidden="true"
            className="pointer-events-none mt-4 flex select-none justify-center pb-2 sm:mt-6 sm:pb-4"
          >
            <span className="footer-wordmark text-center text-[clamp(4.25rem,18vw,14rem)]">LaunchGrid</span>
          </div>
        )}
      </div>
    </footer>
  );
}
