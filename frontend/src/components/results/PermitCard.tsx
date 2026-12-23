"use client";

import { ArrowUpRight, MapPinOff } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE } from "@/lib/api/client";
import { cityMeta, useCurrentCity } from "@/lib/city";
import { localizeLicenseSummary, localizeSpecialRequirement } from "@/lib/i18nData";
import type { PermitRiskLevel, RecommendationItem, ZoningStatus } from "@/types/launchgrid";

const RISK_META: Record<PermitRiskLevel, { label: string; step: number; needs: string }> = {
  low: { label: "Low", step: 1, needs: "Udyam + Shops & Est." },
  medium_low: { label: "Medium-low", step: 2, needs: "Udyam + FSSAI / Trade Licence" },
  medium_high: { label: "Medium-high", step: 3, needs: "Udyam + State Dept. Licence" },
  high: { label: "High", step: 4, needs: "Udyam + Statutory Licence" },
};

const ZONING_META: Record<ZoningStatus, { title: string; body: string }> = {
  allowed: {
    title: "Zoning: allowed",
    body: "The municipal Master Plan permits this commercial activity in this zone.",
  },
  restricted: {
    title: "Zoning: restricted",
    body: "The municipal Master Plan limits or restricts this commercial activity here.",
  },
  not_available: {
    title: "Land-use zoning not checked automatically",
    body: "No parcel-level Master Plan zoning feed was queried for this spot, so we will not guess. Confirm commercial or mixed-use zoning on the city planning portal before signing a lease.",
  },
};

/** Indian regulatory compliance (NIC 2008, Udyam, FSSAI, Drug Licence) and municipal zoning check. */
export function PermitCard({ permit }: { permit: RecommendationItem["permit"] }) {
  const city = useCurrentCity();
  const meta = cityMeta(city);
  const risk = RISK_META[permit.risk_level];
  const zoning = ZONING_META[permit.zoning_status];
  const extraPermit = permit.risk_level === "low" && permit.special_requirements.some((r) => r.tag);
  const riskNeeds = extraPermit ? "Udyam + requirement below" : risk.needs;

  return (
    <div className="space-y-2.5">
      <div className="flex items-start gap-3">
        <div className="shrink-0 border border-strong px-2 py-1 text-center">
          <p className="mono-label text-ink-3">NIC 2008</p>
          <p className="font-mono text-[17px] font-semibold leading-tight text-ink">{permit.nic_code}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-medium leading-snug text-ink">{permit.nic_title}</p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
            {permit.nic_division
              ? `5-digit activity code under NIC 2008 (Division ${permit.nic_division}) used on the Udyam MSME portal.`
              : "5-digit MoSPI NIC 2008 activity code used when registering on the Udyam MSME portal."}
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className="mono-label text-ink-3">Compliance tier (India MSME)</p>
          <p className="font-mono text-[12px] text-ink">
            {risk.label} · {riskNeeds}
          </p>
        </div>
        <div
          className="mt-1 grid grid-cols-4 gap-0.5"
          role="img"
          aria-label={`Compliance tier ${risk.step} of 4: ${risk.label}`}
        >
          {[1, 2, 3, 4].map((step) => (
            <span key={step} className={cx("h-1.5", step <= risk.step ? "bg-ink" : "bg-subtle")} />
          ))}
        </div>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-2">
          {extraPermit
            ? "Low tier: Udyam MSME registration is instant online, but confirm the sector requirement below before opening."
            : localizeLicenseSummary(permit.license_summary, permit.risk_level, "en")}
        </p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
          Udyam Registration is free on udyamregistration.gov.in; Shops &amp; Establishment and Trade Licences are
          issued by your state labour department and municipal corporation.
        </p>
      </div>

      {permit.special_requirements.length > 0 && (
        <div>
          <p className="mono-label text-ink-3">Special requirements</p>
          <ul className="mt-1 space-y-1">
            {permit.special_requirements.map((requirement) => (
              <li key={requirement.text} className="flex gap-1.5 text-[12.5px] leading-snug text-ink-2">
                <span aria-hidden className="mt-[7px] size-1 shrink-0 bg-warn" />
                <span>
                  {localizeSpecialRequirement(requirement.text, "en")}
                  {requirement.source_url && (
                    <>
                      {" "}
                      <a
                        href={requirement.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="whitespace-nowrap text-blueprint underline underline-offset-2"
                      >
                        portal ↗
                      </a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border border-dashed border-hairline bg-canvas p-2.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
          <MapPinOff aria-hidden size={14} strokeWidth={1.5} className="text-ink-3" />
          {zoning.title}
        </p>
        <p className="mt-1 text-[12px] leading-snug text-ink-2">{zoning.body}</p>
        <a
          href={permit.zoning_portal_url || meta.zoningPortalUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1.5 inline-flex min-h-7 items-center gap-1 text-[12.5px] font-medium text-blueprint underline underline-offset-2"
        >
          {`Check on ${meta.zoningAuthority} Master Plan portal`}
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.5} />
        </a>
      </div>

      {IS_FIXTURE && (
        <p className="text-[11.5px] leading-snug text-warn-text">
          Preview compliance reference: verify current NIC 2008, FSSAI, and municipal trade rules before signing a
          commercial lease.
        </p>
      )}
    </div>
  );
}
