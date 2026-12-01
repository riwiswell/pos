import { useState } from "react";
import { WATER_OPTIONS, formatGlasses } from "@/domain/health";

export type MedicationReminderToastProps = {
  title: string;
  body: string;
  initialWater: number;
  onTake: (glasses: number) => void;
  onSnooze: () => void;
  onDismiss: () => void;
};

export function MedicationReminderToast({
  title,
  body,
  initialWater,
  onTake,
  onSnooze,
  onDismiss,
}: MedicationReminderToastProps) {
  const [water, setWater] = useState(initialWater);

  return (
    <div className="w-[min(92vw,390px)] rounded-2xl border border-border bg-background p-4 text-foreground shadow-2xl">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-lg">💊</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{title}</p>
          <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{body}</p>
        </div>
        <button
          type="button"
          aria-label="Cerrar recordatorio"
          title="Cerrar"
          onClick={onDismiss}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-lg leading-none text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          ×
        </button>
      </div>

      <label className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs">
        <span className="font-medium">¿Con cuánta agua la tomaste?</span>
        <select
          value={water}
          onChange={(event) => setWater(Number(event.target.value))}
          className="h-9 max-w-[150px] rounded-lg border border-input bg-background px-2 text-sm text-foreground"
        >
          {WATER_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {value === 0 ? "Sin agua" : formatGlasses(value)}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onTake(water)}
          className="min-h-10 flex-1 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          Sí, la tomé
        </button>
        <button
          type="button"
          onClick={onSnooze}
          className="min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
        >
          Posponer
        </button>
      </div>
    </div>
  );
}
