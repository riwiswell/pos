import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookOpen, ImagePlus, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/common/RichTextEditor";
import { SafeRichText } from "@/components/common/SafeRichText";
import { ErrorState } from "@/components/common/States";
import { CoverLightbox } from "@/components/learning/CoverLightbox";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalDate } from "@/hooks/use-global-date";
import { useLGList, useLGMutations } from "@/hooks/use-life-graph";
import { usePrivatePhotos } from "@/hooks/use-private-photos";
import { privateMediaService } from "@/services/private-media.service";
import { todayISO } from "@/lib/date";
import { useHabits, useLogsRange } from "@/hooks/use-habits";
import { usePersonalRecentList } from "@/hooks/use-personal-domains";

const GOAL_META_PREFIX = "pos-goal:v1:";
type GoalHistory = { period: string; amount: number; note?: string; source?: string };
type GoalMeta = {
  version: 1;
  target: number | null;
  unit: string;
  period: "annual" | "monthly";
  category: string;
  startValue: number;
  history: GoalHistory[];
  importedFrom?: string;
  derived?: boolean;
};

function readGoalMeta(goal: any): GoalMeta {
  const raw = String(goal?.goal_type ?? "");
  if (raw.startsWith(GOAL_META_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(GOAL_META_PREFIX.length));
      return {
        version: 1,
        target: parsed.target == null ? null : Math.max(0, Number(parsed.target) || 0),
        unit: String(parsed.unit || ""),
        period: parsed.period === "monthly" ? "monthly" : "annual",
        category: String(parsed.category || goal.area || "Personal"),
        startValue: Math.max(0, Number(parsed.startValue) || 0),
        history: Array.isArray(parsed.history)
          ? parsed.history.filter((item: any) => item && typeof item.period === "string" && Number.isFinite(Number(item.amount)) && Number(item.amount) >= 0)
              .map((item: any) => ({ period: String(item.period), amount: Number(item.amount), note: item.note ? String(item.note) : undefined, source: item.source ? String(item.source) : undefined }))
          : [],
        importedFrom: parsed.importedFrom ? String(parsed.importedFrom) : undefined,
        derived: parsed.derived === true,
      };
    } catch {
      // Keep older life_goals rows readable even when their goal_type is not a POS goal package.
    }
  }
  return {
    version: 1,
    target: null,
    unit: "",
    period: "annual",
    category: String(goal?.area || "Personal"),
    startValue: 0,
    history: [],
  };
}
function writeGoalMeta(meta: GoalMeta) {
  return GOAL_META_PREFIX + JSON.stringify(meta);
}
function sumHistory(meta: GoalMeta, period?: string) {
  return meta.startValue + meta.history.reduce((sum, item) => sum + (period && item.period !== period ? 0 : item.amount), 0);
}
function progressPercent(value: number, target: number | null) {
  return target && target > 0 ? Math.max(0, value / target * 100) : 0;
}
function formatGoalPeriod(period: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
    .toLocaleDateString("es-CO", { month: "long", year: "numeric", timeZone: "UTC" });
}
function formatGoalDate(value: string) {
  if (!value) return "";
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
}
function normalizeGoalText(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();
}
function monthsThrough(year: string, monthKey: string): string[] {
  const lastMonth = Math.max(1, Math.min(12, Number(monthKey.slice(5, 7)) || 12));
  return Array.from({ length: lastMonth }, (_, index) => year + "-" + String(index + 1).padStart(2, "0"));
}
function bookMatchesPlan(book: any, planEntry: string) {
  const expected = normalizeGoalText(planEntry.replace(/^[^:]+:\s*/, "").replace(/\([^)]*\)/g, ""));
  const title = normalizeGoalText(book?.title);
  const author = normalizeGoalText(book?.author);
  if (!expected || title.length < 8) return false;
  return expected.includes(title) || title.includes(expected) || Boolean(author && author.length > 3 && expected.includes(author) && title.length > 8);
}
function isImportedGoal(goal: any) {
  return IMPORTED_GOALS.some((seed) => seed.title === goal?.title);
}
function seededHistory(values: (number | null)[]) {
  return values.flatMap((amount, index) => amount == null ? [] : [{
    period: "2026-" + String(index + 1).padStart(2, "0"),
    amount,
    source: "Planificador 2026.xlsx",
  }]);
}
const PERSONAL_BOOKS = [
  "Enero: Los 5 lenguajes del amor — Gary Chapman",
  "Febrero: El hombre en busca de sentido — Viktor Frankl",
  "Marzo: El arte de la guerra — Sun Tzu",
  "Abril: Roba como un artista — Austin Kleon",
  "Mayo: El camino hacia la riqueza — Benjamín Franklin",
  "Junio: La tregua — Mario Benedetti",
  "Julio: El elemento — Ken Robinson (versión corta)",
  "Agosto: Cartas a un joven poeta — Rainer Maria Rilke",
  "Septiembre: El caballero de la armadura oxidada — Robert Fisher",
  "Octubre: ¿Quién se ha llevado mi queso? — Spencer Johnson",
  "Noviembre: La paradoja — James C. Hunter",
  "Diciembre: El hombre más rico de Babilonia — George S. Clason",
];
const ART_BOOKS = [
  "Enero: La historia del arte — E. H. Gombrich (capítulos 1–7)",
  "Febrero: La historia del arte — E. H. Gombrich (capítulos 8–13)",
  "Marzo: La historia del arte — E. H. Gombrich (capítulos 14–18)",
  "Abril: La historia del arte — E. H. Gombrich (capítulos 19–23)",
  "Mayo: La historia del arte — E. H. Gombrich (capítulos 24–28)",
  "Junio: Aprender a dibujar con el lado derecho del cerebro — Betty Edwards",
  "Julio: Notas de diario — Leonardo da Vinci",
  "Agosto: Punto y línea sobre el plano — Wassily Kandinsky",
  "Septiembre: El ABC de la Bauhaus — Lupton y Miller",
  "Octubre: Modos de ver — John Berger",
  "Noviembre: Interaction of Color — Josef Albers (versión bolsillo)",
  "Diciembre: Escritos de un salvaje — Paul Gauguin",
];
const IMPORTED_GOALS = [
  {
    title: "Recorrer 1.500 km en bicicleta",
    area: "Salud",
    status: "active",
    target_date: "2026-12-31",
    notes: "Meta anual de 1.500 km. El avance procede de actividades de ciclismo sincronizadas desde Strava.",
    meta: { target: 1500, unit: "km", period: "annual", category: "Salud", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Caminar 250 minutos",
    area: "Salud",
    status: "active",
    target_date: "2026-12-31",
    notes: "Meta anual de 250 minutos. El avance procede de actividades de caminata sincronizadas desde Strava; no se convierten registros de otra unidad.",
    meta: { target: 250, unit: "minutos", period: "annual", category: "Salud", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Leer 2.378 capítulos de la Biblia",
    area: "Espiritualidad",
    status: "active",
    target_date: "2026-12-31",
    notes: "Avance importado: 270 capítulos entre enero y mayo (93 + 84 + 63 + 30 + 0). La celda de total del Excel suma por error los acumulados mensuales y muestra 1.050; usamos la suma de los capítulos mensuales para no inflar el progreso.",
    meta: { target: 2378, unit: "capítulos", period: "annual", category: "Espiritualidad", startValue: 0, history: seededHistory([93, 84, 63, 30, 0]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Inglés",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo anual del Planificador 2026: 24 días de estudio. Avance real: 33 días (137,5 %).",
    meta: { target: 24, unit: "días de estudio", period: "annual", category: "Idiomas", startValue: 0, history: seededHistory([6, 6, 8, 6, 7]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Francés",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo anual del Planificador 2026: 180 días de estudio (15 al mes). Avance real: 39 días.",
    meta: { target: 180, unit: "días de estudio", period: "annual", category: "Idiomas", startValue: 0, history: seededHistory([9, 10, 0, 0, 0, 14, 6]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Italiano",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo anual del Planificador 2026: 96 días de estudio (8 al mes). Avance real: 14 días.",
    meta: { target: 96, unit: "días de estudio", period: "annual", category: "Idiomas", startValue: 0, history: seededHistory([8, 6]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Portugués",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo anual del Planificador 2026: 60 días de estudio. El detalle diario confirma 78 días únicos (6, 5, 23, 23, 19 y 2 por mes). Las 78 fechas del archivo Duolingo coinciden exactamente con HAB-008; son las mismas prácticas, no 78 adicionales.",
    meta: { target: 60, unit: "días de estudio", period: "annual", category: "Idiomas", startValue: 0, history: seededHistory([6, 5, 23, 23, 19, 2]).map((entry) => ({ ...entry, source: "POS_Habitos_Historicos_Preparacion.xlsx + Historial_Duolingo_164_practicas_preparacion.xlsx" })), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Leer 12 libros personales",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Uno por mes. Lista del Planificador 2026:\n" + PERSONAL_BOOKS.join("\n"),
    meta: { target: 12, unit: "libros", period: "annual", category: "Lectura personal", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Leer 12 libros de estudio de arte",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Uno por mes para estudiar arte. Lista del Planificador 2026:\n" + ART_BOOKS.join("\n"),
    meta: { target: 12, unit: "libros", period: "annual", category: "Estudio de arte", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Intimidad: mínimo 10 días al mes",
    area: "Relaciones",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo privado de al menos 10 días al mes. El avance se toma del hábito Intimidad en Hábitos; una fecha completada cuenta una sola vez.",
    meta: { target: 10, unit: "días", period: "monthly", category: "Relaciones", startValue: 0, history: [], importedFrom: "POS_Habitos_Historicos_Preparacion.xlsx" },
  },
  {
    title: "Cita / Tiempo de Calidad con Angie",
    area: "Relaciones",
    status: "active",
    target_date: "2026-12-31",
    notes: "Indicador de conexión con Angie. Usa el hábito Cita / Tiempo de Calidad y las interacciones registradas en Relaciones; cuenta días por mes, sin imponer una cuota artificial de citas.",
    meta: { target: null, unit: "días de conexión", period: "annual", category: "Relaciones", startValue: 0, history: [], importedFrom: "POS_Habitos_Historicos_Preparacion.xlsx" },
  },
  {
    title: "Correr / trotar (objetivo pausado)",
    area: "Salud",
    status: "paused",
    target_date: "2026-12-31",
    notes: "Objetivo conservado como referencia histórica. Lo dejamos pausado porque indicaste que tu médico te prohibió correr o trotar. POS no lo contará como objetivo activo ni te recomendará reanudarlo.",
    meta: { target: null, unit: "actividad", period: "annual", category: "Salud", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
];

export function GoalsPage() {
  const q = useLGList("life_goals");
  const m = useLGMutations("life_goals");
  const learningItemsQuery = useLGList("learning_items");
  const learningSessionsQuery = useLGList("learning_sessions", "session_date");
  const languageProfilesQuery = useLGList("language_profiles");
  const relationshipsQuery = useLGList("relationships");
  const relationshipInteractionsQuery = useLGList("relationship_interactions", "interaction_on");
  const privateGoalHistoryQuery = useLGList("life_goal_private_history_days", "occurred_on");
  const habitsQuery = useHabits(true);
  const sportActivitiesQuery = usePersonalRecentList<any>("sport_activities", "activity_date", 1000);
  const { date } = useGlobalDate();
  const year = date.slice(0, 4);
  const habitLogsQuery = useLogsRange(year + "-01-01", date, Boolean(date));
  const seeded = useRef(false);
  const [editing, setEditing] = useState<any>(null);
  const [title, setTitle] = useState("");
  const [area, setArea] = useState("Personal");
  const [target, setTarget] = useState("");
  const [unit, setUnit] = useState("veces");
  const [period, setPeriod] = useState<"annual" | "monthly">("annual");
  const [status, setStatus] = useState("active");
  const [deadline, setDeadline] = useState("2026-12-31");
  const [notes, setNotes] = useState("");
  const [contributionFor, setContributionFor] = useState<string | null>(null);
  const [contributionAmount, setContributionAmount] = useState("1");
  const [contributionNote, setContributionNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const monthKey = date.slice(0, 7);

  useEffect(() => {
    if (!q.isSuccess || seeded.current) return;
    seeded.current = true;
    void (async () => {
      try {
        const existing = new Map((q.data || []).map((goal: any) => [
          String(goal.title || "").trim().toLocaleLowerCase("es"),
          goal,
        ]));
        let added = 0;
        let repaired = 0;

        for (const seed of IMPORTED_GOALS) {
          const key = seed.title.toLocaleLowerCase("es");
          const legacyBicycle = seed.title === "Recorrer 1.500 km en bicicleta"
            ? existing.get("recorrer 1.000 km en bicicleta")
            : undefined;
          const goal = existing.get(key) || legacyBicycle;

          if (goal) {
            const meta = readGoalMeta(goal);
            const nextMeta: GoalMeta = { ...meta, history: [...meta.history] };
            const patch: Record<string, unknown> = {};
            let historyChanged = false;



            const desiredMeta = seed.meta as GoalMeta;
            if (meta.importedFrom === "Planificador 2026.xlsx" || meta.importedFrom === "POS_Habitos_Historicos_Preparacion.xlsx") {
              if (nextMeta.target !== desiredMeta.target || nextMeta.unit !== desiredMeta.unit || nextMeta.period !== desiredMeta.period || nextMeta.category !== desiredMeta.category) {
                nextMeta.target = desiredMeta.target;
                nextMeta.unit = desiredMeta.unit;
                nextMeta.period = desiredMeta.period;
                nextMeta.category = desiredMeta.category;
                historyChanged = true;
              }
            }
            if (seed.title === "Leer 12 libros personales" || seed.title === "Leer 12 libros de estudio de arte") {
              const cleanHistory = nextMeta.history.filter((entry) => entry.source !== "Lectura confirmada por Ricardo");
              if (cleanHistory.length !== nextMeta.history.length) { nextMeta.history = cleanHistory; historyChanged = true; }
            }
            if (seed.title === "Intimidad: mínimo 10 días al mes" || seed.title === "Cita / Tiempo de Calidad con Angie") {
              const seedHistory = desiredMeta.history;
              const otherHistory = nextMeta.history.filter((entry) => !["Planificador 2026.xlsx", "POS_Habitos_Historicos_Preparacion.xlsx"].includes(String(entry.source || "")));
              const nextHistory = [...otherHistory, ...seedHistory];
              if (JSON.stringify(nextMeta.history) !== JSON.stringify(nextHistory)) { nextMeta.history = nextHistory; historyChanged = true; }
            }

            if (seed.title === "Recorrer 1.500 km en bicicleta") {
              nextMeta.target = 1500;
              nextMeta.unit = "km";
              nextMeta.period = "annual";
              nextMeta.category = "Salud";
              const bikeProgress = progressPercent(sumHistory(nextMeta), 1500);
              if (
                goal.title !== seed.title ||
                goal.area !== "Salud" ||
                goal.status !== "active" ||
                goal.target_date !== seed.target_date ||
                goal.notes !== seed.notes ||
                Number(meta.target) !== 1500 ||
                meta.unit !== "km" ||
                meta.period !== "annual" ||
                meta.category !== "Salud" ||
                Number(goal.progress) !== bikeProgress
              ) {
                patch.title = seed.title;
                patch.area = "Salud";
                patch.status = "active";
                patch.target_date = seed.target_date;
                patch.notes = seed.notes;
                patch.progress = bikeProgress;
                patch.goal_type = writeGoalMeta(nextMeta);
                repaired += 1;
              }
              existing.delete("recorrer 1.000 km en bicicleta");
              existing.set(key, goal);
            } else {
              const measured = nextMeta.period === "monthly" ? sumHistory(nextMeta, monthKey) : sumHistory(nextMeta);
              const expectedProgress = progressPercent(measured, nextMeta.target);
              if (historyChanged || Number(goal.progress) !== expectedProgress) {
                patch.progress = expectedProgress;
                patch.goal_type = writeGoalMeta(nextMeta);
                repaired += 1;
              }
            }

            if (Object.keys(patch).length > 0) {
              if (!patch.goal_type) patch.goal_type = writeGoalMeta(nextMeta);
              await m.update.mutateAsync({ id: goal.id, patch });
            }
            existing.set(key, { ...goal, ...patch });
            continue;
          }

          const meta = seed.meta as GoalMeta;
          const created = await m.create.mutateAsync({
            title: seed.title,
            area: seed.area,
            status: seed.status,
            progress: progressPercent(meta.period === "monthly" ? sumHistory(meta, monthKey) : sumHistory(meta), meta.target),
            target_date: seed.target_date,
            notes: seed.notes,
            goal_type: writeGoalMeta(meta),
          });
          existing.set(key, created);
          added += 1;
        }
        if (added) toast.success("Tus objetivos del Planificador 2026 ya están en POS.");
        else if (repaired) toast.success("Se corrigieron objetivos e historiales importados de VIDA.");
      } catch (error) {
        seeded.current = false;
        toast.error(error instanceof Error ? "No se pudieron cargar todas las metas: " + error.message : "No se pudieron cargar todas las metas.");
      }
    })();
  }, [q.isSuccess, q.data, m.create.mutateAsync]);

  const resetForm = () => {
    setEditing(null); setTitle(""); setArea("Personal"); setTarget(""); setUnit("veces");
    setPeriod("annual"); setStatus("active"); setDeadline("2026-12-31"); setNotes("");
    setShowCreateForm(false);
  };
  const beginEdit = (goal: any) => {
    const meta = readGoalMeta(goal);
    setEditing(goal); setTitle(goal.title || ""); setArea(meta.category || goal.area || "Personal");
    setTarget(meta.target == null ? "" : String(meta.target)); setUnit(meta.unit || "veces");
    setPeriod(meta.period); setStatus(goal.status || "active"); setDeadline(goal.target_date || "");
    setNotes(goal.notes || ""); setContributionFor(null); setShowCreateForm(true);
  };
  const saveGoal = async () => {
    if (!title.trim()) { toast.error("Escribe el nombre de la meta."); return; }
    const parsedTarget = target.trim() ? Number(target.replace(",", ".")) : null;
    if (target.trim() && (!Number.isFinite(parsedTarget) || Number(parsedTarget) <= 0)) {
      toast.error("La cantidad objetivo debe ser mayor que cero."); return;
    }
    const previousMeta = editing ? readGoalMeta(editing) : {
      version: 1 as const, target: null, unit: "", period: "annual" as const, category: area,
      startValue: 0, history: [] as GoalHistory[],
    };
    const nextMeta: GoalMeta = {
      ...previousMeta,
      target: parsedTarget,
      unit: unit.trim(),
      period,
      category: area.trim() || "Personal",
    };
    const current = sumHistory(nextMeta);
    setSaving(true);
    try {
      const patch = {
        title: title.trim(), area: area.trim() || "Personal", status,
        progress: progressPercent(current, parsedTarget),
        target_date: deadline || null, notes: notes || null, goal_type: writeGoalMeta(nextMeta),
      };
      if (editing) await m.update.mutateAsync({ id: editing.id, patch });
      else await m.create.mutateAsync(patch);
      toast.success(editing ? "Meta actualizada." : "Meta creada.");
      resetForm();
    } catch {
      // The mutation hook shows the persistence error; keep the form intact for correction.
    } finally { setSaving(false); }
  };
  const addContribution = async (goal: any) => {
    const amount = Number(contributionAmount.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) { toast.error("Escribe una cantidad mayor que cero."); return; }
    const meta = readGoalMeta(goal);
    const nextMeta: GoalMeta = {
      ...meta,
      history: [...meta.history, { period: monthKey, amount, note: contributionNote.trim() || undefined, source: "POS" }],
    };
    const currentMonth = sumHistory(nextMeta, monthKey);
    const overall = sumHistory(nextMeta);
    const measured = meta.period === "monthly" ? currentMonth : overall;
    try {
      await m.update.mutateAsync({ id: goal.id, patch: { goal_type: writeGoalMeta(nextMeta), progress: progressPercent(measured, meta.target) } });
      setContributionFor(null); setContributionAmount("1"); setContributionNote("");
      toast.success("Avance registrado en " + goal.title + ".");
    } catch {
      // Keep the dialog values so the user can retry.
    }
  };

  const goals = q.data || [];
  const derivedByGoal = useMemo(() => {
    const result = new Map<string, { meta: GoalMeta; source: string; note: string }>();
    const items = learningItemsQuery.data ?? [];
    const sessions = learningSessionsQuery.data ?? [];
    const relationships = relationshipsQuery.data ?? [];
    const interactions = relationshipInteractionsQuery.data ?? [];
    const privateGoalHistory = privateGoalHistoryQuery.data ?? [];
    const habits = habitsQuery.data ?? [];
    const habitLogs = habitLogsQuery.data ?? [];
    const sportActivities = (sportActivitiesQuery.data ?? []).filter((entry: any) => String(entry.activity_date || "").startsWith(year) && String(entry.activity_date || "") <= date);
    const periods = monthsThrough(year, monthKey);
    const makeHistory = (counts: Map<string, number>, source: string, includeZeros = false) => periods
      .filter((period) => includeZeros || (counts.get(period) ?? 0) > 0)
      .map((period) => ({ period, amount: counts.get(period) ?? 0, source }));
    const languageGoals: Record<string, { target: number; locales: string[]; codes: string[] }> = {
      "estudiar ingles": { target: 24, codes: ["en"], locales: ["en-US", "en-GB", "en-CA", "en-AU", "en-NZ"] },
      "estudiar portugues": { target: 60, codes: ["pt"], locales: ["pt-BR", "pt-PT"] },
      "estudiar frances": { target: 180, codes: ["fr"], locales: ["fr-FR", "fr-CA", "fr-BE", "fr-CH"] },
      "estudiar italiano": { target: 96, codes: ["it"], locales: ["it-IT", "it-CH"] },
    };
    const completionDatesByBook = new Map<string, string[]>();
    for (const session of sessions) {
      if (session.activity_type === "book_completion" && session.learning_item_id && String(session.session_date || "").startsWith(year)) {
        const id = String(session.learning_item_id);
        completionDatesByBook.set(id, [...(completionDatesByBook.get(id) ?? []), String(session.session_date)]);
      }
    }
    const completedBooks = items.filter((item: any) => item.kind === "book" && (
      item.status === "completed" || Number(item.progress) >= 100 || completionDatesByBook.has(String(item.id))
    ));
    const buildReadingMeta = (base: GoalMeta, plan: string[]) => {
      const byBook = new Map<string, { date: string; title: string }>();
      for (const book of completedBooks) {
        if (!plan.some((entry) => bookMatchesPlan(book, entry))) continue;
        const dates = completionDatesByBook.get(String(book.id)) ?? [];
        const completionDate = dates.sort()[0] || String(book.completed_on || "").slice(0, 10);
        if (!completionDate.startsWith(year) || completionDate > date) continue;
        const identity = normalizeGoalText(book.title) || String(book.id);
        if (!byBook.has(identity)) byBook.set(identity, { date: completionDate, title: String(book.title || "Libro terminado") });
      }
      const counts = new Map<string, number>();
      for (const book of byBook.values()) {
        const period = book.date.slice(0, 7);
        counts.set(period, (counts.get(period) ?? 0) + 1);
      }
      return {
        meta: { ...base, target: 12, unit: "libros", period: "annual" as const, startValue: 0, history: makeHistory(counts, "Aprendizaje → Libros") },
        note: byBook.size + " libros terminados verificados en Aprendizaje → Libros; cada título se cuenta una sola vez.",
      };
    };
    for (const goal of goals) {
      const base = readGoalMeta(goal);
      const key = normalizeGoalText(goal.title);
      const language = languageGoals[key];
      if (language) {
        const profiles = (languageProfilesQuery.data ?? []).filter((profile: any) =>
          language.codes.includes(String(profile.language_code || "").toLowerCase()) || language.locales.includes(String(profile.locale_code || ""))
        );
        const locales = new Set([...language.locales, ...profiles.map((profile: any) => String(profile.locale_code || "")).filter(Boolean)]);
        const counts = new Map<string, number>();
        const actualDaysByMonth = new Map<string, Set<string>>();
        for (const session of sessions) {
          const sessionDate = String(session.session_date || "");
          if (session.activity_type !== "language" || !locales.has(String(session.resource_url || "")) || !sessionDate.startsWith(year) || sessionDate > date) continue;
          const period = sessionDate.slice(0, 7);
          if (!actualDaysByMonth.has(period)) actualDaysByMonth.set(period, new Set<string>());
          actualDaysByMonth.get(period)!.add(sessionDate);
        }
        const seededByMonth = new Map(base.history.filter((entry) => entry.period.startsWith(year)).map((entry) => [entry.period, entry.amount]));
        for (const period of periods) {
          const actual = actualDaysByMonth.get(period)?.size ?? 0;
          const seeded = seededByMonth.get(period) ?? 0;
          if (actual > 0 || seededByMonth.has(period)) counts.set(period, Math.max(actual, seeded));
        }
        const history = makeHistory(counts, "Planificador 2026 + Aprendizaje → Idiomas", true);
        const actualTotal = [...actualDaysByMonth.values()].reduce((sum, days) => sum + days.size, 0);
        const planTotal = [...seededByMonth.values()].reduce((sum, amount) => sum + amount, 0);
        result.set(String(goal.id), {
          meta: { ...base, target: language.target, unit: "días de estudio", period: "annual", category: "Idiomas", startValue: 0, history },
          source: "Planificador 2026 + Aprendizaje → Idiomas",
          note: "Se conserva el dato del planificador y se cotejan las sesiones de Aprendizaje por mes con el mayor valor, sin sumar días duplicados. Planificador: " + planTotal + " días; Aprendizaje: " + actualTotal + " días únicos.",
        });
        continue;
      }
      if (key === "leer 12 libros personales") {
        const built = buildReadingMeta(base, PERSONAL_BOOKS);
        result.set(String(goal.id), { ...built, source: "Aprendizaje → Libros" });
        continue;
      }
      if (key === "leer 12 libros de estudio de arte") {
        const built = buildReadingMeta(base, ART_BOOKS);
        result.set(String(goal.id), { ...built, source: "Aprendizaje → Libros" });
        continue;
      }
      if (key === "intimidad minimo 10 dias al mes") {
        const habit = habits.find((entry: any) => normalizeGoalText(entry.name) === "intimidad");
        const days = new Set(habitLogs.filter((log: any) => log.habit_id === habit?.id && (log.completed === true || Number(log.value) > 0))
          .map((log: any) => String(log.date || "")).filter((logDate: string) => logDate.startsWith(year) && logDate <= date));
        const historicalDays = new Set(privateGoalHistory.filter((entry: any) => entry.goal_key === "intimacy")
          .map((entry: any) => String(entry.occurred_on || "").slice(0, 10))
          .filter((day: string) => day.startsWith(year) && day <= date));
        const allDays = new Set([...historicalDays, ...days]);
        const counts = new Map<string, number>();
        for (const day of allDays) {
          const period = day.slice(0, 7);
          counts.set(period, (counts.get(period) ?? 0) + 1);
        }
        const history = makeHistory(counts, "Historial privado + Hábitos → Intimidad", true);
        result.set(String(goal.id), {
          meta: { ...base, target: 10, unit: "días", period: "monthly", category: "Relaciones", startValue: 0, history },
          source: "Hábitos → Intimidad + historial privado",
          note: habit
            ? "Se concilian " + historicalDays.size + " fechas históricas privadas con " + days.size + " fechas del hábito actual, sin duplicar días."
            : "Se encontraron " + historicalDays.size + " fechas históricas privadas, pero no se encontró el hábito Intimidad para incorporar registros nuevos.",
        });
        continue;
      }
      if (key === "cita tiempo de calidad con angie") {
        const angie = relationships.find((relation: any) => normalizeGoalText(relation.name).includes("angie") || normalizeGoalText(relation.name).includes("angela"));
        const qualityHabit = habits.find((entry: any) => ["cita tiempo de calidad", "tiempo de calidad con angie"].includes(normalizeGoalText(entry.name)));
        const habitDays = new Set(habitLogs.filter((log: any) => log.habit_id === qualityHabit?.id && (log.completed === true || Number(log.value) > 0))
          .map((log: any) => String(log.date || "")).filter((logDate: string) => logDate.startsWith(year) && logDate <= date));
        const interactionDays = new Set(interactions.filter((entry: any) => entry.relationship_id === angie?.id)
          .map((entry: any) => String(entry.interaction_on || "")).filter((interactionDate: string) => interactionDate.startsWith(year) && interactionDate <= date));
        const historicalDays = new Set(privateGoalHistory.filter((entry: any) => entry.goal_key === "quality_time_angie")
          .map((entry: any) => String(entry.occurred_on || "").slice(0, 10))
          .filter((day: string) => day.startsWith(year) && day <= date));
        const allDays = new Set([...historicalDays, ...habitDays, ...interactionDays]);
        const counts = new Map<string, number>();
        for (const day of allDays) {
          const period = day.slice(0, 7);
          counts.set(period, (counts.get(period) ?? 0) + 1);
        }
        const history = makeHistory(counts, "Historial privado + Hábitos + Relaciones", true);
        result.set(String(goal.id), {
          meta: { ...base, target: null, unit: "días de conexión", period: "annual", category: "Relaciones", startValue: 0, history },
          source: "Hábitos → Tiempo de Calidad + Relaciones → Angie",
          note: "Se concilian " + historicalDays.size + " fechas históricas privadas, " + habitDays.size + " días del hábito y " + interactionDays.size + " días de interacción. El mismo día cuenta una sola vez.",
        });
        continue;
      }
      if (key === "caminar 250 minutos" || key === "recorrer 1 500 km en bicicleta") {
        const isBike = key.startsWith("recorrer");
        const activityType = isBike ? "cycling" : "walking";
        const relevant = sportActivities.filter((activity: any) => activity.sport_type === activityType);
        const totals = new Map<string, number>();
        for (const activity of relevant) {
          const period = String(activity.activity_date).slice(0, 7);
          const raw = isBike ? activity.distance_km : activity.duration_minutes;
          // Unknown historical values remain unknown; only measured distances/minutes count.
          if (raw == null || !Number.isFinite(Number(raw))) continue;
          totals.set(period, (totals.get(period) ?? 0) + Number(raw));
        }
        const knownTotal = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
        const unknown = relevant.filter((activity: any) => (isBike ? activity.distance_km : activity.duration_minutes) == null).length;
        result.set(String(goal.id), {
          meta: { ...base, target: isBike ? 1500 : 250, unit: isBike ? "km" : "minutos", period: "annual", category: "Salud", startValue: 0, history: makeHistory(totals, "Deportes → Registro manual / Strava") },
          source: "Deportes → Registro manual / Strava",
          note: isBike
            ? relevant.length + " actividades de bicicleta; " + knownTotal.toLocaleString("es-CO", { maximumFractionDigits: 2 }) + " km medidos. No se estiman distancias que no fueron registradas." + (unknown ? " " + unknown + " sesiones no tenían distancia." : "")
            : relevant.length + " caminatas; " + knownTotal.toLocaleString("es-CO", { maximumFractionDigits: 0 }) + " minutos con duración conocida. No se estiman minutos que no fueron registrados." + (unknown ? " " + unknown + " caminatas no tenían duración." : ""),
        });
        continue;
      }
    }
    return result;
  }, [goals, learningItemsQuery.data, learningSessionsQuery.data, languageProfilesQuery.data, relationshipsQuery.data, relationshipInteractionsQuery.data, privateGoalHistoryQuery.data, habitsQuery.data, habitLogsQuery.data, sportActivitiesQuery.data, year, date, monthKey]);
  const goalMeta = (goal: any) => derivedByGoal.get(String(goal.id))?.meta ?? readGoalMeta(goal);
  const sourceManagedGoal = (goal: any) => {
    const key = normalizeGoalText(goal.title);
    return key.startsWith("estudiar ") || key.startsWith("leer 12 libros ") || key === "intimidad minimo 10 dias al mes" || key === "cita tiempo de calidad con angie" || key === "caminar 250 minutos" || key === "recorrer 1 500 km en bicicleta";
  };
  const activeGoals = goals.filter((goal: any) => goal.status === "active");
  const pausedGoals = goals.filter((goal: any) => goal.status === "paused");
  const closedGoals = goals.filter((goal: any) => goal.status === "completed" || goal.status === "archived");
  const achievedActiveGoals = activeGoals.filter((goal: any) => {
    const meta = goalMeta(goal);
    const measured = meta.period === "monthly" ? sumHistory(meta, monthKey) : sumHistory(meta);
    return meta.target != null && measured >= meta.target;
  }).length;
  const overallGoalCompletion = activeGoals.length ? Math.round(achievedActiveGoals / activeGoals.length * 100) : 0;
  const totalReading = goals.filter((goal: any) => /Leer 12 libros/.test(goal.title)).reduce((sum: number, goal: any) => sum + sumHistory(goalMeta(goal)), 0);
  const goalGroups = [
    { key: "Relaciones", label: "Relaciones", goals: activeGoals.filter((goal: any) => goal.area === "Relaciones") },
    { key: "Lectura", label: "Lectura", goals: activeGoals.filter((goal: any) => /Leer 12 libros/.test(goal.title)) },
    { key: "Idiomas", label: "Idiomas", goals: activeGoals.filter((goal: any) => goal.area === "Aprendizaje" && /Estudiar /.test(goal.title)) },
    { key: "Espiritualidad", label: "Espiritualidad", goals: activeGoals.filter((goal: any) => goal.area === "Espiritualidad") },
    { key: "Salud", label: "Salud", goals: activeGoals.filter((goal: any) => goal.area === "Salud") },
  ].filter((group) => group.goals.length > 0);
  const groupedIds = new Set(goalGroups.flatMap((group) => group.goals.map((goal: any) => goal.id)));
  const otherGoals = activeGoals.filter((goal: any) => !groupedIds.has(goal.id));
  if (otherGoals.length) goalGroups.push({ key: "Otros", label: "Otros objetivos", goals: otherGoals });

  return (
    <div className="space-y-4">
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Objetivos y metas</h2>
            <p className="mt-1 text-xs text-muted-foreground">Tu progreso, agrupado por área.</p>
          </div>
          <Button size="sm" onClick={() => { if (showCreateForm) resetForm(); else setShowCreateForm(true); }}>
            <Plus className="mr-1 h-4 w-4" />{showCreateForm ? "Cerrar formulario" : "Nueva meta"}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Metas activas</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{activeGoals.length}</p>
          </div>
          <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Cumplimiento</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{overallGoalCompletion}%</p>
            <p className="text-[11px] text-muted-foreground">{achievedActiveGoals} de {activeGoals.length} metas activas alcanzadas</p>
          </div>
          <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Libros leídos</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{totalReading}<span className="text-sm font-normal text-muted-foreground"> / 24</span></p>
          </div>
          <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
            <p className="text-xs text-muted-foreground">Período</p>
            <p className="mt-1 text-lg font-semibold capitalize">{formatGoalPeriod(monthKey)}</p>
          </div>
        </div>
      </section>

      {(showCreateForm || editing) && (
        <section className="glass space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{editing ? "Editar meta" : "Crear una meta"}</h3>
            <Button size="sm" variant="ghost" onClick={resetForm}><X className="mr-1 h-4 w-4" />Cerrar</Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">
              Nombre
              <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ej. Leer 12 libros" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Área
              <select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={area} onChange={(event) => setArea(event.target.value)}>
                {["Personal", "Salud", "Aprendizaje", "Idiomas", "Lectura personal", "Estudio de arte", "Relaciones", "Espiritualidad", "Trabajo", "Finanzas"].map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Período
              <select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={period} onChange={(event) => setPeriod(event.target.value as "annual" | "monthly")}>
                <option value="annual">Anual</option><option value="monthly">Mensual</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Cantidad objetivo
              <Input type="number" min="0.01" step="any" value={target} onChange={(event) => setTarget(event.target.value)} placeholder="Ej. 1000" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Unidad
              <Input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="km, minutos, libros…" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Estado
              <select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="active">Activa</option><option value="paused">Pausada</option><option value="completed">Completada</option><option value="archived">Archivada</option>
              </select>
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Fecha objetivo
              <Input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
            </label>
          </div>
          <RichTextEditor value={notes} onChange={setNotes} placeholder="Notas o criterios de éxito (opcional)..." />
          <div className="flex justify-end">
            <Button disabled={saving || !title.trim()} onClick={() => void saveGoal()}><Save className="mr-1 h-4 w-4" /> {saving ? "Guardando…" : editing ? "Guardar cambios" : "Crear meta"}</Button>
          </div>
        </section>
      )}

      {q.isLoading && <div className="glass rounded-2xl p-4 text-sm text-muted-foreground">Cargando tus objetivos…</div>}
      {q.isError && <ErrorState message={q.error instanceof Error ? q.error.message : "No se pudieron cargar las metas."} />}

      {goalGroups.map((group) => (
        <section key={group.key} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{group.label}</h3>
            <span className="text-xs text-muted-foreground">{group.goals.length} {group.goals.length === 1 ? "meta" : "metas"}</span>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {group.goals.map((goal: any) => {
              const view = derivedByGoal.get(String(goal.id));
              const meta = goalMeta(goal);
              const annual = sumHistory(meta);
              const monthly = sumHistory(meta, monthKey);
              const measured = meta.period === "monthly" ? monthly : annual;
              const hasTarget = meta.target != null;
              const percentage = hasTarget ? progressPercent(measured, meta.target) : null;
              const history = [...meta.history].sort((a, b) => a.period.localeCompare(b.period));
              const monthCount = new Set(history.filter((entry) => entry.amount > 0).map((entry) => entry.period)).size;
              const remaining = hasTarget ? Math.max(0, Number(meta.target) - measured) : null;
              const readingPlan = goal.title === "Leer 12 libros personales"
                ? PERSONAL_BOOKS
                : goal.title === "Leer 12 libros de estudio de arte"
                  ? ART_BOOKS
                  : [];
              const isMonthly = meta.period === "monthly";
              const hasGoalNotes = Boolean(goal.notes?.trim()) && !isImportedGoal(goal);
              const sourceManaged = sourceManagedGoal(goal);
              const metricTitle = isMonthly ? `Este mes · ${formatGoalPeriod(monthKey)}` : "Avance anual";
              return (
                <article key={goal.id} className="glass space-y-3 rounded-2xl p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold">{goal.title}</h4>
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] text-primary">{meta.category || goal.area}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Objetivo {isMonthly ? "mensual" : "anual"}
                        {meta.target != null ? ` · ${meta.target.toLocaleString("es-CO")} ${meta.unit}` : ""}
                        {goal.target_date ? ` · hasta ${formatGoalDate(goal.target_date)}` : ""}
                      </p>
                    </div>
                    <Button size="icon" variant="ghost" title="Editar meta" aria-label={"Editar " + goal.title} onClick={() => beginEdit(goal)}><Pencil className="h-4 w-4" /></Button>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <p className="text-[11px] text-muted-foreground">{metricTitle}</p>
                        <p className="mt-1 text-xl font-semibold tabular-nums">
                          {measured.toLocaleString("es-CO")}{hasTarget && <span className="text-sm font-normal text-muted-foreground"> / {meta.target!.toLocaleString("es-CO")} {meta.unit}</span>}{!hasTarget && <span className="text-sm font-normal text-muted-foreground"> {meta.unit}</span>}
                        </p>
                      </div>
                      {percentage !== null && <p className="text-sm font-semibold tabular-nums">{percentage.toFixed(1)}%</p>}
                    </div>
                    {percentage !== null && <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: Math.min(100, percentage) + "%" }} />
                    </div>}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      {hasTarget && (measured >= Number(meta.target)
                        ? <span className="font-medium text-primary">Meta alcanzada</span>
                        : <span>{isMonthly ? `${remaining!.toLocaleString("es-CO")} ${meta.unit} para la meta de este mes` : `${remaining!.toLocaleString("es-CO")} ${meta.unit} restantes`}</span>)}
                      {(isMonthly || !hasTarget) && <span>{isMonthly ? `Acumulado ${year}: ${annual.toLocaleString("es-CO")} ${meta.unit}` : `${monthCount} ${monthCount === 1 ? "mes con actividad" : "meses con actividad"}`}</span>}
                    </div>
                    {view?.source && <p className="mt-2 text-[11px] text-muted-foreground">Fuente: {view.source}. {view.note}</p>}
                  </div>

                  {readingPlan.length > 0 && (
                    <details className="rounded-xl border p-3">
                      <summary className="cursor-pointer text-xs font-semibold">Plan de lectura · {readingPlan.length} libros</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                        {readingPlan.map((book) => <li key={book}>{book.replace(/^[^:]+:\s*/, "")}</li>)}
                      </ol>
                    </details>
                  )}

                  {history.length > 0 && (
                    <details className="rounded-xl border p-3">
                      <summary className="cursor-pointer text-xs font-semibold">Historial completo · {history.length} registros</summary>
                      <div className="mt-2 divide-y">
                        {history.map((entry, index) => (
                          <div key={`${entry.period}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                            <span className="capitalize text-muted-foreground">{formatGoalPeriod(entry.period)}</span>
                            <span className="font-semibold tabular-nums">+{entry.amount.toLocaleString("es-CO")} {meta.unit}</span>
                            {entry.note && <p className="w-full text-muted-foreground">{entry.note}</p>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {hasGoalNotes && <SafeRichText html={goal.notes} className="prose prose-sm max-w-none dark:prose-invert" />}

                  {!sourceManaged && contributionFor === goal.id ? (
                    <div className="space-y-2 rounded-xl border p-3">
                      <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
                        <label className="space-y-1 text-xs text-muted-foreground">Cantidad<Input type="number" min="0.01" step="any" value={contributionAmount} onChange={(event) => setContributionAmount(event.target.value)} /></label>
                        <label className="space-y-1 text-xs text-muted-foreground">Detalle (opcional)<Input value={contributionNote} onChange={(event) => setContributionNote(event.target.value)} placeholder="Ej. Terminé El arte de la guerra" /></label>
                      </div>
                      <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setContributionFor(null)}>Cancelar</Button><Button size="sm" onClick={() => void addContribution(goal)}>Guardar avance</Button></div>
                    </div>
                  ) : !sourceManaged ? (
                    <Button size="sm" variant="outline" onClick={() => { setContributionFor(goal.id); setContributionAmount("1"); setContributionNote(""); }}>
                      <Plus className="mr-1 h-3.5 w-3.5" />Registrar avance
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">El avance se verifica automáticamente en su módulo de origen. No tienes que registrarlo aquí.</p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {pausedGoals.length > 0 && (
        <details className="glass rounded-2xl p-4">
          <summary className="cursor-pointer font-semibold">Metas pausadas · {pausedGoals.length}</summary>
          <div className="mt-3 space-y-2">
            {pausedGoals.map((goal: any) => <div key={goal.id} className="flex items-center gap-2 rounded-xl border p-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{goal.title}</p>
                <p className="text-xs text-muted-foreground">Pausada</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => beginEdit(goal)}>Editar / reactivar</Button>
            </div>)}
          </div>
        </details>
      )}

      {closedGoals.length > 0 && (
        <details className="glass rounded-2xl p-4">
          <summary className="cursor-pointer font-semibold">Completadas o archivadas · {closedGoals.length}</summary>
          <div className="mt-3 space-y-2">
            {closedGoals.map((goal: any) => <div key={goal.id} className="flex items-center gap-2 rounded-xl border p-3">
              <p className="min-w-0 flex-1 font-medium">{goal.title}</p>
              <span className="text-xs text-muted-foreground">{goal.status === "completed" ? "Completada" : "Archivada"}</span>
              <Button size="sm" variant="outline" onClick={() => beginEdit(goal)}>Editar</Button>
            </div>)}
          </div>
        </details>
      )}
    </div>
  );
}

export function DreamMapPage() {
  const q = useLGList("journal_entries", "entry_date");
  const m = useLGMutations("journal_entries");
  const { date } = useGlobalDate();
  const { user } = useAuth();
  const [editing, setEditing] = useState<any>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [targetDate, setTargetDate] = useState(`${date.slice(0,4)}-12-31`);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadedDuringEdit, setUploadedDuringEdit] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dreams = (q.data || []).filter((entry: any) => entry.type === "dream");
  const paths = useMemo(() => [...dreams.flatMap((dream: any) => Array.isArray(dream.photos) ? dream.photos : []), ...photos].filter((path: string) => typeof path === "string" && path), [dreams, photos]);
  const photoQuery = usePrivatePhotos(paths, paths.length > 0);
  const photoByPath = useMemo(() => new Map((photoQuery.data || []).map((photo: any) => [photo.path, photo.url])), [photoQuery.data]);

  const reset = async (removeNew = true) => {
    if (removeNew && uploadedDuringEdit.length) {
      await Promise.all(uploadedDuringEdit.map((path) => privateMediaService.removePhoto(path).catch(() => undefined)));
    }
    setEditing(null); setTitle(""); setContent(""); setTargetDate(`${date.slice(0,4)}-12-31`); setPhotos([]); setUploadedDuringEdit([]);
    if (inputRef.current) inputRef.current.value = "";
  };
  const beginEdit = (dream: any) => {
    setEditing(dream); setTitle(dream.title || ""); setContent(dream.content || "");
    setTargetDate(dream.target_date || `${dream.dream_year ?? String(dream.entry_date).slice(0,4)}-12-31`);
    setPhotos(Array.isArray(dream.photos) ? [...dream.photos] : []); setUploadedDuringEdit([]);
  };
  const uploadImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    const added: string[] = [];
    try {
      for (const file of Array.from(files)) added.push(await privateMediaService.uploadPhoto(file));
      setPhotos((current) => [...current, ...added]);
      setUploadedDuringEdit((current) => [...current, ...added]);
      toast.success(added.length === 1 ? "Imagen añadida al Mapa de Sueños." : added.length + " imágenes añadidas al Mapa de Sueños.");
    } catch (error) {
      await Promise.all(added.map((path) => privateMediaService.removePhoto(path).catch(() => undefined)));
      toast.error(error instanceof Error ? error.message : "No se pudieron subir las imágenes.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };
  const saveDream = async () => {
    if (!title.trim() && !content.trim() && photos.length === 0) {
      toast.error("Añade una frase, una descripción o una imagen.");
      return;
    }
    const patch = { type: "dream", title: title.trim() || null, content: content || "", entry_date: editing?.entry_date || date, target_date: targetDate || null, dream_status: editing?.dream_status ?? "active", completed_at: editing?.completed_at ?? null, dream_year: Number((targetDate || date).slice(0,4)), photos, items: [] };
    try {
      if (editing) {
        await m.update.mutateAsync({ id: editing.id, patch });
        const removed = (Array.isArray(editing.photos) ? editing.photos : []).filter((path: string) => !photos.includes(path));
        await Promise.all(removed.map((path: string) => privateMediaService.removePhoto(path).catch(() => undefined)));
      } else {
        await m.create.mutateAsync({ user_id: user?.id, ...patch });
      }
      await reset(false);
      toast.success(editing ? "Sueño actualizado." : "Sueño guardado en tu mapa.");
    } catch {
      // Keep the text and image references in place so the user can retry.
    }
  };
  const toggleDreamStatus = async (dream: any) => {
    const completed = dream.dream_status !== "completed";
    try {
      await m.update.mutateAsync({ id: dream.id, patch: { dream_status: completed ? "completed" : "active", completed_at: completed ? new Date().toISOString() : null } });
      toast.success(completed ? "Meta marcada como cumplida. Queda en tu historial." : "Meta reabierta y conservada en el mapa.");
    } catch {
      // The dream remains visible if the update fails.
    }
  };

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl border border-fuchsia-300/30 bg-gradient-to-br from-fuchsia-950 via-violet-950 to-slate-950 p-5 text-white shadow-sm">
        <div className="absolute -right-8 -top-8 text-8xl opacity-15">✦</div>
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[.22em] text-pink-200">Tu visión para el año</p>
          <h2 className="mt-1 text-2xl font-semibold">Mapa de Sueños</h2>
          <p className="mt-2 max-w-2xl text-sm text-white/85">Guarda objetivos, fotografías, lugares e ideas con una fecha objetivo. Al pasar la fecha, una meta no cumplida pasa a “En deuda”, como el diezmo: sigue visible hasta que la completes. Los ciclos anuales se separan, pero nunca se borran los sueños anteriores.</p>
        </div>
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div><h3 className="font-semibold">{editing ? "Editar sueño" : "Añadir al mapa"}</h3><p className="text-xs text-muted-foreground">Una foto, una frase o una idea pueden convertirse en una meta.</p></div>
          {editing && <Button size="sm" variant="ghost" onClick={() => void reset()}><X className="mr-1 h-4 w-4" /> Cancelar</Button>}
        </div>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Objetivo o sueño que quieres alcanzar…" />
        <label className="block text-xs text-muted-foreground">Fecha objetivo<Input className="mt-1" type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></label>
        <RichTextEditor value={content} onChange={setContent} placeholder="¿Qué sueñas? ¿Por qué lo quieres? ¿Cómo te gustaría sentirte al lograrlo?" />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => inputRef.current?.click()}><ImagePlus className="mr-1 h-4 w-4" /> {uploading ? "Subiendo…" : "Añadir fotos"}</Button>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif" multiple hidden onChange={(event) => void uploadImages(event.target.files)} />
          <span className="text-xs text-muted-foreground">{photos.length} {photos.length === 1 ? "imagen" : "imágenes"} seleccionadas</span>
        </div>
        {photos.length > 0 && <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{photos.map((path, index) => {
          const src = photoByPath.get(path);
          return <div key={path} className="relative overflow-hidden rounded-xl border bg-muted">
            {src ? <CoverLightbox src={src} alt="Imagen del Mapa de Sueños" title={title || "Mi sueño"} triggerClassName="aspect-square w-full cursor-zoom-in" imageClassName="h-full w-full object-cover" /> : <div className="aspect-square animate-pulse bg-muted" />}
            <button type="button" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/75 text-white" aria-label="Quitar imagen" onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))}><X className="h-3.5 w-3.5" /></button>
          </div>;
        })}</div>}
        <div className="flex justify-end"><Button disabled={uploading || m.create.isPending || m.update.isPending} onClick={() => void saveDream()}><Save className="mr-1 h-4 w-4" /> {editing ? "Guardar cambios" : "Guardar en mi mapa"}</Button></div>
      </section>

      {q.isError && <ErrorState message={q.error instanceof Error ? q.error.message : "No se pudo cargar el Mapa de Sueños."} />}
      {dreams.length === 0 && !q.isError && <div className="glass rounded-2xl p-5 text-sm text-muted-foreground">Tu mapa está esperando la primera imagen, frase o sueño que quieras conservar.</div>}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {dreams.map((dream: any) => <article key={dream.id} className="glass min-w-0 overflow-hidden rounded-2xl">
          {Array.isArray(dream.photos) && dream.photos.length > 0 && <div className="grid grid-cols-2 gap-1 bg-muted p-1">
            {dream.photos.slice(0, 4).map((path: string) => {
              const src = photoByPath.get(path);
              return src ? <CoverLightbox key={path} src={src} alt={dream.title || "Imagen de un sueño"} title={dream.title || "Mi sueño"} triggerClassName="aspect-[4/3] w-full cursor-zoom-in overflow-hidden rounded-lg" imageClassName="h-full w-full object-cover" /> : <div key={path} className="aspect-[4/3] animate-pulse rounded-lg bg-muted" />;
            })}
          </div>}
          <div className="space-y-2 p-4">
            <div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 font-semibold">{dream.title || "Sueño sin título"}</h3><Button size="icon" variant="ghost" aria-label="Editar meta" onClick={() => beginEdit(dream)}><Pencil className="h-4 w-4" /></Button></div>
            <div className="flex flex-wrap items-center gap-2 text-[10px]"><span className={"rounded-full px-2 py-1 " + (dream.dream_status === "completed" ? "bg-emerald-500/10 text-emerald-600" : dream.target_date && dream.target_date < date ? "bg-amber-500/10 text-amber-600" : "bg-primary/10 text-primary")}>{dream.dream_status === "completed" ? "Cumplido" : dream.target_date && dream.target_date < date ? "En deuda" : "En curso"}</span><span className="text-muted-foreground">Año: {dream.dream_year ?? String(dream.entry_date).slice(0,4)}</span><span className="text-muted-foreground">Objetivo: {dream.target_date || "Sin fecha"}</span></div>
            <SafeRichText html={dream.content} className="prose prose-sm max-w-none dark:prose-invert" />
            <p className="text-[10px] text-muted-foreground">Añadido: {dream.entry_date}</p>
            <Button size="sm" variant="outline" className="w-full" onClick={() => void toggleDreamStatus(dream)}>{dream.dream_status === "completed" ? "Reabrir meta" : "Marcar como cumplido"}</Button>
          </div>
        </article>)}
      </div>
    </div>
  );
}
