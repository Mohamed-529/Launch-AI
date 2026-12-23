import type { Metadata } from "next";
import { Suspense } from "react";
import { BlueprintDocument } from "@/components/results/BlueprintDocument";

export const metadata: Metadata = {
  title: "Business Plan · Citylyst",
  description:
    "Printable business plan: start-up capital, monthly costs, break-even scenarios, competitors, field survey and a 30-day Indonesia OSS-RBA launch roadmap.",
};

export default function BlueprintPage() {
  return (
    <Suspense
      fallback={
        <div className="bp-grid flex min-h-dvh items-center justify-center bg-canvas">
          <p className="mono-label bp-pulse text-ink-3">Citylyst · Blueprint…</p>
        </div>
      }
    >
      <BlueprintDocument />
    </Suspense>
  );
}
