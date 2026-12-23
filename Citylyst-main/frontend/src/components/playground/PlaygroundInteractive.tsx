"use client";

import { useState } from "react";
import { Button, Chip, MonoLabel } from "@/components/blueprint/primitives";
import { playSfx, type SfxName } from "@/lib/sound/sfx";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function PlaygroundInteractive() {
  const sfxEnabled = useWorkspaceStore((s) => s.sfxEnabled);
  const { bi } = useI18n();
  const [chips, setChips] = useState<string[]>(["part_time"]);
  const [value, setValue] = useState(40);

  const chipOptions = [
    { id: "full_time", label: bi("Full-time", "Penuh waktu") },
    { id: "part_time", label: bi("Part-time", "Paruh waktu") },
    { id: "passive", label: bi("Passive", "Pasif") },
  ];

  const sounds: { name: SfxName; label: string; note: string }[] = [
    { name: "tick", label: "tick", note: bi("select a hexagon or tab", "pilih heksagon atau tab") },
    { name: "step", label: "step", note: bi("an agent step completes", "satu langkah agen selesai") },
    { name: "ready", label: "ready", note: bi("ranking is ready", "peringkat siap ditampilkan") },
  ];

  return (
    <div className="mt-4 grid gap-4 md:grid-cols-3">
      <div className="border border-hairline bg-surface p-3">
        <MonoLabel>{bi("Chips", "Pilihan (Chip)")}</MonoLabel>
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
          <MonoLabel as="label">{bi("Range slider", "Penggeser nilai")}</MonoLabel>
          <span className="font-mono text-[12px]">{value}%</span>
        </div>
        <input
          type="range"
          aria-label={bi("Sample range", "Contoh penggeser")}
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
          {bi("Micro-sounds", "Suara mikro")} ·{" "}
          {sfxEnabled
            ? bi("on", "nyala")
            : bi("off — enable SFX in the top bar", "mati — aktifkan suara di bilah atas")}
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
