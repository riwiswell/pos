import { useState } from "react";
import { Check, Clock3, Pill, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatWaterGlassOption, WATER_OPTIONS } from "@/domain/health";

interface MedicationReminderToastProps {
  title: string;
  description: string;
  initialWater: number;
  onTaken: (water: number) => Promise<void>;
  onSnooze: () => Promise<void>;
  onClose: () => void;
}

export function MedicationReminderToast({
  title,
  description,
  initialWater,
  onTaken,
  onSnooze,
  onClose,
}: MedicationReminderToastProps) {
  const [water, setWater] = useState(initialWater);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo actualizar el recordatorio.";
      // Keep the reminder visible so the user can retry.
      const { toast } = await import("sonner");
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      role="alert"
      className="w-[min(92vw,420px)] rounded-2xl border border-border bg-background p-3.5 text-foreground shadow-2xl"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-300">
          <Pill className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-tight">{title}</p>
          <p className="mt-1 whitespace-pre-line text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 shrink-0"
          aria-label="Cerrar aviso"
          title="Cerrar aviso"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <label className="mt-3 block space-y-1.5 text-xs font-medium">
        ¿Con cuánta agua la tomaste?
        <select
          className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-normal text-foreground"
          value={water}
          disabled={busy}
          onChange={(event) => setWater(Number(event.target.value))}
        >
          {WATER_OPTIONS.map((option) => (
            <option key={option} value={option}>{formatWaterGlassOption(option)}</option>
          ))}
        </select>
      </label>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" className="flex-1 gap-1.5" disabled={busy} onClick={() => void run(() => onTaken(water))}>
          <Check className="h-4 w-4" />
          Sí, la tomé
        </Button>
        <Button type="button" size="sm" variant="outline" className="flex-1 gap-1.5" disabled={busy} onClick={() => void run(onSnooze)}>
          <Clock3 className="h-4 w-4" />
          Posponer
        </Button>
      </div>
    </section>
  );
}
