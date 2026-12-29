import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, CheckCheck, ClipboardCheck, Copy, FileText, LoaderCircle, Sparkles } from "lucide-react";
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
  { id: "organizacion", label: "Organización", entities: ["habit_logs", "work_items", "work_sessions"] },
  { id: "finanzas", label: "Finanzas", entities: ["finance_transactions"] },
  { id: "salud", label: "Salud", entities: ["health_metrics"] },
  { id: "deportes", label: "Deportes", entities: ["sport_activities"] },
  { id: "diario", label: "Diario", entities: ["journal_entries"] },
  { id: "emociones", label: "Emociones", entities: ["emotional_entries", "emotion_logs"] },
  { id: "ocio", label: "Entretenimiento", entities: ["learning_sessions", "learning_items"] },
  { id: "vida", label: "Vida", entities: ["life_goals", "routines", "routine_logs", "checklists", "bucket_list"] },
  { id: "aprendizaje", label: "Aprendizaje", entities: ["learning_sessions", "learning_items"] },
  { id: "relaciones", label: "Relaciones", entities: ["relationship_interactions"] },
  { id: "espiritualidad", label: "Espiritualidad", entities: ["spiritual_entries"] },
  { id: "gamificacion", label: "Gamificación", entities: ["gamification_xp_events", "gamification_achievements"] },
] as const;

type LifeEvent = {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  event_at: string;
  payload: Record<string, unknown> | null;
};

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
      const [yearEvents, previousEvents] = await Promise.all([
        fetchEvents(bounds.yearStart, bounds.nextYear),
        fetchEvents(bounds.previousStart, bounds.start),
      ]);
      return { yearEvents, previousEvents };
    },
    staleTime: 60_000,
  });

  const report = useMemo(() => {
    const yearEvents = query.data?.yearEvents ?? [];
    const previousEvents = query.data?.previousEvents ?? [];
    const currentEvents = yearEvents.filter((event) => event.event_at >= bounds.start && event.event_at < bounds.end);
    const previousMonth = monthBounds(previousMonthValue(month));
    const priorMonthEvents = month === today.slice(0, 4) + "-01" ? previousEvents : yearEvents.filter((event) => event.event_at >= previousMonth.start && event.event_at < previousMonth.end);
    const included = MODULES.filter((item) => selected.includes(item.id));
    const eventBelongs = (event: LifeEvent, module: typeof MODULES[number]) => (module.entities as readonly string[]).includes(event.entity_type);
    const lines = included.map((module) => {
      const current = currentEvents.filter((event) => eventBelongs(event, module));
      const prior = priorMonthEvents.filter((event) => eventBelongs(event, module));
      const annual = yearEvents.filter((event) => eventBelongs(event, module));
      const covered = current.length + prior.length + annual.length > 0 || module.entities.some((entity) => ["habit_logs", "work_items", "work_sessions", "finance_transactions", "health_metrics", "journal_entries", "learning_sessions", "relationship_interactions", "spiritual_entries"].includes(entity));
      return [
        "### " + module.label,
        "Registros del mes: " + current.length,
        "Registros del mes anterior: " + prior.length,
        "Registros acumulados del año: " + annual.length,
        "Cobertura de la bitácora: " + (covered ? "hay fuente de eventos para esta área" : "sin eventos disponibles en la bitácora central; no interpretar como inactividad"),
        current.length ? "Detalle del mes:\\n" + current.slice(0, 100).map(describeEvent).join("\\n") : "Detalle del mes: sin eventos registrados en la bitácora central.",
      ].join("\\n");
    }).join("\\n\\n");
    const total = included.reduce((sum, module) => sum + currentEvents.filter((event) => eventBelongs(event, module)).length, 0);
    const prevTotal = included.reduce((sum, module) => sum + priorMonthEvents.filter((event) => eventBelongs(event, module)).length, 0);
    return [
      "# EVALUACIÓN PERSONAL MENSUAL",
      "Periodo: " + formatMonth(month),
      "Módulos incluidos: " + included.map((item) => item.label).join(", "),
      "",
      "## RESUMEN CUANTITATIVO DE LA BITÁCORA",
      "Eventos registrados este mes en los módulos seleccionados: " + total,
      "Eventos del mes anterior: " + prevTotal,
      "Eventos acumulados en el año calendario: " + included.reduce((sum, module) => sum + yearEvents.filter((event) => eventBelongs(event, module)).length, 0),
      "",
      "## DATOS POR MÓDULO",
      lines || "No hay módulos seleccionados.",
      "",
      "## LIMITACIONES DE LOS DATOS",
      "Este informe se construye con los eventos que POS ha emitido a su bitácora central (life_events). No todos los módulos y tipos de registro tienen actualmente un emisor conectado. Un cero o una sección sin eventos significa que no hay datos disponibles en esta fuente, no que la actividad no se haya realizado. No se calculan porcentajes de metas cuando la bitácora no contiene sus objetivos y denominadores.",
      "",
      "## PROMPT DE ANÁLISIS",
      PROMPT,
    ].join("\\n");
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
        La versión inicial utiliza la bitácora central de POS. Los módulos que todavía no envían todos sus registros a esa bitácora se identificarán como cobertura pendiente, nunca como falta de productividad.
      </div>
    </main>
  );
}

function previousMonthValue(value: string) {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
}
