import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, Clock3, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { usePrivatePhotos } from "@/hooks/use-private-photos";
import { addDaysISO, todayISO } from "@/lib/date";
import { BIBLE_READING_PLAN, bibleChapterProgress, biblePlanProgress } from "@/domain/bible-reading-plan";

const db = supabase as any;
type Cycle = {
  id: string;
  user_id: string;
  learning_item_id: string;
  mode: "annual_plan" | "free";
  start_date: string;
  status: "active" | "completed" | "paused";
  completed_at: string | null;
};
type DayProgress = {
  id: string;
  cycle_id: string;
  day_number: number;
  first_done: boolean;
  second_done: boolean;
  third_done: boolean;
  completed_at: string | null;
};
type FreeReading = { id: string; reading_date: string; passage: string; note: string | null };

function dayNumberForDate(startDate: string, date: string) {
  // Use UTC calendar dates so local timezone/DST cannot shift a reading by one day.
  const start = Date.parse(startDate + "T00:00:00.000Z");
  const target = Date.parse(date + "T00:00:00.000Z");
  return Math.round((target - start) / 86_400_000) + 1;
}

function displayDate(date: string) {
  return new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short" }).format(new Date(date + "T12:00:00")).replace(".", "");
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo guardar tu lectura.";
}


function BibleCover({ learningItemId }: { learningItemId: string }) {
  const itemQuery = useQuery({
    queryKey: ["bible-learning-item", learningItemId],
    queryFn: async () => {
      const { data, error } = await db.from("learning_items").select("id,title,cover_path").eq("id", learningItemId).single();
      if (error) throw error;
      return data as { id: string; title: string; cover_path: string | null };
    },
    enabled: Boolean(learningItemId),
    staleTime: 60 * 60 * 1000,
  });
  const coverPath = itemQuery.data?.cover_path ?? null;
  const photoQuery = usePrivatePhotos(coverPath ? [coverPath] : [], Boolean(coverPath));
  const photoUrl = photoQuery.data?.find((photo) => photo.path === coverPath)?.url;
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-background/70 p-2">
      <div className="h-32 w-24 shrink-0 overflow-hidden rounded-lg border bg-gradient-to-br from-indigo-950 via-blue-900 to-slate-950">
        {photoUrl ? <img src={photoUrl} alt="Portada de la Biblia" className="h-full w-full object-cover"/> : <div className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center text-white"><BookOpen className="h-5 w-5"/><span className="text-[9px] font-semibold">LA BIBLIA</span></div>}
      </div>
      <div className="min-w-0"><p className="text-sm font-semibold">Mi Biblia</p></div>
    </div>
  );
}

function BibleCycleHistory({ cycles, currentCycleId }: { cycles: Cycle[]; currentCycleId?: string }) {
  const previous = cycles.filter((cycle) => cycle.id !== currentCycleId);
  if (!previous.length) return null;
  return <details className="rounded-xl border p-3">
    <summary className="cursor-pointer text-sm font-medium">Historial de ciclos anteriores</summary>
    <div className="mt-2 space-y-2">
      {previous.map((cycle) => <div key={cycle.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs">
        <span>{cycle.mode === "annual_plan" ? "Plan anual" : "Lectura libre"} · {cycle.start_date}</span>
        <span className="text-muted-foreground">{cycle.status === "completed" ? "Completado" : cycle.status === "paused" ? "Conservado" : "Activo"}</span>
      </div>)}
    </div>
  </details>;
}

export function BibleReadingPanel({ learningItemId }: { learningItemId: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [passage, setPassage] = useState("");
  const [readingDate, setReadingDate] = useState(todayISO());
  const [selectedPlanDate, setSelectedPlanDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const todayCardRef = useRef<HTMLElement | null>(null);
  const autoScrolledCycleId = useRef<string | null>(null);

  const cyclesQuery = useQuery({
    queryKey: ["bible-reading-cycles", learningItemId],
    queryFn: async () => {
      const { data, error } = await db.from("bible_reading_cycles").select("*")
        .eq("learning_item_id", learningItemId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Cycle[];
    },
    enabled: Boolean(user?.id),
  });
  const preferenceQuery = useQuery({
    queryKey: ["bible-reading-preference", user?.id],
    queryFn: async () => {
      if (!user?.id) return { mode: "annual_plan" as const };
      const { data, error } = await db.from("bible_reading_preferences")
        .select("mode").eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      return { mode: data?.mode === "free" ? "free" as const : "annual_plan" as const };
    },
    enabled: Boolean(user?.id),
  });
  const preferredMode = preferenceQuery.data?.mode ?? "annual_plan";
  const activeCycle = (cyclesQuery.data ?? []).find((cycle) => cycle.status === "active") ?? null;
  const latestCycle = (cyclesQuery.data ?? [])[0] ?? null;
  // Resolve the cycle that contains the date being inspected, not always the active cycle.
  const annualCycles = (cyclesQuery.data ?? [])
    .filter((cycle) => cycle.mode === "annual_plan")
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  // A historical date must resolve to the cycle that actually covered it.
  // Never fall back to the current cycle: that incorrectly showed Jan 1 for dates in Dec.
  const displayCycle = [...annualCycles].reverse().find((cycle) => cycle.start_date <= selectedPlanDate) ?? null;

  const progressQuery = useQuery({
    queryKey: ["bible-reading-progress", displayCycle?.id],
    queryFn: async () => {
      if (!displayCycle) return [] as DayProgress[];
      const { data, error } = await db.from("bible_reading_day_progress").select("*")
        .eq("cycle_id", displayCycle.id).order("day_number");
      if (error) throw error;
      return (data ?? []) as DayProgress[];
    },
    enabled: Boolean(displayCycle?.mode === "annual_plan"),
  });
  const freeReadingsQuery = useQuery({
    queryKey: ["bible-free-readings", learningItemId],
    queryFn: async () => {
      const { data, error } = await db.from("bible_free_readings").select("*")
        .eq("learning_item_id", learningItemId).order("reading_date", { ascending: false }).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return (data ?? []) as FreeReading[];
    },
    enabled: activeCycle?.mode === "free",
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["bible-reading-cycles", learningItemId] });
    void queryClient.invalidateQueries({ queryKey: ["bible-reading-progress"] });
    void queryClient.invalidateQueries({ queryKey: ["bible-free-readings", learningItemId] });
  };

  const createCycle = useMutation({
    mutationFn: async (input: "annual_plan" | "free" | { mode: "annual_plan" | "free"; startDate?: string }) => {
      if (!user?.id) throw new Error("Inicia sesión para guardar tu plan.");
      const mode = typeof input === "string" ? input : input.mode;
      const startDate = typeof input === "string" ? todayISO() : input.startDate ?? todayISO();
      const { error: pauseError } = await db.from("bible_reading_cycles")
        .update({ status: "paused" }).eq("user_id", user.id).eq("learning_item_id", learningItemId).eq("status", "active");
      if (pauseError) throw pauseError;
      const { data, error } = await db.from("bible_reading_cycles").insert({
        user_id: user.id, learning_item_id: learningItemId, mode, start_date: startDate, status: "active",
      }).select("*").single();
      if (error) throw error;
      const { error: preferenceError } = await db.from("bible_reading_preferences")
        .upsert({ user_id: user.id, mode }, { onConflict: "user_id" });
      if (preferenceError) throw preferenceError;
      return data as Cycle;
    },
    onSuccess: (cycle) => {
      void queryClient.invalidateQueries({ queryKey: ["bible-reading-cycles", learningItemId] });
      toast.success(cycle.mode === "annual_plan" ? "Plan anual activado. ¡Vamos día a día!" : "Lectura libre activada.");
    },
    onError: (error) => toast.error(message(error)),
  });

  const saveDay = useMutation({
    mutationFn: async ({ day, field, checked }: { day: number; field: "first_done" | "second_done" | "third_done"; checked: boolean }) => {
      if (!user?.id || !displayCycle) throw new Error("No hay un ciclo anual para esta fecha.");
      const existing = progressByDay.get(day);
      const values = {
        first_done: Boolean(existing?.first_done),
        second_done: Boolean(existing?.second_done),
        third_done: Boolean(existing?.third_done),
        [field]: checked,
      };
      const completed = values.first_done && values.second_done && values.third_done;
      const wasCompleted = Boolean(existing?.completed_at) || Boolean(existing?.first_done && existing?.second_done && existing?.third_done);
      const { error } = await db.from("bible_reading_day_progress").upsert({
        cycle_id: displayCycle.id, user_id: user.id, day_number: day,
        ...values, completed_at: completed ? existing?.completed_at ?? new Date().toISOString() : null,
      }, { onConflict: "cycle_id,day_number" });
      if (error) throw error;
      return { completed, newlyCompleted: completed && !wasCompleted };
    },
    onSuccess: (result) => {
      // Invalidate the exact cycle currently being viewed, including historical cycles.
      void queryClient.invalidateQueries({ queryKey: ["bible-reading-progress"] });
      if (result.newlyCompleted) toast.success("¡Completaste las tres lecturas del día! +15 XP.");
    },
    onError: (error) => toast.error(message(error)),
  });

  const finishCycle = useMutation({
    mutationFn: async () => {
      if (!activeCycle) return;
      const { error } = await db.from("bible_reading_cycles").update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", activeCycle.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: (error) => toast.error(message(error)),
  });

  // El plan anual pertenece al año calendario: cada 1 de enero comienza un ciclo nuevo.
  // El ciclo anterior se conserva pausado en el historial; sus lecturas nunca se borran.
  // Si POS se abre después del 1 de enero, el nuevo ciclo se ancla igualmente al 1 de enero.
  useEffect(() => {
    if (!user?.id || !cyclesQuery.isSuccess || !preferenceQuery.isSuccess) return;
    if (preferredMode !== "annual_plan" || createCycle.isPending || createCycle.isSuccess) return;
    const calendarYearStart = todayISO().slice(0, 4) + "-01-01";
    if (!activeCycle) {
      if ((cyclesQuery.data ?? []).length === 0) {
        createCycle.mutate({ mode: "annual_plan", startDate: calendarYearStart });
      }
      return;
    }
    if (activeCycle.mode === "annual_plan" && activeCycle.start_date < calendarYearStart) {
      createCycle.mutate({ mode: "annual_plan", startDate: calendarYearStart });
    }
  }, [
    user?.id,
    cyclesQuery.isSuccess,
    cyclesQuery.data?.length,
    activeCycle?.id,
    activeCycle?.mode,
    activeCycle?.start_date,
    preferenceQuery.isSuccess,
    preferredMode,
    createCycle.isPending,
    createCycle.isSuccess,
  ]);

  const addFreeReading = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Inicia sesión para guardar tu lectura.");
      if (!passage.trim()) throw new Error("Escribe el pasaje que leíste.");
      const { error } = await db.from("bible_free_readings").insert({
        user_id: user.id, learning_item_id: learningItemId, reading_date: readingDate,
        passage: passage.trim(), note: note.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setPassage("");
      setNote("");
      refresh();
      toast.success("Lectura guardada en tu historial.");
    },
    onError: (error) => toast.error(message(error)),
  });

  const progressRows = progressQuery.data ?? [];
  const progressByDay = useMemo(() => new Map(progressRows.map((row) => [row.day_number, row])), [progressRows]);
  const completedDays = progressRows.filter((row) => row.first_done && row.second_done && row.third_done).length;
  const partialDays = progressRows.filter((row) => Number(row.first_done) + Number(row.second_done) + Number(row.third_done) > 0 && !(row.first_done && row.second_done && row.third_done)).length;
  const percent = biblePlanProgress(completedDays);
  const currentDayNumber = displayCycle ? dayNumberForDate(displayCycle.start_date, selectedPlanDate) : 0;
  useEffect(() => {
    if (displayCycle?.id === activeCycle?.id && selectedPlanDate === todayISO() && activeCycle?.mode === "annual_plan" && completedDays === 365 && activeCycle.status === "active" && !finishCycle.isPending) {
      finishCycle.mutate();
    }
  }, [activeCycle?.id, activeCycle?.mode, activeCycle?.status, completedDays]);

  useEffect(() => {
    if (displayCycle?.mode !== "annual_plan") return;
    if (currentDayNumber < 1 || currentDayNumber > 365) return;
    if (autoScrolledCycleId.current === displayCycle.id) return;
    const frame = window.requestAnimationFrame(() => {
      const todayCard = todayCardRef.current;
      if (!todayCard) return;
      todayCard.scrollIntoView({ behavior: "smooth", block: "center" });
      autoScrolledCycleId.current = displayCycle.id;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [displayCycle?.id, displayCycle?.mode, currentDayNumber]);

  const todayPlanDay = displayCycle?.mode === "annual_plan" && currentDayNumber >= 1 && currentDayNumber <= 365
    ? BIBLE_READING_PLAN[currentDayNumber - 1]
    : undefined;


  if (cyclesQuery.isLoading || preferenceQuery.isLoading) return <div className="rounded-xl border p-3 text-sm text-muted-foreground">Cargando tu modo de lectura bíblica…</div>;
  if (cyclesQuery.isError || preferenceQuery.isError) return <div className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{message(cyclesQuery.error ?? preferenceQuery.error)}</div>;

  if (!activeCycle && !latestCycle && preferredMode === "annual_plan" && (createCycle.isPending || createCycle.isSuccess)) {
    return <div className="rounded-xl border p-3 text-sm text-muted-foreground">Preparando tu plan anual de lectura…</div>;
  }

  if (!activeCycle && latestCycle?.status === "completed") {
    return (
      <section className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
        <BibleCover learningItemId={learningItemId}/>
        <div className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-primary"/><h3 className="font-semibold">¡Completaste la lectura de la Biblia!</h3></div>
        <p className="mt-1 text-sm text-muted-foreground">Tu ciclo quedó guardado con sus 365 días. Puedes empezar otro año cuando quieras.</p>
        <Button className="mt-3" onClick={() => createCycle.mutate(latestCycle.mode)} disabled={createCycle.isPending}>Iniciar otro año de lectura</Button>
        <BibleCycleHistory cycles={cyclesQuery.data ?? []} currentCycleId={latestCycle.id}/>
      </section>
    );
  }

  if (!activeCycle) {
    return (
      <section className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
        <BibleCover learningItemId={learningItemId}/>
        <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary"/><h3 className="font-semibold">¿Cómo quieres leer la Biblia?</h3></div>
        <p className="mt-1 text-sm text-muted-foreground">Puedes seguir el plan diario de un año, con tres pasajes al día, o llevar una lectura completamente libre.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="button" className="rounded-xl border bg-background p-3 text-left transition hover:border-primary" onClick={() => createCycle.mutate("annual_plan")} disabled={createCycle.isPending}>
            <span className="text-lg">📅</span><p className="mt-1 font-semibold">Plan de un año</p><p className="mt-1 text-xs text-muted-foreground">365 días · tres lecturas diarias · porcentaje anual.</p>
          </button>
          <button type="button" className="rounded-xl border bg-background p-3 text-left transition hover:border-primary" onClick={() => createCycle.mutate("free")} disabled={createCycle.isPending}>
            <span className="text-lg">📖</span><p className="mt-1 font-semibold">Lectura libre</p><p className="mt-1 text-xs text-muted-foreground">Registra el pasaje que leas, en el orden que quieras y sin calendario.</p>
          </button>
        </div>
      </section>
    );
  }

  if (activeCycle.mode === "free") {
    return (
      <section className="space-y-3 rounded-2xl border p-4">
        <BibleCover learningItemId={learningItemId}/>
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Modo libre</p><h3 className="font-semibold">Tu lectura bíblica</h3><p className="text-xs text-muted-foreground">Sin días obligatorios ni porcentaje anual.</p></div><Button size="sm" variant="outline" onClick={() => createCycle.mutate("annual_plan")} disabled={createCycle.isPending}>Cambiar al plan anual</Button></div>
        <div className="grid gap-2 sm:grid-cols-[150px_1fr]"><label className="text-xs text-muted-foreground">Fecha<Input className="mt-1" type="date" value={readingDate} onChange={(event) => setReadingDate(event.target.value)}/></label><label className="text-xs text-muted-foreground">Pasaje leído<Input className="mt-1" value={passage} onChange={(event) => setPassage(event.target.value)} placeholder="Ej. Génesis 1–3"/></label></div>
        <Input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nota o reflexión (opcional)"/>
        <Button size="sm" disabled={!passage.trim() || addFreeReading.isPending} onClick={() => addFreeReading.mutate()}>Guardar lectura</Button>
        <BibleCycleHistory cycles={cyclesQuery.data ?? []} currentCycleId={activeCycle.id}/>
        <div className="space-y-2 border-t pt-3"><h4 className="text-sm font-semibold">Historial libre</h4>{(freeReadingsQuery.data ?? []).map((entry) => <article key={entry.id} className="rounded-xl bg-muted/40 p-3"><p className="text-xs text-muted-foreground">{entry.reading_date}</p><p className="font-medium">{entry.passage}</p>{entry.note && <p className="mt-1 text-sm text-muted-foreground">{entry.note}</p>}</article>)}{(freeReadingsQuery.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Todavía no has guardado pasajes.</p>}</div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 via-card to-cyan-500/5 p-4">
      <BibleCover learningItemId={learningItemId}/>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-semibold uppercase tracking-[.15em] text-primary">Plan anual</p><h3 className="flex items-center gap-2 font-semibold"><BookOpen className="h-4 w-4"/>La Biblia en 365 días</h3><p className="mt-1 text-xs text-muted-foreground">Comenzaste el {activeCycle.start_date}. Cada día tiene tres pasajes; el día suma al porcentaje solo cuando completas los tres.</p></div>
        <div className="flex flex-col items-end gap-2"><div className="rounded-xl bg-background/80 px-3 py-2 text-right"><p className="text-2xl font-bold tabular-nums">{percent}%</p><p className="text-[10px] uppercase tracking-wide text-muted-foreground">{completedDays}/365 días completos</p></div><Button size="sm" variant="outline" onClick={() => createCycle.mutate("free")} disabled={createCycle.isPending}>Cambiar a lectura libre</Button></div>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all" style={{ width: percent + "%" }}/></div>
      <div className="grid grid-cols-3 gap-2"><div className="rounded-xl border bg-background/70 p-2.5"><p className="text-lg font-semibold tabular-nums">{completedDays}</p><p className="text-[10px] text-muted-foreground">Días completos</p></div><div className="rounded-xl border bg-background/70 p-2.5"><p className="text-lg font-semibold tabular-nums">{partialDays}</p><p className="text-[10px] text-muted-foreground">Días empezados</p></div><div className="rounded-xl border bg-background/70 p-2.5"><p className="text-lg font-semibold tabular-nums">{365 - completedDays}</p><p className="text-[10px] text-muted-foreground">Días por completar</p></div></div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-background/60 p-3">
        <label className="text-xs font-medium text-muted-foreground">Consultar lectura de otra fecha<Input className="mt-1 w-full sm:w-auto" type="date" value={selectedPlanDate} onChange={(event) => setSelectedPlanDate(event.target.value)} /></label>
        <span className="text-xs text-muted-foreground">{displayCycle ? (displayCycle.id !== activeCycle?.id ? "Ciclo histórico · registros originales conservados." : "Ciclo actual.") : "No hay un ciclo anual iniciado para esta fecha."}</span>
      </div>
      {!displayCycle && <div className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">No existe un ciclo anual para el {displayDate(selectedPlanDate)}. El historial de los ciclos existentes no se modifica.</div>}
      {todayPlanDay && (() => {
        const row = progressByDay.get(todayPlanDay.dayNumber);
        const flags = [Boolean(row?.first_done), Boolean(row?.second_done), Boolean(row?.third_done)];
        const completedCount = flags.filter(Boolean).length;
        const completed = completedCount === 3;
        return (
          <article ref={todayCardRef} aria-current="date" className="rounded-xl border border-primary/50 bg-background/80 p-3 ring-1 ring-primary/20">
            <div className="flex items-center justify-between gap-2">
              <div><p className="text-xs font-semibold uppercase tracking-wide text-primary">Lecturas · Día {todayPlanDay.dayNumber}</p><p className="text-xs text-muted-foreground">{displayDate(selectedPlanDate)}</p></div>
              <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{completed ? "Completo" : completedCount + "/3 lecturas"}</span>
            </div>
            <div className="mt-2 space-y-1.5">
              {todayPlanDay.references.map((reference, index) => {
                const field = (["first_done","second_done","third_done"] as const)[index]!;
                return (
                  <label key={field} className={"flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm leading-snug transition " + (flags[index] ? "bg-primary/5 text-muted-foreground" : "bg-muted/45 hover:bg-muted/70")}>
                    <Checkbox className="mt-0.5 shrink-0" checked={flags[index]} disabled={saveDay.isPending} onCheckedChange={(checked) => saveDay.mutate({ day: todayPlanDay.dayNumber, field, checked: Boolean(checked) })}/>
                    <span className={flags[index] ? "line-through" : "font-medium"}>{reference}</span>
                  </label>
                );
              })}
            </div>
          </article>
        );
      })()}
      <p className="flex items-start gap-2 text-[11px] text-muted-foreground"><Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0"/>Tu avance se guarda al completar las tres lecturas del día.</p>
      {currentDayNumber > 365 && displayCycle?.id === activeCycle?.id && <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
        <p className="text-sm font-medium">Este ciclo anual ya llegó a su día 365.</p>
        <p className="text-xs text-muted-foreground">Tu progreso y las lecturas anteriores permanecerán guardados. Puedes iniciar un nuevo año sin borrar el ciclo anterior.</p>
        <Button onClick={() => createCycle.mutate("annual_plan")} disabled={createCycle.isPending}><Sparkles className="mr-1 h-4 w-4"/>{createCycle.isPending ? "Preparando nuevo año…" : "Comenzar un nuevo año"}</Button>
      </div>}
      {latestCycle?.status === "completed" && <Button onClick={() => createCycle.mutate("annual_plan")} disabled={createCycle.isPending}><Sparkles className="mr-1 h-4 w-4"/>Comenzar otro año</Button>}
      <BibleCycleHistory cycles={cyclesQuery.data ?? []} currentCycleId={activeCycle.id}/>
    </section>
  );
}


/** Compact chapter-level summary reused by the Bible card in the library. */
export function BibleChapterProgressSummary({ learningItemId }: { learningItemId: string }) {
  const { user } = useAuth();
  const cyclesQuery = useQuery({
    queryKey: ["bible-reading-cycles", learningItemId],
    queryFn: async () => {
      const { data, error } = await db.from("bible_reading_cycles").select("*")
        .eq("learning_item_id", learningItemId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Cycle[];
    },
    enabled: Boolean(user?.id && learningItemId),
  });
  const activeCycle = (cyclesQuery.data ?? []).find((cycle) => cycle.status === "active") ?? null;
  const latestCycle = (cyclesQuery.data ?? [])[0] ?? null;
  const cycle = activeCycle ?? latestCycle;
  const progressQuery = useQuery({
    queryKey: ["bible-reading-progress", cycle?.id],
    queryFn: async () => {
      if (!cycle) return [] as DayProgress[];
      const { data, error } = await db.from("bible_reading_day_progress").select("*")
        .eq("cycle_id", cycle.id).order("day_number");
      if (error) throw error;
      return (data ?? []) as DayProgress[];
    },
    enabled: Boolean(cycle?.mode === "annual_plan"),
  });
  const stats = useMemo(
    () => bibleChapterProgress(progressQuery.data ?? []),
    [progressQuery.data],
  );

  if (cyclesQuery.isLoading || progressQuery.isLoading) {
    return <p className="mt-1 text-xs text-muted-foreground">Calculando capítulos leídos…</p>;
  }
  if (cyclesQuery.isError || progressQuery.isError) {
    return <p className="mt-1 text-xs text-destructive">No se pudo calcular el avance bíblico.</p>;
  }
  if (!cycle) {
    return <p className="mt-1 text-xs text-muted-foreground">Activa el plan anual para contar tus capítulos leídos.</p>;
  }
  if (cycle.mode !== "annual_plan") {
    return <p className="mt-1 text-xs text-muted-foreground">Lectura libre activa · consulta tus pasajes en el Plan Bíblico.</p>;
  }

  return (
    <div className="mt-1 space-y-1.5">
      <p className="text-xs text-muted-foreground">
        {stats.read.toLocaleString("es-CO")} capítulos · {stats.percent.toLocaleString("es-CO", { maximumFractionDigits: 2 })}% · {stats.remaining.toLocaleString("es-CO")} restantes
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: stats.percent + "%" }} />
      </div>
    </div>
  );
}
