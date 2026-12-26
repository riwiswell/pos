/** Health · Medications domain. */

export type MedicationFrequency = "daily" | "alternate";
export type DoseStatus = "pending" | "taken" | "skipped" | "snoozed" | "unconfirmed";

export interface Medication {
  id: string;
  user_id: string;
  name: string;
  dose: number | null;
  unit: string | null;
  frequency: MedicationFrequency;
  times: string[]; // "HH:MM"
  start_date: string;
  end_date: string | null;
  active: boolean;
  notes: string | null;
  remind_offset_min: number;
  total_quantity: number | null;
  stock_unit: string;
  units_per_dose: number;
  created_at: string;
  updated_at: string;
}

export interface MedicationInput {
  name: string;
  dose: number | null;
  unit: string | null;
  frequency: MedicationFrequency;
  times: string[];
  start_date: string;
  end_date: string | null;
  active: boolean;
  notes: string | null;
  remind_offset_min: number;
  total_quantity: number | null;
  stock_unit: string;
  units_per_dose: number;
}

export interface MedicationDose {
  id: string;
  user_id: string;
  medication_id: string;
  dose_date: string;
  scheduled_time: string;
  scheduled_at: string;
  status: DoseStatus;
  taken_at: string | null;
  snoozed_until: string | null;
  water_glasses: number | null;
  entry_origin?: "manual" | "restored_snapshot" | "stock_estimate" | string;
  created_at: string;
  updated_at: string;
}

export const DOSE_STATUS_LABEL: Record<DoseStatus, string> = {
  pending: "Pendiente",
  taken: "Tomada",
  skipped: "Omitida",
  snoozed: "Pospuesta",
  unconfirmed: "Sin confirmar",
};

export const FREQUENCY_LABEL: Record<MedicationFrequency, string> = {
  daily: "Todos los días",
  alternate: "Día por medio",
};

export const REMIND_OFFSETS = [0, 5, 10, 15, 30] as const;
export const SNOOZE_MINUTES = 10;

/** Does this medication have doses on the given ISO date? */
export function appliesOn(med: Medication, iso: string): boolean {
  if (!med.active) return false;
  if (iso < med.start_date) return false;
  const end = effectiveEndDate(med);
  if (end && iso > end) return false;
  if (med.frequency === "alternate") {
    const a = new Date(`${med.start_date}T00:00:00`).getTime();
    const b = new Date(`${iso}T00:00:00`).getTime();
    return Math.round((b - a) / 86_400_000) % 2 === 0;
  }
  return true;
}

/** Local date + "HH:MM" → ISO timestamp. */
export function localDateTime(iso: string, time: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, h ?? 0, mi ?? 0).toISOString();
}

/** When the dose is effectively due (snooze moves it). */
export function effectiveDueAt(dose: MedicationDose): Date {
  return new Date(dose.status === "snoozed" && dose.snoozed_until ? dose.snoozed_until : dose.scheduled_at);
}

export function isOpen(dose: MedicationDose) {
  if (dose.status === "pending" || dose.status === "snoozed") return true;
  // Stock-reconstructed doses are estimates, not user confirmations. Keep a
  // future estimated dose eligible for the local reminder until the user
  // confirms "Sí la tomé" or "No la tomé".
  const scheduledAt = Date.parse(dose.scheduled_at);
  // Keep the reminder actionable for 30 minutes after its scheduled time as
  // well, so opening Personal OS slightly late still asks the user to confirm.
  return dose.status === "taken" && dose.entry_origin === "stock_estimate" &&
    Number.isFinite(scheduledAt) && scheduledAt > Date.now() - 30 * 60_000;
}

export function formatTime12(date: Date): string {
  return date.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit", hour12: true });
}

export function doseLabel(med: Pick<Medication, "dose" | "unit">): string {
  if (med.dose == null) return med.unit ?? "";
  return `${med.dose}${med.unit ? ` ${med.unit}` : ""}`;
}

function normalizeMedicationUnit(unit: string): string {
  return unit.toLocaleLowerCase("es-CO")
    .replace(/á/g, "a").replace(/é/g, "e").replace(/í/g, "i")
    .replace(/ó/g, "o").replace(/ú/g, "u");
}

/** Formats stock with correct Spanish singular/plural labels. */
export function formatStockQuantity(quantity: number, unit: string | null | undefined): string {
  const rawUnit = String(unit || "unidades").trim();
  const key = normalizeMedicationUnit(rawUnit);
  const forms: Record<string, { one: string; many: string }> = {
    tableta: { one: "tableta", many: "tabletas" },
    tabletas: { one: "tableta", many: "tabletas" },
    pastilla: { one: "pastilla", many: "pastillas" },
    pastillas: { one: "pastilla", many: "pastillas" },
    capsula: { one: "cápsula", many: "cápsulas" },
    capsulas: { one: "cápsula", many: "cápsulas" },
    comprimido: { one: "comprimido", many: "comprimidos" },
    comprimidos: { one: "comprimido", many: "comprimidos" },
    sobre: { one: "sobre", many: "sobres" },
    sobres: { one: "sobre", many: "sobres" },
    gota: { one: "gota", many: "gotas" },
    gotas: { one: "gota", many: "gotas" },
    aplicacion: { one: "aplicación", many: "aplicaciones" },
    aplicaciones: { one: "aplicación", many: "aplicaciones" },
    puff: { one: "puff", many: "puffs" },
    puffs: { one: "puff", many: "puffs" },
    unidad: { one: "unidad", many: "unidades" },
    unidades: { one: "unidad", many: "unidades" },
    cucharadita: { one: "cucharadita", many: "cucharaditas" },
    cucharaditas: { one: "cucharadita", many: "cucharaditas" },
    cucharada: { one: "cucharada", many: "cucharadas" },
    cucharadas: { one: "cucharada", many: "cucharadas" },
  };
  const pair = forms[key];
  const number = quantity.toLocaleString("es-CO", { maximumFractionDigits: 3 });
  return `${number} ${pair ? quantity === 1 ? pair.one : pair.many : rawUnit}`;
}

/**
 * Human-readable daily schedule summary.
 * units_per_dose is physical inventory consumed at each scheduled time;
 * dose/unit may instead describe the medication strength (for example, 50 mg).
 */
export function medicationScheduleLabel(
  med: Pick<Medication, "dose" | "unit" | "times" | "frequency" | "stock_unit" | "units_per_dose">,
): string {
  const times = normalizeTimes(med.times ?? []);
  const perDose = Number(med.units_per_dose ?? 1);
  const dailyQuantity = Math.max(0, perDose * times.length);
  const stockUnit = med.stock_unit || med.unit || "unidades";
  const amount = formatStockQuantity(dailyQuantity, stockUnit);
  const frequencyText = med.frequency === "alternate"
    ? `${amount} en cada día de toma`
    : `${amount} al día`;

  const strengthUnit = normalizeMedicationUnit(String(med.unit ?? ""));
  const isPhysicalDoseUnit = [
    "tableta", "pastilla", "capsula", "comprimido", "sobre", "gota",
    "aplicacion", "puff", "cucharadita", "cucharada", "otro",
  ].includes(strengthUnit);
  const strength = !isPhysicalDoseUnit && med.dose != null
    ? `${doseLabel(med)} por toma · `
    : "";

  return `${strength}${frequencyText}${times.length ? ` · ${times.join(", ")}` : ""}`;
}

export function normalizeTimes(times: string[]): string[] {
  return Array.from(new Set(times.filter((t) => /^\d{2}:\d{2}$/.test(t)))).sort();
}

export const DOSE_UNITS = [
  "Tableta", "Pastilla", "Cápsula", "Comprimido", "Sobre", "Gota", "ml", "mg", "g",
  "Aplicación", "Puff", "Cucharadita", "Cucharada", "Otro",
] as const;

export const WATER_GLASS_ML = 325;
export const WATER_OPTIONS = [0, 0.5, 1, 1.5, 2] as const;

export const STOCK_UNITS = ["Tabletas", "Cápsulas", "Comprimidos", "Sobres", "ml", "Gotas", "Aplicaciones", "Puffs", "Unidades"] as const;

export type BeverageType = "water" | "coffee" | "tea" | "milk" | "other";
export interface HydrationEntry {
  id: string;
  user_id: string;
  consumed_on: string;
  consumed_at: string;
  beverage_type: BeverageType;
  icon: string | null;
  amount_ml: number;
  note: string | null;
  created_at: string;
}

export function formatGlasses(n: number): string {
  if (n === 0.5) return "1/2 vaso";
  const v = String(n).replace(".", ",");
  return `${v} ${n === 1 ? "vaso" : "vasos"}`;
}

/** Convert a glass fraction to milliliters using the user's 325 ml glass. */
export function waterGlassesToMl(glasses: number): number {
  return Math.max(0, Number.isFinite(glasses) ? glasses : 0) * WATER_GLASS_ML;
}

/** Shows the selected glass fraction and its milliliter equivalent. */
export function formatWaterGlassOption(glasses: number): string {
  const ml = waterGlassesToMl(glasses).toLocaleString("es-CO", { maximumFractionDigits: 1 });
  return `${formatGlasses(glasses)} · ${ml} ml`;
}

/** Average doses per day (alternate-day schedules count half). */
export function dosesPerDay(med: Pick<Medication, "times" | "frequency">): number {
  return med.times.length / (med.frequency === "alternate" ? 2 : 1);
}

/** Days the total quantity lasts: total / (dose × doses per day). Null when not derivable. */
export function durationDays(
  med: Pick<Medication, "times" | "frequency" | "total_quantity"> & Partial<Pick<Medication, "units_per_dose">>,
): number | null {
  const per = Number(med.units_per_dose ?? 1) * dosesPerDay(med);
  if (med.total_quantity == null || med.total_quantity <= 0 || per <= 0) return null;
  return Math.floor(med.total_quantity / per);
}

/** Last day with doses derived from the quantity (start counts as day 1). */
export function estimatedEndDate(
  med: Pick<Medication, "times" | "frequency" | "total_quantity" | "start_date"> & Partial<Pick<Medication, "units_per_dose">>,
): string | null {
  const days = durationDays(med);
  if (!days) return null;
  const d = new Date(`${med.start_date}T00:00:00`);
  d.setDate(d.getDate() + days - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A medication stays scheduled until the user sets an explicit end date or pauses it. */
export function effectiveEndDate(med: Medication): string | null {
  return med.end_date;
}

export function remainingQuantity(
  med: Pick<Medication, "total_quantity"> & Partial<Pick<Medication, "units_per_dose">>,
  takenCount: number,
  restocked = 0,
): number | null {
  if (med.total_quantity == null) return null;
  const consumed = Math.max(0, takenCount) * Number(med.units_per_dose ?? 1);
  // Stock movements are signed deltas: restocks add units and adjustments may
  // subtract units. Clamping the movement sum to zero silently ignored
  // negative physical-count corrections.
  const stockDelta = Number.isFinite(restocked) ? restocked : 0;
  return Math.max(0, Number(med.total_quantity) + stockDelta - consumed);
}

/** Water drunk with doses that are currently marked as taken. */
export function medicationWater(doses: MedicationDose[]): number {
  return doses.reduce((s, d) => s + (d.status === "taken" ? Number(d.water_glasses ?? 0) : 0), 0);
}