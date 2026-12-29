import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ClipboardCheck, Copy, FileText, LoaderCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/evaluacion")({
  component: MonthlyEvaluationPage,
  head: () => ({ meta: [{ title: "Evaluación mensual con IA — POS" }] }),
});

const MODULES = [
  { id: "organizacion", label: "Organización", entities: ["habit_logs", "work_items", "work_sessions", "daily_focus"] },
  { id: "finanzas", label: "Finanzas", entities: ["finance_transactions", "finance_budgets", "finance_debts", "finance_savings_goals", "finance_investments", "finance_external_snapshots"] },
  { id: "salud", label: "Salud", entities: ["health_metrics", "medication_stock_movements", "menstrual_daily_logs"] },
  { id: "deportes", label: "Deportes", entities: ["sport_activities"] },
  { id: "diario", label: "Diario", entities: ["journal_entries"] },
  { id: "emociones", label: "Emociones", entities: ["emotional_entries", "emotion_logs"] },
  { id: "ocio", label: "Entretenimiento", entities: ["learning_sessions", "learning_items"] },
  { id: "vida", label: "Vida", entities: ["life_goals", "routines", "routine_logs", "checklists", "bucket_list"] },
  { id: "aprendizaje", label: "Aprendizaje", entities: ["learning_sessions", "learning_items"] },
  { id: "relaciones", label: "Relaciones", entities: ["relationship_interactions"] },
  { id: "espiritualidad", label: "Espiritualidad", entities: ["spiritual_entries", "spiritual_goals", "bible_reading_cycles", "bible_reading_day_progress", "bible_free_readings", "bible_reading_completions"] },
  { id: "gamificacion", label: "Gamificación", entities: ["gamification_xp_events", "gamification_achievements", "gamification_challenges"] },
] as const;

type LifeEvent = {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  event_at: string;
  payload: Record<string, unknown> | null;
};

type DataSource = { id: string; module: string; table: string; dateColumn: string; timestamp?: boolean };
const DATA_SOURCES: DataSource[] = [
  { id: "habits", module: "organizacion", table: "habit_logs", dateColumn: "date" },
  { id: "habitDefinitions", module: "organizacion", table: "habits", dateColumn: "created_at", timestamp: true },
  { id: "dailyFocus", module: "organizacion", table: "daily_focus", dateColumn: "focus_date" },
  { id: "routineLogs", module: "organizacion", table: "routine_logs", dateColumn: "log_date" },
  { id: "workSessions", module: "organizacion", table: "work_sessions", dateColumn: "session_date" },
  { id: "planner", module: "organizacion", table: "planner_items", dateColumn: "scheduled_on" },
  { id: "workItems", module: "organizacion", table: "work_items", dateColumn: "created_at", timestamp: true },
  { id: "transactions", module: "finanzas", table: "finance_transactions", dateColumn: "occurred_on" },
  { id: "budgets", module: "finanzas", table: "finance_budgets", dateColumn: "start_on" },
  { id: "debts", module: "finanzas", table: "finance_debts", dateColumn: "updated_at", timestamp: true },
  { id: "savingsGoals", module: "finanzas", table: "finance_savings_goals", dateColumn: "updated_at", timestamp: true },
  { id: "investments", module: "finanzas", table: "finance_investments", dateColumn: "updated_at", timestamp: true },
  { id: "externalFinance", module: "finanzas", table: "finance_external_snapshots", dateColumn: "period_start" },
  { id: "metrics", module: "salud", table: "health_metrics", dateColumn: "metric_date" },
  { id: "nutrition", module: "salud", table: "nutrition_logs", dateColumn: "log_date" },
  { id: "appointments", module: "salud", table: "medical_appointments", dateColumn: "appointment_at", timestamp: true },
  { id: "cycle", module: "salud", table: "menstrual_records", dateColumn: "start_date" },
  { id: "cycleDaily", module: "salud", table: "menstrual_daily_logs", dateColumn: "log_date" },
  { id: "stockMovements", module: "salud", table: "medication_stock_movements", dateColumn: "created_at", timestamp: true },
  { id: "bowel", module: "salud", table: "health_bowel_logs", dateColumn: "log_date" },
  { id: "hydration", module: "salud", table: "hydration_entries", dateColumn: "consumed_on" },
  { id: "doses", module: "salud", table: "medication_doses", dateColumn: "scheduled_at", timestamp: true },
  { id: "sports", module: "deportes", table: "sport_activities", dateColumn: "activity_date" },
  { id: "journal", module: "diario", table: "journal_entries", dateColumn: "entry_date" },
  { id: "emotions", module: "emociones", table: "journal_entries", dateColumn: "entry_date" },
  { id: "goals", module: "vida", table: "life_goals", dateColumn: "created_at", timestamp: true },
  { id: "routines", module: "vida", table: "routines", dateColumn: "created_at", timestamp: true },
  { id: "bucket", module: "vida", table: "bucket_list", dateColumn: "created_at", timestamp: true },
  { id: "checklists", module: "vida", table: "checklist_items", dateColumn: "created_at", timestamp: true },
  { id: "learning", module: "aprendizaje", table: "learning_items", dateColumn: "created_at", timestamp: true },
  { id: "learningSessions", module: "aprendizaje", table: "learning_sessions", dateColumn: "session_date" },
  { id: "games", module: "ocio", table: "learning_sessions", dateColumn: "session_date" },
  { id: "learningNotes", module: "aprendizaje", table: "learning_notes", dateColumn: "created_at", timestamp: true },
  { id: "relationships", module: "relaciones", table: "relationship_interactions", dateColumn: "interaction_on" },
  { id: "spirituality", module: "espiritualidad", table: "spiritual_entries", dateColumn: "entry_date" },
  { id: "spiritualGoals", module: "espiritualidad", table: "spiritual_goals", dateColumn: "created_at", timestamp: true },
  { id: "bibleCycles", module: "espiritualidad", table: "bible_reading_cycles", dateColumn: "start_date" },
  { id: "bibleProgress", module: "espiritualidad", table: "bible_reading_day_progress", dateColumn: "updated_at", timestamp: true },
  { id: "bibleFree", module: "espiritualidad", table: "bible_free_readings", dateColumn: "reading_date" },
  { id: "bibleLegacy", module: "espiritualidad", table: "bible_reading_completions", dateColumn: "completed_at", timestamp: true },
  { id: "xp", module: "gamificacion", table: "gamification_xp_events", dateColumn: "created_at", timestamp: true },
  { id: "achievements", module: "gamificacion", table: "gamification_achievements", dateColumn: "unlocked_at", timestamp: true },
  { id: "challenges", module: "gamificacion", table: "gamification_challenges", dateColumn: "created_at", timestamp: true },
];

async function fetchTableRows(source: DataSource, year: string): Promise<Record<string, unknown>[]> {
  const db = supabase as any;
  const from = source.timestamp ? year + "-01-01T05:00:00.000Z" : year + "-01-01";
  const to = source.timestamp ? String(Number(year) + 1) + "-01-01T05:00:00.000Z" : String(Number(year) + 1) + "-01-01";
  const rows: Record<string, unknown>[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from(source.table).select("*")
      .gte(source.dateColumn, from).lt(source.dateColumn, to)
      .order(source.dateColumn, { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("No se pudieron consultar " + source.table + ": " + error.message);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function recordDate(row: Record<string, unknown>, column: string) {
  const value = row[column];
  if (typeof value !== "string") return "";
  if (["created_at", "scheduled_at", "appointment_at", "unlocked_at"].includes(column)) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(parsed);
    }
  }
  return value.slice(0, 10);
}

function describeRecord(row: Record<string, unknown>, dateColumn: string) {
  const date = recordDate(row, dateColumn);
  const title = row.title ?? row.name ?? row.activity_name ?? row.passage ?? row.scripture_reference ?? row.reason ?? row.type ?? row.kind ?? row.sport_type ?? row.mode ?? "Registro";
  const detailKeys = ["status", "completed", "first_done", "second_done", "third_done", "completed_at", "day_number", "mode", "completed", "value", "target", "unit", "amount", "minutes", "duration_minutes", "distance_km", "xp", "progress", "kind", "type", "start_date", "end_date", "balance", "principal", "target_amount", "current_amount", "invested_amount", "current_value", "income", "expense", "passage", "scripture_reference", "note", "notes"];
  const details = detailKeys.filter((key) => row[key] !== undefined && row[key] !== null && row[key] !== "")
    .map((key) => key.replaceAll("_", " ") + ": " + String(row[key]).slice(0, 240)).join("; ");
  return "- " + date + " · " + String(title) + (details ? " (" + details + ")" : "");
}

const PROMPT = `Actúa como un equipo interdisciplinario de análisis de productividad, hábitos, comportamiento y desarrollo personal. Evalúa mi mes con rigor, empatía y honestidad. No afirmes ser psicólogo ni emitas diagnósticos clínicos.

Analiza:
1. Balance general y productividad real: diferencia actividad, esfuerzo y resultados.
2. Cumplimiento de objetivos y evolución frente al mes anterior y al acumulado anual.
3. Constancia, disciplina, hábitos, interrupciones y posibles patrones.
4. Fortalezas, debilidades, contradicciones y áreas descuidadas.
5. Distribución de atención entre las áreas de mi vida y sostenibilidad del ritmo.
6. Tendencias que se puedan demostrar con los datos.
7. Entre tres y cinco recomendaciones priorizadas, concretas y realistas.
8. Un plan de acción para el próximo mes con acciones medibles.
9. Un veredicto final franco, equilibrado y argumentado.

Reglas:
- Usa solo los datos proporcionados; no inventes hechos, emociones, metas ni explicaciones.
- Distingue hechos, cálculos, interpretaciones e hipótesis.
- La ausencia de registros no demuestra que no haya realizado una actividad.
- Si un módulo no tiene integración de datos o no hay registros, dilo claramente; no lo califiques como incumplido.
- Separa el resultado del mes del acumulado anual.
- No confundas estar ocupado con avanzar.
- No midas mi valor personal por mi productividad.
- Evita elogios automáticos, frases motivacionales vacías y críticas sin evidencia.
- Si la información no permite una conclusión, reconoce el límite.`;

function monthBounds(value: string) {
  const [year, month] = value.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1, 5));
  const end = new Date(Date.UTC(year, month, 1, 5));
  const previousStart = new Date(Date.UTC(year, month - 2, 1, 5));
  const yearStart = new Date(Date.UTC(year, 0, 1, 5));
  const nextYear = new Date(Date.UTC(year + 1, 0, 1, 5));
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    previousStart: previousStart.toISOString(),
    yearStart: yearStart.toISOString(),
    nextYear: nextYear.toISOString(),
  };
}

async function fetchEvents(from: string, to: string): Promise<LifeEvent[]> {
  const db = supabase as any;
  const rows: LifeEvent[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("life_events")
      .select("id,event_type,entity_type,entity_id,event_at,payload")
      .gte("event_at", from)
      .lt("event_at", to)
      .order("event_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as LifeEvent[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeZone: "America/Bogota",
  }).format(new Date(value));
}

function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, 15)));
}

function describeEvent(event: LifeEvent) {
  const payload = event.payload ?? {};
  const title = payload.title ?? payload.name ?? payload.activity_name ?? payload.description ?? payload.reason;
  const label = typeof title === "string" && title.trim() ? title.trim() : event.entity_type.replaceAll("_", " ");
  const details = Object.entries(payload)
    .filter(([key, value]) => !["id", "user_id", "created_at", "updated_at"].includes(key) && value !== null && value !== "" && typeof value !== "object")
    .slice(0, 7)
    .map(([key, value]) => key.replaceAll("_", " ") + ": " + String(value))
    .join("; ");
  return "- " + formatDate(event.event_at) + " · " + label + (details ? " (" + details + ")" : "");
}

function MonthlyEvaluationPage() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit" }).format(new Date());
  const [month, setMonth] = useState(today);
  const [selected, setSelected] = useState<string[]>(MODULES.map((item) => item.id));
  const bounds = useMemo(() => monthBounds(month), [month]);
  const query = useQuery({
    queryKey: ["monthly-ai-evaluation", month],
    queryFn: async () => {
      const previousYear = String(Number(month.slice(0, 4)) - 1);
      const [yearEvents, previousEvents, sourceRows, previousSourceRows] = await Promise.all([
        fetchEvents(bounds.yearStart, bounds.nextYear),
        fetchEvents(bounds.previousStart, bounds.start),
        Promise.all(DATA_SOURCES.map(async (source) => [source.id, await fetchTableRows(source, month.slice(0, 4))] as const)),
        month.endsWith("-01")
          ? Promise.all(DATA_SOURCES.map(async (source) => [source.id, await fetchTableRows(source, previousYear)] as const))
          : Promise.resolve([] as (readonly [string, Record<string, unknown>[]])[]),
      ]);
      return {
        yearEvents,
        previousEvents,
        sourceRows: Object.fromEntries(sourceRows) as Record<string, Record<string, unknown>[]>,
        previousSourceRows: Object.fromEntries(previousSourceRows) as Record<string, Record<string, unknown>[]>,
      };
    },
    staleTime: 60_000,
  });

  const report = useMemo(() => {
    const yearEvents = query.data?.yearEvents ?? [];
    const previousEvents = query.data?.previousEvents ?? [];
    const currentEvents = yearEvents.filter((event) => event.event_at >= bounds.start && event.event_at < bounds.end);
    const previousMonth = monthBounds(previousMonthValue(month));
    const priorMonthEvents = month.endsWith("-01") ? previousEvents : yearEvents.filter((event) => event.event_at >= previousMonth.start && event.event_at < previousMonth.end);
    const included = MODULES.filter((item) => selected.includes(item.id));
    const eventBelongs = (event: LifeEvent, module: typeof MODULES[number]) => (module.entities as readonly string[]).includes(event.entity_type);
    const moduleSources = (moduleId: string) => DATA_SOURCES.filter((source) => source.module === moduleId);
    const sourceRows = query.data?.sourceRows ?? {};
    const previousSourceRows = query.data?.previousSourceRows ?? {};
    const lines = included.map((module) => {
      const current = currentEvents.filter((event) => eventBelongs(event, module));
      const prior = priorMonthEvents.filter((event) => eventBelongs(event, module));
      const annual = yearEvents.filter((event) => eventBelongs(event, module));
      const sourceDetails = moduleSources(module.id).map((source) => {
        let rows = sourceRows[source.id] ?? [];
        if (source.id === "emotions") rows = rows.filter((row) => String(row.title ?? "").startsWith("Emoción ·"));
        if (source.id === "games") rows = rows.filter((row) => ["game_steam", "game_completion"].includes(String(row.activity_type ?? "")) || /pel[ií]cula|serie|videojuego/i.test(String(row.notes ?? "")));
        if (source.id === "journal") rows = rows.filter((row) => !String(row.title ?? "").startsWith("Emoción ·"));
        const inMonth = rows.filter((row) => recordDate(row, source.dateColumn) >= month + "-01" && recordDate(row, source.dateColumn) < nextMonthValue(month) + "-01");
        const priorRows = month.endsWith("-01") ? previousSourceRows[source.id] ?? [] : rows;
        const previous = priorRows.filter((row) => recordDate(row, source.dateColumn) >= previousMonthValue(month) + "-01" && recordDate(row, source.dateColumn) < month + "-01");
        const count = rows.length;
        return {
          name: source.table,
          current: inMonth,
          previous: previous,
          annual: count,
          dateColumn: source.dateColumn,
        };
      });
      const directCurrent = sourceDetails.reduce((sum, source) => sum + source.current.length, 0);
      const directPrevious = sourceDetails.reduce((sum, source) => sum + source.previous.length, 0);
      const directAnnual = sourceDetails.reduce((sum, source) => sum + source.annual, 0);
      const eventSummary = current.length ? "Eventos de bitácora complementarios: " + current.length : "";
      const detail = sourceDetails.map((source) =>
        source.name + ": " + source.current.length + " en el mes; " + source.previous.length + " el mes anterior; " + source.annual + " en el año." +
        (source.current.length ? "\n" + source.current.slice(0, 80).map((row) => describeRecord(row, source.dateColumn)).join("\n") : "")
      ).join("\n");
      return [
        "### " + module.label,
        "Registros de fuentes directas del mes: " + directCurrent,
        "Registros de fuentes directas del mes anterior: " + directPrevious,
        "Registros acumulados en las fuentes del año: " + directAnnual,
        eventSummary,
        detail || "No hay fuentes directas configuradas para este módulo.",
        "Nota: los recuentos reflejan registros almacenados en las tablas indicadas; no equivalen por sí solos al cumplimiento de metas.",
      ].filter(Boolean).join("\n");
    }).join("\n\n");
    const total = included.reduce((sum, module) => sum + moduleSources(module.id).reduce((subtotal, source) => {
      let rows = sourceRows[source.id] ?? [];
      if (source.id === "emotions") rows = rows.filter((row) => String(row.title ?? "").startsWith("Emoción ·"));
      if (source.id === "journal") rows = rows.filter((row) => !String(row.title ?? "").startsWith("Emoción ·"));
      return subtotal + rows.filter((row) => recordDate(row, source.dateColumn) >= month + "-01" && recordDate(row, source.dateColumn) < nextMonthValue(month) + "-01").length;
    }, 0), 0);
    const prevTotal = included.reduce((sum, module) => sum + moduleSources(module.id).reduce((subtotal, source) => {
      let rows = month.endsWith("-01") ? previousSourceRows[source.id] ?? [] : sourceRows[source.id] ?? [];
      if (source.id === "emotions") rows = rows.filter((row) => String(row.title ?? "").startsWith("Emoción ·"));
      if (source.id === "games") rows = rows.filter((row) => ["game_steam", "game_completion"].includes(String(row.activity_type ?? "")) || /pel[ií]cula|serie|videojuego/i.test(String(row.notes ?? "")));
      if (source.id === "journal") rows = rows.filter((row) => !String(row.title ?? "").startsWith("Emoción ·"));
      return subtotal + rows.filter((row) => recordDate(row, source.dateColumn) >= previousMonthValue(month) + "-01" && recordDate(row, source.dateColumn) < month + "-01").length;
    }, 0), 0);
    return [
      "# EVALUACIÓN PERSONAL MENSUAL",
      "Periodo: " + formatMonth(month),
      "Módulos incluidos: " + included.map((item) => item.label).join(", "),
      "",
      "## RESUMEN CUANTITATIVO DE LA BITÁCORA",
      "Registros almacenados este mes en las fuentes directas seleccionadas: " + total,
      "Registros del mes anterior en las fuentes directas: " + prevTotal,
      "Registros acumulados en las fuentes directas del año: " + included.reduce((sum, module) => sum + moduleSources(module.id).reduce((subtotal, source) => subtotal + (sourceRows[source.id] ?? []).length, 0), 0),
      "",
      "## DATOS POR MÓDULO",
      lines || "No hay módulos seleccionados.",
      "",
      "## LIMITACIONES DE LOS DATOS",
      "Este informe consulta directamente las tablas indicadas en cada módulo y añade los eventos disponibles de la bitácora central. Algunas funciones, objetivos o integraciones pueden no tener un registro de actividad fechado; los ceros no demuestran inactividad. No se calculan porcentajes de cumplimiento si no existe una meta y un denominador verificables.",
      "",
      "## PROMPT DE ANÁLISIS",
      PROMPT,
    ].join("\n");
  }, [query.data, bounds, month, selected, today]);

  const copy = async () => {
    if (!report || !query.data) return;
    try {
      await navigator.clipboard.writeText(report);
      toast.success("Evaluación completa copiada. Ya puedes pegarla en ChatGPT o Gemini.");
    } catch {
      toast.error("El navegador no permitió copiar. Selecciona el texto de la vista previa y cópialo manualmente.");
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5 pb-24">
      <header className="space-y-1">
        <div className="flex items-center gap-2"><ClipboardCheck className="h-5 w-5 text-primary" /><h1 className="text-xl font-semibold">Evaluación mensual con IA</h1></div>
        <p className="text-sm text-muted-foreground">Prepara tus datos y el prompt en un solo texto para copiarlo en ChatGPT, Gemini o la IA que prefieras.</p>
      </header>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="h-4 w-4" /> Periodo y módulos</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="evaluation-month">Mes que deseas evaluar</Label>
            <input id="evaluation-month" type="month" value={month} max={today} onChange={(event) => setMonth(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Módulos incluidos ({selected.length}/{MODULES.length})</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(selected.length === MODULES.length ? [] : MODULES.map((item) => item.id))}>
              {selected.length === MODULES.length ? "Desmarcar todos" : "Marcar todos"}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {MODULES.map((module) => (
              <label key={module.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-3 text-sm">
                <Checkbox checked={selected.includes(module.id)} onCheckedChange={(checked) => setSelected((current) => checked ? [...current, module.id] : current.filter((id) => id !== module.id))} />
                <span>{module.label}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Todos vienen seleccionados inicialmente. Puedes excluir áreas antes de generar el texto.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-4 w-4" /> Informe listo para copiar</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {query.isLoading ? <div className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" /> Recopilando los registros del periodo…</div> : query.isError ? <p className="text-sm text-destructive">No se pudieron consultar los eventos. Revisa tu conexión e inténtalo de nuevo.</p> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{report.length.toLocaleString("es-CO")} caracteres · {selected.length} módulos</p>
                <Button type="button" onClick={copy} disabled={selected.length === 0}><Copy className="mr-2 h-4 w-4" /> Copiar evaluación completa</Button>
              </div>
              <textarea readOnly value={report} rows={18} className="w-full resize-y rounded-lg border border-input bg-muted/30 p-3 font-mono text-xs leading-relaxed text-foreground" aria-label="Vista previa del informe y prompt" />
            </>
          )}
        </CardContent>
      </Card>

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm">
        <div className="mb-1 flex items-center gap-2 font-medium"><Sparkles className="h-4 w-4" /> Transparencia de los datos</div>
        POS consulta directamente los registros fechados de los módulos y añade eventos de la bitácora central. Los módulos sin registros o sin una fuente fechada no se califican como inactividad ni como falta de productividad.
      </div>
    </main>
  );
}

function nextMonthValue(value: string) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
}

function previousMonthValue(value: string) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
}
