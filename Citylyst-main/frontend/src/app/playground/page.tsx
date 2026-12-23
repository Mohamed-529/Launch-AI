import type { Metadata } from "next";
import { PlaygroundContent } from "@/components/playground/PlaygroundContent";

export const metadata: Metadata = {
  title: "Design system playground",
  robots: { index: false, follow: false },
};

/** Phase 0 "definition of done": every blueprint primitive on one internal page. */
export default function PlaygroundPage() {
  return <PlaygroundContent />;
}
