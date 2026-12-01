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
  return target && target > 0 ? Math.min(100, Math.max(0, value / target * 100)) : 0;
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
function confirmedBookHistory(plan: string[]): GoalHistory[] {
  return plan.slice(0, 3).map((book, index) => ({
    period: `2026-${String(index + 1).padStart(2, "0")}`,
    amount: 1,
    note: book.replace(/^[^:]+:\s*/, ""),
    source: "Lectura confirmada por Ricardo",
  }));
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
    notes: "Meta anual: recorrer 1.500 km en bicicleta.",
    meta: { target: 1500, unit: "km", period: "annual", category: "Salud", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Caminar 250 minutos",
    area: "Salud",
    status: "active",
    target_date: "2026-12-31",
    notes: "El Excel plantea 250 minutos para el año. La columna de avance está rotulada de forma inconsistente como kilómetros y contiene 44 registros; no los convertimos a minutos porque la unidad no es verificable.",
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
    notes: "Objetivo del Excel: estudiar 6 días al mes. Registros mensuales importados: enero 6, febrero 6, marzo 8, abril 6 y mayo 7 (33 días).",
    meta: { target: 6, unit: "días de estudio", period: "monthly", category: "Idiomas", startValue: 0, history: seededHistory([6, 6, 8, 6, 7]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Francés",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo del Excel: estudiar 15 días al mes. Registros mensuales importados: enero 9, febrero 10, marzo 0, abril 0, mayo 0, junio 14 y julio 6 (39 días).",
    meta: { target: 15, unit: "días de estudio", period: "monthly", category: "Idiomas", startValue: 0, history: seededHistory([9, 10, 0, 0, 0, 14, 6]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Italiano",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo del Excel: estudiar 8 días al mes. Registros mensuales importados: enero 8 y febrero 6 (14 días).",
    meta: { target: 8, unit: "días de estudio", period: "monthly", category: "Idiomas", startValue: 0, history: seededHistory([8, 6]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Estudiar Portugués",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Objetivo del Excel: estudiar 5 días al mes. Registros mensuales importados: enero 6, febrero 5, marzo 23, abril 20, mayo 13 y junio 2 (69 días).",
    meta: { target: 5, unit: "días de estudio", period: "monthly", category: "Idiomas", startValue: 0, history: seededHistory([6, 5, 23, 20, 13, 2]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Leer 12 libros personales",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Uno por mes. Lista del Planificador 2026:\n" + PERSONAL_BOOKS.join("\n"),
    meta: { target: 12, unit: "libros", period: "annual", category: "Lectura personal", startValue: 0, history: confirmedBookHistory(PERSONAL_BOOKS), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Leer 12 libros de estudio de arte",
    area: "Aprendizaje",
    status: "active",
    target_date: "2026-12-31",
    notes: "Uno por mes para estudiar arte. Lista del Planificador 2026:\n" + ART_BOOKS.join("\n"),
    meta: { target: 12, unit: "libros", period: "annual", category: "Estudio de arte", startValue: 0, history: confirmedBookHistory(ART_BOOKS), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Intimidad: mínimo 10 días al mes",
    area: "Relaciones",
    status: "active",
    target_date: "2026-12-31",
    notes: "Meta privada del Excel: al menos 10 días al mes. Se importan 8 registros de enero a mayo (3, 1, 0, 2 y 2).",
    meta: { target: 10, unit: "días", period: "monthly", category: "Relaciones", startValue: 0, history: seededHistory([3, 1, 0, 2, 2]), importedFrom: "Planificador 2026.xlsx" },
  },
  {
    title: "Cita / Tiempo de Calidad con Angie",
    area: "Relaciones",
    status: "active",
    target_date: "2026-12-31",
    notes: "Registra aquí las citas que sí se realizaron. Los eventos programados no cuentan como citas completadas.",
    meta: { target: 52, unit: "citas", period: "annual", category: "Relaciones", startValue: 0, history: [], importedFrom: "Planificador 2026.xlsx" },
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
  const { date } = useGlobalDate();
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

            if (seed.title === "Leer 12 libros personales" || seed.title === "Leer 12 libros de estudio de arte") {
              const plan = seed.title === "Leer 12 libros personales" ? PERSONAL_BOOKS : ART_BOOKS;
              for (let index = 0; index < 3; index += 1) {
                const period = `2026-${String(index + 1).padStart(2, "0")}`;
                const recorded = nextMeta.history
                  .filter((entry) => entry.period === period)
                  .reduce((sum, entry) => sum + entry.amount, 0);
                if (recorded < 1) {
                  nextMeta.history = nextMeta.history.filter((entry) => entry.period !== period);
                  nextMeta.history.push({
                    period,
                    amount: 1,
                    note: plan[index].replace(/^[^:]+:\s*/, ""),
                    source: "Lectura confirmada por Ricardo",
                  });
                  historyChanged = true;
                }
              }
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
        else if (repaired) toast.success("Se actualizaron los avances confirmados y la meta de bicicleta.");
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
  const activeGoals = goals.filter((goal: any) => goal.status === "active");
  const pausedGoals = goals.filter((goal: any) => goal.status === "paused");
  const closedGoals = goals.filter((goal: any) => goal.status === "completed" || goal.status === "archived");
  const achievedActiveGoals = activeGoals.filter((goal: any) => {
    const meta = readGoalMeta(goal);
    const measured = meta.period === "monthly" ? sumHistory(meta, monthKey) : sumHistory(meta);
    return meta.target != null && measured >= meta.target;
  }).length;
  const overallGoalCompletion = activeGoals.length ? Math.round(achievedActiveGoals / activeGoals.length * 100) : 0;
  const totalReading = goals.filter((goal: any) => /Leer 12 libros/.test(goal.title)).reduce((sum: number, goal: any) => sum + sumHistory(readGoalMeta(goal)), 0);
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
              const meta = readGoalMeta(goal);
              const annual = sumHistory(meta);
              const monthly = sumHistory(meta, monthKey);
              const measured = meta.period === "monthly" ? monthly : annual;
              const percentage = progressPercent(measured, meta.target);
              const history = [...meta.history].sort((a, b) => a.period.localeCompare(b.period));
              const monthCount = new Set(history.map((entry) => entry.period)).size;
              const remaining = Math.max(0, Number(meta.target || 0) - measured);
              const readingPlan = goal.title === "Leer 12 libros personales"
                ? PERSONAL_BOOKS
                : goal.title === "Leer 12 libros de estudio de arte"
                  ? ART_BOOKS
                  : [];
              const isMonthly = meta.period === "monthly";
              const hasGoalNotes = Boolean(goal.notes?.trim()) && !isImportedGoal(goal);
              const isUnverifiedWalk = goal.title === "Caminar 250 minutos" && history.length === 0;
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
                          {measured.toLocaleString("es-CO")} <span className="text-sm font-normal text-muted-foreground">/ {meta.target == null ? "—" : meta.target.toLocaleString("es-CO")} {meta.unit}</span>
                        </p>
                      </div>
                      <p className="text-sm font-semibold tabular-nums">{percentage.toFixed(1)}%</p>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary transition-all" style={{ width: percentage + "%" }} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{isMonthly ? `${remaining.toLocaleString("es-CO")} ${meta.unit} para la meta de este mes` : `${remaining.toLocaleString("es-CO")} ${meta.unit} restantes`}</span>
                      {isMonthly && <span>Acumulado 2026: {annual.toLocaleString("es-CO")} {meta.unit} · {monthCount} {monthCount === 1 ? "mes con datos" : "meses con datos"}</span>}
                    </div>
                    {isUnverifiedWalk && <p className="mt-2 text-[11px] text-muted-foreground">Sin avance verificable importado.</p>}
                    {goal.title === "Cita / Tiempo de Calidad con Angie" && history.length === 0 && <p className="mt-2 text-[11px] text-muted-foreground">Aún no hay citas realizadas registradas.</p>}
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

                  {contributionFor === goal.id ? (
                    <div className="space-y-2 rounded-xl border p-3">
                      <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
                        <label className="space-y-1 text-xs text-muted-foreground">Cantidad<Input type="number" min="0.01" step="any" value={contributionAmount} onChange={(event) => setContributionAmount(event.target.value)} /></label>
                        <label className="space-y-1 text-xs text-muted-foreground">Detalle (opcional)<Input value={contributionNote} onChange={(event) => setContributionNote(event.target.value)} placeholder="Ej. Terminé El arte de la guerra" /></label>
                      </div>
                      <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setContributionFor(null)}>Cancelar</Button><Button size="sm" onClick={() => void addContribution(goal)}>Guardar avance</Button></div>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => { setContributionFor(goal.id); setContributionAmount("1"); setContributionNote(""); }}>
                      <Plus className="mr-1 h-3.5 w-3.5" />Registrar avance
                    </Button>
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
    setEditing(null); setTitle(""); setContent(""); setPhotos([]); setUploadedDuringEdit([]);
    if (inputRef.current) inputRef.current.value = "";
  };
  const beginEdit = (dream: any) => {
    setEditing(dream); setTitle(dream.title || ""); setContent(dream.content || "");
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
    const patch = { type: "dream", title: title.trim() || null, content: content || "", entry_date: editing?.entry_date || date, photos, items: [] };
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
  const removeDream = async (dream: any) => {
    if (!window.confirm("¿Eliminar este sueño y sus imágenes?")) return;
    try {
      await m.remove.mutateAsync(dream.id);
      await Promise.all((Array.isArray(dream.photos) ? dream.photos : []).map((path: string) => privateMediaService.removePhoto(path).catch(() => undefined)));
      toast.success("Sueño eliminado.");
    } catch {
      // Keep the entry if the delete failed.
    }
  };

  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-2xl border border-fuchsia-300/30 bg-gradient-to-br from-fuchsia-950 via-violet-950 to-slate-950 p-5 text-white shadow-sm">
        <div className="absolute -right-8 -top-8 text-8xl opacity-15">✦</div>
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[.22em] text-pink-200">Tu visión para el año</p>
          <h2 className="mt-1 text-2xl font-semibold">Mapa de Sueños</h2>
          <p className="mt-2 max-w-2xl text-sm text-white/85">Guarda fotografías, lugares, objetos, frases e ideas que te recuerden por qué quieres avanzar. Este espacio es tuyo: puedes editarlo, completarlo y cambiarlo con el tiempo.</p>
        </div>
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div><h3 className="font-semibold">{editing ? "Editar sueño" : "Añadir al mapa"}</h3><p className="text-xs text-muted-foreground">Una foto, una frase o una idea pueden convertirse en una meta.</p></div>
          {editing && <Button size="sm" variant="ghost" onClick={() => void reset()}><X className="mr-1 h-4 w-4" /> Cancelar</Button>}
        </div>
        <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Título o frase que te inspire…" />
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
            <div className="flex items-start gap-2"><h3 className="min-w-0 flex-1 font-semibold">{dream.title || "Sueño sin título"}</h3><Button size="icon" variant="ghost" aria-label="Editar sueño" onClick={() => beginEdit(dream)}><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" aria-label="Eliminar sueño" onClick={() => void removeDream(dream)}><Trash2 className="h-4 w-4 text-destructive" /></Button></div>
            <SafeRichText html={dream.content} className="prose prose-sm max-w-none dark:prose-invert" />
            <p className="text-[10px] text-muted-foreground">{dream.entry_date}</p>
          </div>
        </article>)}
      </div>
    </div>
  );
}
