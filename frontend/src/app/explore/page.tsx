import type { Metadata } from "next";
import { Suspense } from "react";
import { Workspace } from "@/components/workspace/Workspace";

export const metadata: Metadata = {
  title: "Spatial Agent Workspace",
  description:
    "Ask what to open, inspect a point, or find a spot — and watch the agent's tool calls drive the map.",
};

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="h-dvh bg-canvas" />}>
      <Workspace />
    </Suspense>
  );
}
