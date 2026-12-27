import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Droplets,
  Gamepad2,
  Plus,
  Sparkles,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";

import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { JournalEntryDialog } from "@/components/journal/JournalEntryDialog";
import { WeatherCard } from "@/components/dashboard/WeatherCard";
import { ProactiveBriefing } from "@/components/dashboard/ProactiveBriefing";
import { HelpTip } from "@/components/common/HelpTip";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState, LoadingState } from "@/components/common/States";
import { Progress } from "@/components/ui/progress";
import { DailyFocusPicker } from "@/components/common/DailyFocusPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useGlobalDate } from "@/hooks/use-global-date";
import { useAuth } from "@/hooks/use-auth";
import { useProfile } from "@/hooks/use-profile";
import { useTheme } from "@/hooks/use-theme";
import { useHabits, useLogs, useLogsRange, useHabitMutations } from "@/hooks/use-habits";
import { useJournalEntries, useJournalEntriesByDate, useJournalMutations } from "@/hooks/use-journal";
import { JOURNAL_META, entrySnippet, type JournalEntry } from "@/domain/journal";
import { EMOTIONS } from "@/domain/emotions";
import { usePersonalDateList } from "@/hooks/use-personal-domains";
import { useDoses } from "@/hooks/use-medications";
import { medicationWater, waterGlassesToMl } from "@/domain/health";
import { usePlannerItems } from "@/hooks/use-planner";
import { compareChronologically, shortTime } from "@/domain/planner";
import { addDaysISO, greeting } from "@/lib/date";
import { normalizeDashboardWidgets, normalizeHomeDashboardLayout } from "@/domain/dashboard";
import { getLevelProgress } from "@/domain/gamification";
import { useLGList } from "@/hooks/use-life-graph";
import { requestSteamApi, type SteamAchievementsResponse, type SteamLibraryResponse } from "@/components/learning/SteamLibraryPanel";
import { usePrivatePhotos } from "@/hooks/use-private-photos";
import { isRemoteLearningCoverPath, lookupLearningCover, resolveLearningCoverUrl } from "@/services/learning-cover.service";
import { useHydrationEntries, useHydrationMutations } from "@/hooks/use-hydration";
import { LifeActivityFeed } from "@/components/dashboard/LifeActivityFeed";
import { DashboardPersonalizer } from "@/components/dashboard/DashboardPersonalizer";
import type { Habit, HabitLog } from "@/domain/types";

export const Route = createFileRoute("/_authenticated/inicio")({
  head: () => ({
    meta: [
      { title: "Inicio — Personal OS" },
      {
        name: "description",
        content: "Tu resumen del día en Personal OS: agenda, enfoque y hábitos.",
      },
      { property: "og:title", content: "Inicio — Personal OS" },
      {
        property: "og:description",
        content: "Tu resumen del día en Personal OS: agenda, enfoque y hábitos.",
      },
    ],
  }),
  component: HomePage,
});

function isDone(habit: Habit, log: HabitLog | undefined) {
  if (habit.type === "check") return log?.completed ?? false;
  const target = habit.target ?? 0;
  const value = log?.value ?? 0;
  return target > 0 ? value >= target : value > 0;
}

function HomePage() {
  const { date } = useGlobalDate();
  const { skin } = useTheme();
  const { user } = useAuth();
  const profileQuery = useProfile();
  const dashboardWidgets = normalizeDashboardWidgets(profileQuery.data?.dashboard_widgets);
  const homeLayout = normalizeHomeDashboardLayout(profileQuery.data?.dashboard_widgets);
  // Keep the legacy summary switches separate from the cards in the personal dashboard.
  const showPlanner = dashboardWidgets.includes("planner");
  const showFocus = dashboardWidgets.includes("focus");
  const showHabits = dashboardWidgets.includes("habits");
  const showPlannerCard = homeLayout.visible.includes("agenda");
  const showHabitsCard = homeLayout.visible.includes("habits");
  const loadPlanner = showPlanner || showPlannerCard;
  const loadHabits = showHabits || showHabitsCard;
  const habitsQuery = useHabits(false, loadHabits);
  const logsQuery = useLogs(date, loadHabits);
  const usageStart = useMemo(() => addDaysISO(date, -29), [date]);
  const usageLogsQuery = useLogsRange(usageStart, date, loadHabits);
  const habitMutations = useHabitMutations(date);
  const [quickCounterValues, setQuickCounterValues] = useState<Record<string, string>>({});
  const [showAllHomeHabits, setShowAllHomeHabits] = useState(false);
  const journalQuery = useJournalEntriesByDate(date);
  const [journalDialogOpen, setJournalDialogOpen] = useState(false);
  const [editingJournalEntry, setEditingJournalEntry] = useState<JournalEntry | null>(null);
  const plannerQuery = usePlannerItems(date, loadPlanner);
  const plannerItems = plannerQuery.data ?? [];
  const sortedPlanner = useMemo(
    () => [...plannerItems].sort(compareChronologically),
    [plannerItems],
  );
  const pendingItems = sortedPlanner.filter((item) => item.status !== "done");
  const eventCount = plannerItems.filter((item) => item.type === "event").length;
  const nextItem = pendingItems.find((item) => item.start_time) ?? null;
  const gamificationQuery = useLGList("gamification_profiles");
  const gamificationEventsQuery = useLGList("gamification_xp_events");
  const challengesQuery = useLGList("gamification_challenges");
  const gamification = gamificationQuery.data?.[0];
  const eventXpTotal = (gamificationEventsQuery.data ?? []).reduce((sum:number,event:any)=>sum+Math.max(0,Number(event.xp)||0),0);
  const gamificationXp = Math.max(Number(gamification?.xp ?? 0),eventXpTotal);
  const gamificationUnavailable = gamificationQuery.isError || gamificationEventsQuery.isError;
  const { level: gamificationLevel, xpIntoLevel, xpRequiredForLevel } = getLevelProgress(gamificationXp);
  const activityDates = new Set((gamificationEventsQuery.data ?? []).map((event:any)=>{
    const timestamp = new Date(String(event.created_at ?? ""));
    return Number.isNaN(timestamp.getTime()) ? "" : new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bogota",year:"numeric",month:"2-digit",day:"2-digit"}).format(timestamp);
  }).filter(Boolean));
  let streakCursor = activityDates.has(date) ? date : addDaysISO(date,-1);
  let derivedStreak = 0;
  while(activityDates.has(streakCursor)&&derivedStreak<366){derivedStreak+=1;streakCursor=addDaysISO(streakCursor,-1);}
  const profileStreakActive = gamification?.last_activity_on===date || gamification?.last_activity_on===addDaysISO(date,-1);
  const gamificationStreak = profileStreakActive ? Math.max(Number(gamification?.current_streak??0),derivedStreak) : derivedStreak;
  const activeChallenge = (challengesQuery.data ?? []).find((challenge: any) => challenge.status === "active");
  const connectionsQuery = useLGList("life_links");
  const levelProgress = (xpIntoLevel / xpRequiredForLevel) * 100;

  const habits = habitsQuery.data ?? [];
  const logs = logsQuery.data ?? [];
  const logByHabit = useMemo(() => {
    const map = new Map<string, HabitLog>();
    for (const log of logs) map.set(log.habit_id, log);
    return map;
  }, [logs]);

  const onlyHabits = habits.filter((habit) => habit.kind === "habit");
  const activities = habits.filter((habit) => habit.kind !== "habit");
  const done = onlyHabits.filter((habit) => isDone(habit, logByHabit.get(habit.id))).length;
  const total = onlyHabits.length;
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  const activitiesDone = activities.filter((habit) => isDone(habit, logByHabit.get(habit.id))).length;
  const usageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const habitById = new Map(habits.map((habit) => [habit.id, habit] as const));
    for (const log of usageLogsQuery.data ?? []) {
      const habit = habitById.get(log.habit_id);
      if (!habit) continue;
      const wasUsed = habit.type === "check"
        ? Boolean(log.completed)
        : Number(log.value ?? 0) > 0;
      if (wasUsed) counts.set(habit.id, (counts.get(habit.id) ?? 0) + 1);
    }
    return counts;
  }, [habits, usageLogsQuery.data]);
  const rankedHabits = useMemo(
    () => habits
      .map((habit, index) => ({ habit, index, uses: usageCounts.get(habit.id) ?? 0 }))
      .sort((a, b) => b.uses - a.uses || a.index - b.index)
      .map(({ habit }) => habit),
    [habits, usageCounts],
  );
  // Keep the home card compact initially, but let the user inspect the complete
  // real ranking. Do not silently hide any active habit or activity by name.
  const homeCardHabits = rankedHabits;
  const visibleHomeCardHabits = showAllHomeHabits ? homeCardHabits : homeCardHabits.slice(0, 4);
  const name =
    profileQuery.data?.display_name ??
    profileQuery.data?.full_name ??
    user?.email?.split("@")[0] ??
    "";

  const dateLabel = new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(date + "T12:00:00"));

  return (
    <div className="inicio-dashboard flex flex-col gap-4">
      <GlobalDateHeader compact />
      <div className="flex justify-end">
        <DashboardPersonalizer />
      </div>

      <div className="grid gap-3">
      <section className="inicio-hero relative isolate overflow-hidden rounded-[26px] border border-white/10 bg-gradient-to-br from-[#202342] via-[#171b2b] to-[#10262f] px-5 py-4 shadow-[0_22px_55px_-34px_rgba(75,105,255,.55)]">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-[-100px] left-[38%] h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className={`relative inicio-hero-layout ${homeLayout.visible.includes("weather") ? "" : "inicio-hero-layout--no-weather"}`}>
          <div className="inicio-hero-main min-w-0">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] font-medium tracking-wide text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              TU ESPACIO PERSONAL
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              {greeting()}{name ? `, ${name}` : ""}
              <HelpTip helpKey="dashboard" />
            </h1>
            <p className="mt-1 max-w-xl text-sm leading-5 text-slate-300/80">
              {dateLabel}. un día a la vez; registra lo que importa y sigue a tu ritmo.
            </p>
            {showFocus && <div className="mt-3 max-w-xl"><DailyFocusPicker date={date} compact /></div>}
            <ProactiveBriefing date={date}/>
          </div>



          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {showHabits && (
              <Link to="/organizacion" search={(prev: Record<string, unknown>) => ({ ...prev, tab: "habitos" })} className="rounded-2xl border border-white/10 bg-white/[0.07] p-3 backdrop-blur transition-colors hover:border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <div className="flex items-center gap-2 text-xs text-slate-300"><Target className="h-4 w-4 text-cyan-300" /> Hábitos</div>
                <p className="mt-2 text-xl font-semibold tabular-nums text-white">{done}<span className="text-sm font-normal text-slate-400"> / {total}</span></p>
                <p className="mt-0.5 text-[11px] text-slate-400">{percent}% completado</p>
              </Link>
            )}
            {showPlanner && (
              <Link to="/organizacion" search={(prev: Record<string, unknown>) => ({ ...prev, tab: "planeador" })} className="rounded-2xl border border-white/10 bg-white/[0.07] p-3 backdrop-blur transition-colors hover:border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                <div className="flex items-center gap-2 text-xs text-slate-300"><CalendarDays className="h-4 w-4 text-violet-300" /> Agenda</div>
                <p className="mt-2 text-xl font-semibold tabular-nums text-white">{pendingItems.length}<span className="text-sm font-normal text-slate-400"> pendientes</span></p>
                <p className="mt-0.5 text-[11px] text-slate-400">{eventCount} eventos</p>
              </Link>
            )}
            <Link to="/diario" search={(prev: Record<string, unknown>) => prev} className="rounded-2xl border border-white/10 bg-white/[0.07] p-3 backdrop-blur transition-colors hover:border-white/25">
              <div className="flex items-center gap-2 text-xs text-slate-300"><BookOpen className="h-4 w-4 text-sky-300" /> Diario</div>
              <p className="mt-2 text-xl font-semibold tabular-nums text-white">{journalQuery.data?.length ?? 0}<span className="text-sm font-normal text-slate-400"> entradas</span></p>
              <p className="mt-0.5 text-[11px] text-slate-400">Lo que quieres recordar</p>
            </Link>
            <Link to="/gamificacion" search={(prev: Record<string, unknown>) => prev} className="rounded-2xl border border-amber-300/20 bg-gradient-to-br from-amber-400/[.13] to-white/[.05] p-3 backdrop-blur transition-colors hover:border-amber-300/40">
              <div className="flex items-center gap-2 text-xs text-slate-300"><Trophy className="h-4 w-4 text-amber-300" /> Nivel personal</div>
              <p className="mt-2 text-xl font-semibold tabular-nums text-white">{gamificationQuery.isLoading || gamificationEventsQuery.isLoading ? "…" : gamificationUnavailable ? "—" : `Nv. ${gamificationLevel}`}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">{gamificationUnavailable ? "No se pudo cargar XP" : `${gamificationXp.toLocaleString("es-CO")} XP · ${gamificationStreak} días de racha`}</p>
              <Progress value={levelProgress} className="mt-2 h-1.5 bg-white/10"/>
              <p className="mt-1 truncate text-[10px] text-slate-300">{connectionsQuery.isLoading ? "…" : `${connectionsQuery.data?.length ?? 0} conexiones activas`}{activeChallenge ? ` · Reto: ${activeChallenge.title} (${activeChallenge.progress}/${activeChallenge.target})` : ""}</p>
            </Link>
          </div>
          </div>
          {homeLayout.visible.includes("weather") && (
            <div className="inicio-hero-weather">
              {skin === "pokemon" && (
                <div className="inicio-theme-logo">
                  <img src="/formula1-home.svg" alt="Fórmula 1 · Race Weekend · Grand Prix" />
                </div>
              )}
              <div className={"inicio-hero-weather-grid" + (homeLayout.visible.includes("activity") ? " inicio-hero-weather-grid--with-activity" : "")}>
                <div className="inicio-hero-weather-stack">
                  <WeatherCard compact />
                  <EmotionQuickCard date={date} />
                </div>
                {homeLayout.visible.includes("activity") && (
                  <div className="inicio-hero-activity">
                    <LifeActivityFeed date={date} connections={connectionsQuery.data ?? []} connectionsLoading={connectionsQuery.isLoading} />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
      
      </div>

      <div className="inicio-dashboard-grid">
        <div className="inicio-dashboard-column inicio-dashboard-column--habits">
          {showHabitsCard && (
                      <div className="inicio-widget inicio-widget--habits" style={{ order: homeLayout.order.indexOf("habits") }}>
                        {habitsQuery.isLoading || logsQuery.isLoading || usageLogsQuery.isLoading ? <LoadingState /> :
                      habitsQuery.isError || logsQuery.isError || usageLogsQuery.isError ? (
                        <ErrorState message={
                          habitsQuery.error instanceof Error ? habitsQuery.error.message :
                          logsQuery.error instanceof Error ? logsQuery.error.message :
                          usageLogsQuery.error instanceof Error ? usageLogsQuery.error.message :
                          "No se pudieron cargar los hábitos y su historial de uso."
                        } />
                      ) : (
                        <section className="inicio-habits-card overflow-hidden rounded-[26px] border border-violet-400/20 bg-gradient-to-br from-violet-500/[.08] via-card to-card shadow-sm">
                          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-2 pt-4">
                            <div>
                              <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-primary">Tu progreso</p>
                              <h2 className="mt-1 text-lg font-semibold">Hábitos del día <HelpTip helpKey="habits.summary" /></h2>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">Ordenados por uso en los últimos 30 días.</p>
                            </div>
                            <Link to="/habitos" search={(prev: Record<string, unknown>) => prev} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                              Ver hábitos <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                          {habits.length === 0 ? (
                            <div className="px-5 pb-5"><EmptyState title="Aún no tienes hábitos" description="Crea tu primer hábito para empezar a construir tu historial real." /></div>
                          ) : (
                            <div className="grid gap-3 px-4 pb-3 sm:grid-cols-[108px_1fr] sm:items-center">
                              <div className="relative mx-auto flex h-28 w-28 items-center justify-center rounded-full" style={{ background: `conic-gradient(#8b7cff ${percent}%, color-mix(in srgb, var(--border) 70%, transparent) 0)` }}>
                                <div className="flex h-[88px] w-[88px] flex-col items-center justify-center rounded-full bg-card">
                                  <span className="text-2xl font-semibold tabular-nums">{percent}%</span>
                                  <span className="text-[11px] text-muted-foreground">completado</span>
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="mb-2 flex items-end justify-between gap-3">
                                  <div><p className="text-2xl font-semibold tabular-nums">{done}<span className="text-sm font-normal text-muted-foreground"> de {total}</span></p><p className="text-xs text-muted-foreground">hábitos completados</p></div>
                                  {activities.length > 0 && <div className="text-right"><p className="text-lg font-semibold tabular-nums">{activitiesDone}/{activities.length}</p><p className="text-[11px] text-muted-foreground">actividades</p></div>}
                                </div>
                                <Progress value={percent} className="h-2.5" />
                                <div className="mt-3 grid grid-cols-1 gap-1.5">
                                  {visibleHomeCardHabits.map((habit) => {
                                    const habitLog = logByHabit.get(habit.id);
                                    const complete = isDone(habit, habitLog);
                                    const value = habitLog?.value ?? 0;
                                    return (
                                      <div key={habit.id} className="flex min-w-0 items-center gap-2 rounded-xl bg-muted/55 px-2.5 py-1.5">
                                        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${complete ? "bg-emerald-500/15 text-emerald-500" : "bg-background text-muted-foreground"}`}>
                                          {complete ? <Check className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                          <div className="flex min-w-0 items-center gap-2">
                                            <span aria-hidden className="shrink-0 text-sm">{habit.icon || (habit.kind === "activity" ? "🎯" : "✨")}</span>
                                            <p className="min-w-0 flex-1 truncate text-xs font-medium">{habit.name}</p>
                                            {habit.kind === "activity" && <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">Actividad</span>}
                                            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground" title={`Registrado en ${usageCounts.get(habit.id) ?? 0} de los últimos 30 días`}>
                                              {usageCounts.get(habit.id) ?? 0}/30 días
                                            </span>
                                          </div>
                                          {habit.type === "counter" && (
                                            <p className="text-[10px] text-muted-foreground">
                                              {value}{habit.target ? ` / ${habit.target}` : ""} {habit.unit ?? ""}
                                            </p>
                                          )}
                                        </div>
                                        {habit.type === "check" ? (
                                          <Button
                                            type="button"
                                            size="icon"
                                            variant={complete ? "default" : "outline"}
                                            className="h-7 w-7 shrink-0 rounded-full"
                                            aria-label={complete ? `Desmarcar ${habit.name}` : `Completar ${habit.name}`}
                                            title={complete ? "Desmarcar" : "Completar"}
                                            disabled={habitMutations.saveLog.isPending}
                                            onClick={() => habitMutations.saveLog.mutate({
                                              habitId: habit.id,
                                              patch: { completed: !complete, value },
                                            })}
                                          >
                                            <Check className="h-3.5 w-3.5" />
                                          </Button>
                                        ) : (
                                          <Input
                                            type="number"
                                            min="0"
                                            step="any"
                                            inputMode="decimal"
                                            aria-label={`Minutos o cantidad de ${habit.name}`}
                                            title="Escribe el total directamente"
                                            className="h-8 w-20 shrink-0 px-2 text-center text-sm tabular-nums"
                                            value={quickCounterValues[habit.id] ?? String(value)}
                                            disabled={habitMutations.saveLog.isPending}
                                            onChange={(event) => setQuickCounterValues(current => ({ ...current, [habit.id]: event.target.value }))}
                                            onBlur={() => {
                                              const raw = quickCounterValues[habit.id] ?? String(value);
                                              const parsed = Number(raw.replace(",", "."));
                                              if (Number.isFinite(parsed) && parsed >= 0 && parsed !== value) {
                                                habitMutations.saveLog.mutate({
                                                  habitId: habit.id,
                                                  patch: {
                                                    value: parsed,
                                                    completed: habit.target ? parsed >= habit.target : parsed > 0,
                                                  },
                                                });
                                              }
                                              setQuickCounterValues(current => { const next = { ...current }; delete next[habit.id]; return next; });
                                            }}
                                            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                                          />
                                        )}
                                      </div>
                                    );
                                  })}
                                  {homeCardHabits.length > 4 && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-8 justify-start px-2 text-xs text-primary"
                                      onClick={() => setShowAllHomeHabits((current) => !current)}
                                      aria-expanded={showAllHomeHabits}
                                    >
                                      {showAllHomeHabits
                                        ? "Mostrar menos"
                                        : `Ver los ${homeCardHabits.length - 4} restantes`}
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </section>
                        )}
                      </div>
                    )}
          {homeLayout.visible.includes("shared-challenges") && (
            <Link to="/habitos" search={{ tab: "compartidos" } as never} className="inicio-widget inicio-widget--shared-challenges group flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[.04] p-3 transition hover:border-primary/40 hover:bg-primary/[.07]" style={{ order: homeLayout.order.indexOf("shared-challenges") }}>
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Target className="h-5 w-5"/></span>
                    <span className="min-w-0 flex-1"><b className="block text-sm">Retos compartidos</b><span className="text-xs text-muted-foreground">Invita a otra persona y avancen juntos en metas, hábitos y desafíos.</span></span>
                    <span className="shrink-0 text-xs font-semibold text-primary">Invitar y participar</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5"/>
                  </Link>
          )}
        </div>

        <div className="inicio-dashboard-column inicio-dashboard-column--wellbeing">
          {homeLayout.visible.includes("hydration") && <div className="inicio-widget inicio-widget--hydration" style={{ order: homeLayout.order.indexOf("hydration") }}><HydrationOverview date={date} compact /></div>}
          {showPlannerCard && (
                      <div className="inicio-widget inicio-widget--agenda" style={{ order: homeLayout.order.indexOf("agenda") }}>
                      <section className="inicio-agenda-card rounded-[26px] border border-amber-400/20 bg-gradient-to-br from-amber-500/[.07] via-card to-card p-4 shadow-sm">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-violet-400">Organiza tu tiempo</p>
                            <h2 className="mt-1 text-lg font-semibold">Agenda <HelpTip helpKey="planner" /></h2>
                          </div>
                          <Button asChild size="sm" variant="outline" className="rounded-xl">
                            <Link to="/planeador" search={(prev: Record<string, unknown>) => prev}>Abrir agenda <ArrowUpRight className="ml-1 h-3.5 w-3.5" /></Link>
                          </Button>
                        </div>
                        {plannerQuery.isLoading ? <p className="mt-4 text-sm text-muted-foreground">Cargando agenda…</p> :
                          plannerQuery.isError ? <ErrorState message={plannerQuery.error instanceof Error ? plannerQuery.error.message : "No se pudo cargar la agenda."} /> :
                          sortedPlanner.length === 0 ? <p className="mt-4 rounded-2xl bg-muted/45 px-4 py-5 text-sm text-muted-foreground">No tienes actividades registradas para esta fecha.</p> :
                          <div className="mt-3 space-y-2">
                            {sortedPlanner.slice(0, 3).map((item) => (
                              <div key={item.id} className="flex items-center gap-3 rounded-2xl bg-muted/45 px-3 py-2.5">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-400"><Clock3 className="h-4.5 w-4.5" /></span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium">{item.title}</p>
                                  <p className="mt-0.5 text-xs text-muted-foreground">{item.start_time ? shortTime(item.start_time) : "Sin hora"} · {item.type === "event" ? "Evento" : "Actividad"}</p>
                                </div>
                                {item.status === "done" && <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-medium text-emerald-500">Hecho</span>}
                              </div>
                            ))}
                            {pendingItems.length > 0 && <p className="pt-1 text-xs text-muted-foreground"><TrendingUp className="mr-1 inline h-3.5 w-3.5" /> {pendingItems.length} pendiente{pendingItems.length === 1 ? "" : "s"}{nextItem?.start_time ? ` · siguiente a las ${shortTime(nextItem.start_time)}` : ""}</p>}
                          </div>
                        }
                      </section>
                      </div>
                    )}
          {homeLayout.visible.includes("diary") && <div className="inicio-widget inicio-widget--diary" style={{ order: homeLayout.order.indexOf("diary") }}><DiaryOverview
                      entries={journalQuery.data ?? []}
                      loading={journalQuery.isLoading}
                      error={journalQuery.isError}
                      onCreate={() => {
                        setEditingJournalEntry(null);
                        setJournalDialogOpen(true);
                      }}
                      onOpen={(entry) => {
                        setEditingJournalEntry(entry);
                        setJournalDialogOpen(true);
                      }}
                    /></div>}
        </div>

        {(homeLayout.visible.includes("reading") || homeLayout.visible.includes("games")) && (
          <div className={`inicio-dashboard-extras ${homeLayout.visible.includes("reading") !== homeLayout.visible.includes("games") ? "inicio-dashboard-extras--single" : ""}`}>
            {homeLayout.visible.includes("reading") && <div className="inicio-widget inicio-widget--reading" style={{ order: homeLayout.order.indexOf("reading") }}><CurrentBookCard /></div>}
            {homeLayout.visible.includes("games") && <div className="inicio-widget inicio-widget--games" style={{ order: homeLayout.order.indexOf("games") }}><CurrentGameCard /></div>}
          </div>
        )}

      </div>

      {homeLayout.visible.length === 0 && (
        <p className="rounded-xl border border-dashed border-white/15 bg-white/[0.04] px-3 py-2 text-xs text-slate-300">
          No hay tarjetas visibles. Abre «Personalizar Inicio» para elegir cuáles mostrar.
        </p>
      )}

      <JournalEntryDialog
        open={journalDialogOpen}
        onOpenChange={(open) => {
          setJournalDialogOpen(open);
          if (!open) setEditingJournalEntry(null);
        }}
        entry={editingJournalEntry}
        defaultDate={date}
        initialType="thought"
      />
    </div>
  );
}




function HomeLearningPoster({ item, kind, posterUrl }: { item:any; kind:"book"|"game"; posterUrl?:string }) {
  const path=typeof item?.cover_path==="string"?item.cover_path:null;
  const remote=isRemoteLearningCoverPath(path);
  const privatePhoto=usePrivatePhotos(path&&!remote?[path]:[],Boolean(path&&!remote));
  const storedUrl=remote?resolveLearningCoverUrl(path):privatePhoto.data?.find((photo)=>photo.path===path)?.url??null;
  const [suggestedUrl,setSuggestedUrl]=useState<string|null>(null);
  const [imageFailed,setImageFailed]=useState(false);

  useEffect(()=>{
    setSuggestedUrl(null);
    if(path||!item?.title)return;
    let active=true;
    void lookupLearningCover({kind,title:String(item.title),author:kind==="book"&&typeof item.author==="string"?item.author:undefined})
      .then((url)=>{if(active)setSuggestedUrl(resolveLearningCoverUrl(url));});
    return ()=>{active=false;};
  },[path,item?.id,item?.title,item?.author,kind]);

  const steamManagedCover=Boolean(path&&path.toLowerCase().includes("steamstatic.com"));
  const useSteamPoster=kind==="game"&&Boolean(posterUrl)&&(!path||steamManagedCover);
  const src=useSteamPoster?posterUrl:storedUrl||suggestedUrl;
  useEffect(()=>setImageFailed(false),[src]);

  return (
    <div className="relative w-[86px] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-slate-900/60 shadow-sm">
      <div className="aspect-[2/3]">
        {src&&!imageFailed
          ? <img src={src} alt={"Portada de "+String(item.title||"")} loading="lazy" decoding="async" onError={()=>setImageFailed(true)} className={"h-full w-full "+(kind==="game"?"object-cover":"object-contain")}/>
          : <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 p-2 text-center text-white">
              <span className="text-2xl">{kind==="book"?"📖":"🎮"}</span>
              <span className="line-clamp-4 break-words text-[10px] font-semibold leading-tight">{item.title}</span>
            </div>}
      </div>
    </div>
  );
}

function CurrentBookCard() {
  const query = useLGList("learning_items", "updated_at");
  const sessionQuery = useLGList("learning_sessions", "session_date");
  const progressOf = (item: any) => {
    const total = Number(item.total_pages ?? 0);
    const page = Number(item.current_page ?? 0);
    return total > 0
      ? Math.min(100, Math.max(0, (page / total) * 100))
      : Math.min(100, Math.max(0, Number(item.progress ?? 0)));
  };
  const activeBooks = (query.data ?? []).filter(
    (item: any) =>
      item.kind === "book" &&
      item.status !== "archived" &&
      item.status !== "completed" &&
      !item.completed_on &&
      progressOf(item) < 100,
  ) as any[];
  const book = [...activeBooks].sort((a, b) => {
    const lastActivity = (item: any) => (sessionQuery.data ?? []).filter((entry: any) => entry.learning_item_id === item.id && entry.activity_type === "reading").reduce((latest: number, entry: any) => Math.max(latest, Date.parse(entry.session_date ?? entry.created_at ?? "") || 0), 0);
    const byActivity = lastActivity(b) - lastActivity(a);
    return byActivity !== 0 ? byActivity : (Date.parse(b.updated_at ?? b.created_at ?? "") || 0) - (Date.parse(a.updated_at ?? a.created_at ?? "") || 0);
  })[0];
  const total = Number(book?.total_pages ?? 0);
  const page = Number(book?.current_page ?? 0);
  const progress = book ? progressOf(book) : 0;

  return (
    <section className="inicio-learning-card relative min-w-0 overflow-hidden rounded-[24px] border border-sky-400/20 bg-gradient-to-br from-[#152a3b] via-[#172331] to-card p-4 shadow-sm">
      <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-sky-400/10 blur-2xl" />
      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.15em] text-sky-300">Aprendizaje</p>
              <h2 className="text-sm font-semibold text-white">Lectura actual</h2>
            </div>
          </div>
          <Link to="/aprendizaje" search={(prev: Record<string, unknown>) => prev} className="text-[11px] font-medium text-sky-300 hover:underline">
            Biblioteca <ArrowUpRight className="ml-0.5 inline h-3 w-3" />
          </Link>
        </div>
        {query.isLoading ? (
          <p className="mt-4 text-xs text-slate-300">Buscando tu lectura…</p>
        ) : query.isError ? (
          <p className="mt-4 text-xs text-slate-300">No se pudo consultar Aprendizaje.</p>
        ) : book ? (
          <div className="mt-3 flex min-w-0 items-start gap-3">
            <HomeLearningPoster key={book.id} item={book} kind="book"/>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-300">En curso</p>
              <p className="mt-1 line-clamp-3 text-base font-semibold text-white">{book.title}</p>
              {book.author&&<p className="mt-1 line-clamp-1 text-[11px] text-slate-300">{book.author}</p>}
              <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
                <p className="text-2xl font-semibold tabular-nums text-white">{Math.round(progress)}%</p>
                <p className="text-right text-[11px] text-slate-300">
                  {total > 0 ? `Página ${page} de ${total} · ${Math.max(0, total - page)} restantes` : "Progreso registrado"}
                </p>
              </div>
              <Progress value={progress} className="mt-2 h-2 bg-white/10" />
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[.04] p-3">
            <p className="text-sm font-medium text-white">No tienes una lectura activa</p>
            <p className="mt-1 text-xs text-slate-300">Cuando empieces un libro, su portada y progreso aparecerán aquí.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function normalizeSteamGameTitle(value: unknown) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]/g, "");
}

function CurrentGameCard() {
  const query = useLGList("learning_items", "updated_at");
  const sessionQuery = useLGList("learning_sessions", "created_at");
  const { user } = useAuth();
  const steamLibraryQuery = useQuery({
    queryKey: ["steam", "library", user?.id],
    queryFn: () => requestSteamApi<SteamLibraryResponse>("/api/steam/library"),
    enabled: Boolean(user?.id),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const activeGames = (query.data ?? []).filter(
    (item: any) =>
      (item.kind === "game" || item.kind === "video_game") &&
      item.status !== "completed" &&
      item.status !== "archived" &&
      Number(item.progress ?? 0) < 100,
  ) as any[];
  const gameActivity = new Map<string, { date: string; recordedAt: number }>();
  for (const entry of sessionQuery.data ?? []) {
    if (!["game", "game_steam"].includes(String(entry.activity_type)) || !entry.learning_item_id) continue;
    const id = String(entry.learning_item_id);
    const date = String(entry.session_date ?? "").slice(0, 10);
    const recordedAt = Date.parse(String(entry.created_at ?? "")) || 0;
    const previous = gameActivity.get(id);
    if (!previous || recordedAt > previous.recordedAt || (recordedAt === previous.recordedAt && date > previous.date)) {
      gameActivity.set(id, { date, recordedAt });
    }
  }
  const steamByTitle = new Map((steamLibraryQuery.data?.games ?? []).map(entry => [normalizeSteamGameTitle(entry.name), entry]));
  const lastPlayedAt = (item: any) => {
    const activity = gameActivity.get(String(item.id)) ?? { date: "", recordedAt: 0 };
    const steamGame = steamByTitle.get(normalizeSteamGameTitle(item.title));
    const steamLastPlayed = Math.max(0, Number(steamGame?.rtime_last_played) || 0) * 1000;
    return steamLastPlayed || activity.recordedAt || (Date.parse(String(item.updated_at ?? item.created_at ?? "")) || 0);
  };
  const game = [...activeGames].sort((a, b) => {
    const byLastPlayed = lastPlayedAt(b) - lastPlayedAt(a);
    if (byLastPlayed !== 0) return byLastPlayed;
    const aActivity = gameActivity.get(String(a.id)) ?? { date: "", recordedAt: 0 };
    const bActivity = gameActivity.get(String(b.id)) ?? { date: "", recordedAt: 0 };
    return bActivity.date.localeCompare(aActivity.date) || String(b.title ?? "").localeCompare(String(a.title ?? ""), "es");
  })[0];
  const currentSteamGame = game ? steamByTitle.get(normalizeSteamGameTitle(game.title)) : undefined;
  const steamAchievementsQuery = useQuery({
    queryKey: ["steam", "achievements", user?.id, currentSteamGame?.steamid ?? "primary", currentSteamGame?.appid],
    queryFn: () => requestSteamApi<SteamAchievementsResponse>("/api/steam/achievements?appid=" + encodeURIComponent(String(currentSteamGame!.appid))),
    enabled: Boolean(user?.id && currentSteamGame?.appid),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const hasSteamAchievementProgress = Boolean(steamAchievementsQuery.data?.supported && Number(steamAchievementsQuery.data.total) > 0);
  const steamAchievementTotal = Math.max(0, Number(steamAchievementsQuery.data?.total) || 0);
  const steamAchievementUnlocked = Math.max(0, Number(steamAchievementsQuery.data?.unlocked) || 0);
  const steamAchievementPercent = steamAchievementTotal ? Math.round(steamAchievementUnlocked / steamAchievementTotal * 1000) / 10 : 0;
  const manualProgress = Math.min(100, Math.max(0, Number(game?.progress ?? 0)));
  const progress = hasSteamAchievementProgress ? steamAchievementPercent : manualProgress;
  const progressLabel = progress.toLocaleString("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const progressDescription = hasSteamAchievementProgress
    ? `${steamAchievementUnlocked} de ${steamAchievementTotal} logros en Steam`
    : manualProgress > 0 ? progressLabel + "% de historia" : "Avance de historia sin registrar";
  const homeSteamPosterUrl = currentSteamGame?.appid
    ? "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + currentSteamGame.appid + "/library_600x900_2x.jpg"
    : undefined;
  return (
    <section className="inicio-game-card relative min-w-0 overflow-hidden rounded-[24px] border border-violet-400/20 bg-gradient-to-br from-[#292044] via-[#211d31] to-card p-4 shadow-sm">
      <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-violet-400/10 blur-2xl" />
      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-400/15 text-violet-300"><Gamepad2 className="h-5 w-5" /></span><div><p className="text-[10px] font-semibold uppercase tracking-[.15em] text-violet-300">Entretenimiento</p><h2 className="text-sm font-semibold text-white">Juego actual</h2></div></div>
          <Link to="/videojuegos" search={(prev: Record<string, unknown>) => prev} className="text-[11px] font-medium text-violet-300 hover:underline">Mis juegos <ArrowUpRight className="ml-0.5 inline h-3 w-3" /></Link>
        </div>
        {query.isLoading ? <p className="mt-4 text-xs text-slate-300">Buscando tu juego…</p> : query.isError ? <p className="mt-4 text-xs text-slate-300">No se pudo consultar tu biblioteca de juegos.</p> : game ? (
          <div className="mt-3 flex min-w-0 items-start gap-3">
            <HomeLearningPoster key={game.id} item={game} kind="game" posterUrl={homeSteamPosterUrl}/>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-3 text-base font-semibold text-white">{game.title}</p>
              {(game.platform || game.genre) && <p className="mt-1 text-[11px] text-violet-200">{[game.platform, game.genre].filter(Boolean).join(" · ")}</p>}
              {(game.goal_description || game.goal_date || game.notes) && <p className="mt-1 line-clamp-2 text-xs text-slate-300">{game.goal_description || game.notes}{game.goal_date ? " · Meta: " + game.goal_date : ""}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2.5 py-1 text-[10px] font-medium text-emerald-200"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> En curso</span><span className="text-xs tabular-nums text-slate-300">{progressDescription}</span></div>
              {(hasSteamAchievementProgress||manualProgress>0)&&<Progress value={progress} className="mt-2 h-2 bg-white/10" />}
              {currentSteamGame&&steamAchievementsQuery.isLoading&&!hasSteamAchievementProgress&&manualProgress===0&&<p className="mt-2 text-[10px] text-slate-300">Consultando logros en Steam…</p>}
            </div>
          </div>
        ) : <div className="mt-4 rounded-xl border border-white/10 bg-white/[.04] p-3"><p className="text-sm font-medium text-white">Todavía no has elegido un juego activo</p><p className="mt-1 text-xs text-slate-300">Añade un juego desde la pestaña Videojuegos de Aprendizaje y aparecerá aquí automáticamente.</p></div>}
      </div>
    </section>
  );
}

function DiaryOverview({
  entries,
  loading,
  error,
  onCreate,
  onOpen,
}: {
  entries: JournalEntry[];
  loading: boolean;
  error: boolean;
  onCreate: () => void;
  onOpen: (entry: JournalEntry) => void;
}) {
  return (
    <section className="glass space-y-2.5 rounded-[24px] border border-rose-400/20 bg-gradient-to-br from-rose-500/[.07] via-card to-card p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-400/10 text-sky-300">
            <BookOpen className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-semibold">Diario del día</h2>
            <p className="text-[11px] text-muted-foreground">Tus capturas en esta fecha</p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" className="shrink-0 rounded-xl" onClick={onCreate}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Anotar
        </Button>
      </div>

      {error ? (
        <p className="rounded-xl bg-muted/45 px-3 py-2.5 text-xs text-muted-foreground">
          No se pudo cargar el Diario para esta fecha.
        </p>
      ) : loading ? (
        <div className="space-y-2">
          <div className="h-11 animate-pulse rounded-xl bg-muted/65" />
          <div className="h-11 animate-pulse rounded-xl bg-muted/65" />
        </div>
      ) : entries.length === 0 ? (
        <p className="rounded-xl bg-muted/45 px-3 py-2.5 text-xs text-muted-foreground">
          Aún no has guardado capturas para esta fecha. Puedes anotar una idea, pensamiento o reflexión.
        </p>
      ) : (
        <div className="space-y-2">
          {entries.slice(0, 2).map((entry) => {
            const meta = JOURNAL_META[entry.type];
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpen(entry)}
                className="flex w-full min-w-0 items-start gap-3 rounded-xl border border-border/60 bg-background/45 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-accent/50"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-lg">
                  {meta.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{entry.title || meta.label}</span>
                    {entry.entry_time && (
                      <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{entry.entry_time.slice(0, 5)}</span>
                    )}
                  </span>
                  <span className="mt-1 block line-clamp-2 text-[11px] leading-4 text-muted-foreground">
                    {entrySnippet(entry, 110) || meta.label}
                  </span>
                </span>
              </button>
            );
          })}
          <Link
            to="/diario"
            search={(prev: Record<string, unknown>) => prev}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            Abrir Diario <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      )}
    </section>
  );
}

function EmotionQuickCard({ date }: { date: string }) {
  const entries = useJournalEntries();
  const mutations = useJournalMutations();
  const [choosing, setChoosing] = useState(false);
  const latest = (entries.data ?? []).find((entry) =>
    entry.type === "reflection" && Boolean(entry.mood) && Boolean(entry.notes?.includes("pos-emotion-v1")),
  );
  const current = EMOTIONS.find((item) => item.label === latest?.mood);
  const choose = (label: string) => {
    mutations.create.mutate({
      type: "reflection",
      title: "Emoción · " + label,
      content: "Registro emocional.",
      entry_date: date,
      entry_time: new Date().toTimeString().slice(0, 5),
      mood: label,
      notes: JSON.stringify({ marker: "pos-emotion-v1", intensity: 3 }),
      items: [],
      photos: [],
    }, { onSuccess: () => setChoosing(false) });
  };

  return (
    <section className="glass flex min-w-0 flex-col rounded-2xl p-2.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-border/70 bg-muted/40 text-4xl sm:h-24 sm:w-24 sm:text-7xl" aria-hidden="true">{current?.emoji ?? "🙂"}</span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-tight">Emociones</h2>
            <p className="mt-0.5 truncate text-xs font-medium">{current?.label ?? "Aún sin registrar"}</p>
            {latest && <p className="text-[10px] text-muted-foreground">{latest.entry_date}</p>}
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={() => setChoosing((value) => !value)}>
          {choosing ? "Listo" : current ? "Cambiar" : "Registrar"}
        </Button>
      </div>
      {choosing && (
        <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-border/60 pt-3">
          {EMOTIONS.map((emotion) => (
            <button key={emotion.label} type="button" onClick={() => choose(emotion.label)} disabled={mutations.create.isPending}
              aria-label={"Registrar emoción: " + emotion.label} title={emotion.label}
              className={"flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg border p-1.5 text-center transition hover:border-primary " + emotion.tone}>
              <span className="text-xl">{emotion.emoji}</span>
              <span className="w-full truncate text-[9px] font-medium">{emotion.label}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function HydrationOverview({ date, compact = false }: { date: string; compact?: boolean }) {
  const metrics = usePersonalDateList<{ water_liters: number | null }>("health_metrics", "metric_date", date);
  const doses = useDoses(date);
  const entries = useHydrationEntries(date);
  const hydrationMutations = useHydrationMutations(date);

  const failedSources = [
    metrics.isError ? "el resumen de salud" : null,
    doses.isError ? "los registros de medicamentos" : null,
    entries.isError ? "las bebidas registradas" : null,
  ].filter((value): value is string => Boolean(value));
  const allFailed = failedSources.length === 3;
  const ready = !metrics.isLoading && !doses.isLoading && !entries.isLoading;

  // A failed source should not hide values returned successfully by the others.
  const legacyWaterMl = metrics.isError ? 0 : (Number(metrics.data?.[0]?.water_liters ?? 0) || 0) * 1000;
  const recordedWaterMl = entries.isError ? 0 : (entries.data ?? [])
    .filter((entry) => entry.beverage_type === "water")
    .reduce((sum, entry) => sum + Number(entry.amount_ml || 0), 0);
  const otherFluidMl = entries.isError ? 0 : (entries.data ?? [])
    .filter((entry) => entry.beverage_type !== "water")
    .reduce((sum, entry) => sum + Number(entry.amount_ml || 0), 0);
  const medicineWaterMl = doses.isError ? 0 : waterGlassesToMl(medicationWater(doses.data ?? []));
  const waterMl = legacyWaterMl + recordedWaterMl + medicineWaterMl;
  const totalFluidMl = waterMl + otherFluidMl;
  const targetLiters = 2.25;
  const percent = Math.min(100, Math.round((waterMl / (targetLiters * 1000)) * 100));
  const waterAmount = (waterMl / 1000).toLocaleString("es-CO", { maximumFractionDigits: 2 });
  const fmtMl = (value: number) => Math.round(value).toLocaleString("es-CO");
  const retry = () => void Promise.all([metrics.refetch(), doses.refetch(), entries.refetch()]);

  return (
    <section className="inicio-hydration-card relative min-w-0 overflow-hidden rounded-[24px] border border-cyan-400/20 bg-gradient-to-br from-cyan-500/[.13] via-card to-card p-3.5 shadow-sm">
      <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-cyan-400/10" />
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-400">
              <Droplets className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-cyan-500">Bienestar</p>
              <h2 className="font-semibold">Hidratación</h2>
            </div>
          </div>
          <Button asChild size="sm" variant="ghost" className="shrink-0 rounded-xl">
            <Link to="/salud" search={(prev: Record<string, unknown>) => prev}>
              Registrar <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        {allFailed ? (
          <div className="mt-3 rounded-xl border border-dashed border-border/70 bg-background/30 p-3">
            <p className="text-xs text-muted-foreground">
              No pude consultar Hidratación: fallaron {failedSources.join(", ")}.
            </p>
            <Button type="button" size="sm" variant="outline" className="mt-2 h-8" onClick={retry}>
              Reintentar
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-3 flex items-end justify-between gap-3">
              <p className="text-2xl font-semibold tabular-nums">
                {!ready ? "…" : waterAmount}
                <span className="ml-1 text-sm font-normal text-muted-foreground">/ {targetLiters.toLocaleString("es-CO")} L</span>
              </p>
              <span className="text-sm font-semibold text-cyan-500 tabular-nums">
                {!ready ? " " : `${percent}%`}
              </span>
            </div>
            <Progress value={!ready || allFailed ? 0 : percent} className="mt-3 h-2.5" />
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="outline" className="h-8 rounded-full text-xs" disabled={allFailed || hydrationMutations.create.isPending} onClick={() => hydrationMutations.create.mutate({ beverage_type: "water", amount_ml: 325, icon: "💧" })}>+1 vaso de agua</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 rounded-full text-xs" disabled={allFailed || hydrationMutations.create.isPending} onClick={() => hydrationMutations.create.mutate({ beverage_type: "coffee", amount_ml: 120, note: "Café", icon: "☕" })}>+1/2 taza de café</Button>
              <Button type="button" size="sm" variant="outline" className="h-8 rounded-full text-xs" disabled={allFailed || hydrationMutations.create.isPending} onClick={() => hydrationMutations.create.mutate({ beverage_type: "tea", amount_ml: 325, note: "Té", icon: "🍵" })}>+1 taza de té</Button>
            </div>
            {ready && (
              <div className="mt-2 space-y-0.5 text-[11px] text-muted-foreground">
                <p>Agua simple: {fmtMl(waterMl)} ml · Otros líquidos: {fmtMl(otherFluidMl)} ml</p>
                <p>Total registrado: {fmtMl(totalFluidMl)} ml</p>
              </div>
            )}
            {failedSources.length > 0 && (
              <p className="mt-2 text-[10px] leading-4 text-amber-500">
                Resumen parcial: no se pudieron consultar {failedSources.join(" y ")}.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
