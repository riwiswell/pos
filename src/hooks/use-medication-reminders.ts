import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { todayISO } from "@/lib/date";
import { lastWater, useDoses, useMedicationMutations, useMedications } from "@/hooks/use-medications";
import { medicationsService } from "@/services/medications.service";
import { doseLabel, effectiveDueAt, formatGlasses, formatTime12, isOpen, WATER_OPTIONS, type DoseStatus } from "@/domain/health";

const FIRED_KEY = "personal-os:med-fired";
const WINDOW_MS = 30 * 60_000; // don't notify for doses due more than 30 min ago

function readFired(): Record<string, true> {
  try {
    const parsed = JSON.parse(localStorage.getItem(FIRED_KEY) ?? "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const cutoff = Date.now() - 7 * 24 * 60 * 60_000;
    const entries = Object.entries(parsed as Record<string, unknown>).filter(([key, value]) => {
      const separator = key.lastIndexOf("@");
      if (value !== true || separator < 0) return false;
      const dueAt = Date.parse(key.slice(separator + 1));
      return Number.isFinite(dueAt) && dueAt >= cutoff && dueAt <= Date.now() + 60 * 60_000;
    });
    if (entries.length !== Object.keys(parsed as Record<string, unknown>).length) {
      try { localStorage.setItem(FIRED_KEY, JSON.stringify(Object.fromEntries(entries))); } catch { /* Storage may be disabled. */ }
    }
    return Object.fromEntries(entries) as Record<string, true>;
  } catch {
    return {};
  }
}

export type NotifPermission = NotificationPermission | "unsupported";

export function getPermission(): NotifPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotifPermission> {
  if (getPermission() === "unsupported") return "unsupported";
  return Notification.requestPermission();
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

type MedicationReminderToastProps = {
  title: string;
  body: string;
  initialWater: number;
  onTake: (glasses: number) => void;
  onSnooze: () => void;
  onDismiss: () => void;
};

function MedicationReminderToast({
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
        <button type="button" aria-label="Cerrar recordatorio" title="Cerrar" onClick={onDismiss}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-lg leading-none text-muted-foreground hover:bg-muted hover:text-foreground">×</button>
      </div>
      <label className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs">
        <span className="font-medium">¿Con cuánta agua la tomaste?</span>
        <select value={water} onChange={(event) => setWater(Number(event.target.value))}
          className="h-9 max-w-[150px] rounded-lg border border-input bg-background px-2 text-sm text-foreground">
          {WATER_OPTIONS.map((value) => (
            <option key={value} value={value}>{value === 0 ? "Sin agua" : formatGlasses(value)}</option>
          ))}
        </select>
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => onTake(water)}
          className="min-h-10 flex-1 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
          Sí, la tomé
        </button>
        <button type="button" onClick={onSnooze}
          className="min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:bg-muted">
          Posponer
        </button>
      </div>
    </div>
  );
}

/**
 * Real medication reminders while Personal OS is open (any page):
 * system notification (with Tomada / Posponer actions where the browser
 * supports them) + in-app toast with the same actions.
 */
export function useMedicationReminders() {
  const today = todayISO();
  const meds = useMedications();
  const doses = useDoses(today);
  const { setStatus } = useMedicationMutations();
  const [tick, setTick] = useState(0);
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const actRef = useRef(setStatus.mutate);
  const activeToasts = useRef(new Map<string, string | number>());
  const activeNotifications = useRef(new Map<string, Notification>());
  const seenStatuses = useRef(new Map<string, string>());
  actRef.current = setStatus.mutate;

  const dismissReminder = useCallback((doseId: string) => {
    const toastId = activeToasts.current.get(doseId);
    if (toastId !== undefined) {
      toast.dismiss(toastId);
      activeToasts.current.delete(doseId);
    }

    activeNotifications.current.get(doseId)?.close();
    activeNotifications.current.delete(doseId);

    const closeSystemNotifications = (reg: ServiceWorkerRegistration | null) => {
      if (!reg) return;
      void reg.getNotifications({ tag: `pos:medication:${doseId}` })
        .then((notifications) => notifications.forEach((notification) => notification.close()))
        .catch(() => undefined);
    };

    if (regRef.current) closeSystemNotifications(regRef.current);
    else {
      void registration().then((reg) => {
        regRef.current = reg;
        closeSystemNotifications(reg);
      });
    }
  }, []);

  useEffect(() => {
    void registration().then((r) => (regRef.current = r));
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; action?: string; doseId?: string };
      if (d?.type !== "medication-action" || !d.doseId) return;
      const status: DoseStatus | null =
        d.action === "take" ? "taken" : d.action === "snooze" ? "snoozed" : null;
      if (status) actRef.current({ id: d.doseId, status });
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    const id = window.setInterval(() => setTick((t) => t + 1), 20_000);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", onMsg);
      window.clearInterval(id);
    };
  }, []);

  const byId = useMemo(() => new Map((meds.data ?? []).map((m) => [m.id, m])), [meds.data]);
  const scheduleSignature = useMemo(
    () => (meds.data ?? [])
      .map((m) => JSON.stringify([m.id, m.updated_at, m.active, m.name, m.dose, m.unit, m.total_quantity, m.notes, m.start_date, m.end_date, m.frequency, m.times, m.remind_offset_min]))
      .sort()
      .join("|") + ":" + today,
    [today, meds.data],
  );
  const preparedSignature = useRef("");

  // Close an already-visible reminder as soon as its dose is confirmed,
  // skipped, or snoozed. This also clears notifications left by a previous visit.
  useEffect(() => {
    if (!doses.data) return;
    for (const dose of doses.data) {
      const statusKey = dose.status === "taken" && dose.entry_origin === "stock_estimate"
        ? "stock_estimate"
        : dose.status;
      const previous = seenStatuses.current.get(dose.id);
      const completed = dose.status === "skipped" ||
        dose.status === "snoozed" ||
        (dose.status === "taken" && dose.entry_origin !== "stock_estimate");
      if (completed && previous !== statusKey) dismissReminder(dose.id);
      seenStatuses.current.set(dose.id, statusKey);
    }
  }, [doses.data, dismissReminder]);

  useEffect(() => {
    if (!meds.isSuccess || !scheduleSignature || preparedSignature.current === scheduleSignature) return;
    preparedSignature.current = scheduleSignature;
    void medicationsService.prepareUpcomingDoses(14).catch((error) => {
      toast.error(error instanceof Error
        ? "No se pudieron preparar los recordatorios futuros: " + error.message
        : "No se pudieron preparar los recordatorios futuros.");
      preparedSignature.current = "";
    });
  }, [meds.isSuccess, scheduleSignature]);

  useEffect(() => {
    if (!doses.data) return;
    const now = Date.now();
    const fired = readFired();
    let changed = false;
    for (const dose of doses.data) {
      if (!isOpen(dose)) continue;
      const med = byId.get(dose.medication_id);
      if (!med || !med.active) continue;
      const due = effectiveDueAt(dose);
      const notifyAt = due.getTime() - med.remind_offset_min * 60_000;
      const key = `${dose.id}@${due.toISOString()}`;
      if (fired[key] || now < notifyAt || now - due.getTime() > WINDOW_MS) continue;
      fired[key] = true;
      changed = true;

      const title = `💊 ${med.name}`;
      const body = [formatTime12(due), doseLabel(med)].filter(Boolean).join("\n");
      if (getPermission() === "granted") {
        const opts: NotificationOptions & { actions?: { action: string; title: string }[] } = {
          body,
          tag: `pos:medication:${dose.id}`,
          requireInteraction: true,
          data: { doseId: dose.id },
          actions: [
            { action: "take", title: "Tomada" },
            { action: "snooze", title: "Posponer" },
          ],
        };
        if (regRef.current) void regRef.current.showNotification(title, opts);
        else {
          delete opts.actions;
          activeNotifications.current.set(dose.id, new Notification(title, opts));
        }
      }
      const toastId = toast.custom((toastKey) => (
        <MedicationReminderToast
          title={title}
          body={body}
          initialWater={lastWater()}
          onTake={(glasses) => {
            dismissReminder(dose.id);
            actRef.current({ id: dose.id, status: "taken", water: glasses });
          }}
          onSnooze={() => {
            dismissReminder(dose.id);
            actRef.current({ id: dose.id, status: "snoozed" });
          }}
          onDismiss={() => {
            toast.dismiss(toastKey);
            activeToasts.current.delete(dose.id);
            activeNotifications.current.get(dose.id)?.close();
            activeNotifications.current.delete(dose.id);
          }}
        />
      ), { duration: 60_000 });
      activeToasts.current.set(dose.id, toastId);
    }
    if (changed) { try { localStorage.setItem(FIRED_KEY, JSON.stringify(fired)); } catch { /* Reminders should still show when Storage is unavailable. */ } }
  }, [doses.data, byId, tick]);
}