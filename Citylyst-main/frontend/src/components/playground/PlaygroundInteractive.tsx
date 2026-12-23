"use client";

import { useState } from "react";
import { Button, Chip, MonoLabel } from "@/components/blueprint/primitives";
import { playSfx, type SfxName } from "@/lib/sound/sfx";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function PlaygroundInteractive() {
  const sfxEnabled = useWorkspaceStore((s) => s.sfxEnabled);
  const [chips, setChips] = useState<string[]>(["part_time"]);
  const [value, setValue] = useState(40);

  const chipOptions = [
    { id: "full_time", label: "Full-time" },
    { id: "part_time", label: "Part-time" },
    { id: "passive", label: "Passive" },
  ];

  const sounds: { name: SfxName; label: string; note: string }[] = [
    { name: "tick", label: "tick", note: "select a hexagon or tab" },
    { name: "step", label: "step", note: "an agent step completes" },
    { name: "ready", label: "ready", note: "ranking is ready" },
  ];

  return (
    <div className="mt-4 grid gap-4 md:grid-cols-3">
      <div className="border border-hairline bg-surface p-3">
        <MonoLabel>{"Chips"}</MonoLabel>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {chipOptions.map((opt) => (
            <Chip
              key={opt.id}
              pressed={chips.includes(opt.id)}
              onClick={() =>
                setChips((current) =>
                  current.includes(opt.id) ? current.filter((c) => c !== opt.id) : [...current, opt.id],
                )
              }
            >
              {opt.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="border border-hairline bg-surface p-3">
        <div className="flex items-baseline justify-between">
          <MonoLabel as="label">{"Range slider"}</MonoLabel>
          <span className="font-mono text-[12px]">{value}%</span>
        </div>
        <input
          type="range"
          aria-label={"Sample range"}
          min={0}
          max={100}
          value={value}
          onChange={(event) => setValue(Number(event.target.value))}
          className="bp-range mt-1"
          style={{ ["--fill" as string]: `${value}%` }}
        />
      </div>
      <div className="border border-hairline bg-surface p-3">
        <MonoLabel>
          {"Micro-sounds"} ·{" "}
          {sfxEnabled
            ? "on"
            : "off — enable SFX in the top bar"}
        </MonoLabel>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {sounds.map((sound) => (
            <Button
              key={sound.name}
              size="sm"
              disabled={!sfxEnabled}
              title={sound.note}
              onClick={() => playSfx(sound.name)}
            >
              {sound.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
