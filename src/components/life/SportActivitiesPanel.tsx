import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bike, Dumbbell, Footprints, Goal, Plus, Waves } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalDate } from "@/hooks/use-global-date";

const db = supabase as any;

type SportType = "football" | "cycling" | "running" | "walking" | "swimming" | "strength" | "other";
type SportActivity = {
  id: string;
  activity_date: string;
  activity_time: string | null;
  sport_type: SportType;
  activity_name: string;
  duration_minutes: number | null;
  distance_km: number | null;
  calories_kcal: number | null;
  notes: string | null;
  source: "manual" | "historical_habit" | "strava";
};

const SPORT_LABEL: Record<SportType, string> = {
  football: "Fútbol",
  cycling: "Ciclismo",
  running: "Correr",
  walking: "Caminata",
  swimming: "Natación",
  strength: "Entrenamiento de fuerza",
  other: "Otra actividad",
};

const SPORT_ICON: Record<SportType, LucideIcon> = {
  football: Goal,
  cycling: Bike,
  running: Footprints,
  walking: Footprints,
  swimming: Waves,
  strength: Dumbbell,
  other: Activity,
};

const SPORT_FILTERS: Array<{ value: SportType | "all"; label: string; Icon: LucideIcon }> = [
  { value: "all", label: "Todos · Historial", Icon: Activity },
  { value: "football", label: "Fútbol", Icon: Goal },
  { value: "cycling", label: "Ciclismo", Icon: Bike },
  { value: "running", label: "Correr", Icon: Footprints },
  { value: "walking", label: "Caminata", Icon: Footprints },
  { value: "swimming", label: "Natación", Icon: Waves },
  { value: "strength", label: "Fuerza", Icon: Dumbbell },
  { value: "other", label: "Otros", Icon: Activity },
];

type WatchActivity = { label: string; type: SportType };
const WATCH_ACTIVITIES: WatchActivity[] = [
  { label: "Fútbol", type: "football" }, { label: "Futsal", type: "football" },
  { label: "Fútbol sala", type: "football" }, { label: "Ciclismo", type: "cycling" },
  { label: "Ciclismo de ruta", type: "cycling" }, { label: "MTB", type: "cycling" },
  { label: "Gravel", type: "cycling" }, { label: "Ciclismo indoor", type: "cycling" },
  { label: "Spinning", type: "cycling" }, { label: "BMX", type: "cycling" },
  { label: "Bicicleta eléctrica", type: "cycling" }, { label: "Correr", type: "running" },
  { label: "Trail running", type: "running" }, { label: "Cinta de correr", type: "running" },
  { label: "Carrera en pista", type: "running" }, { label: "Intervalos", type: "running" },
  { label: "Caminata", type: "walking" }, { label: "Senderismo", type: "walking" },
  { label: "Marcha deportiva", type: "walking" }, { label: "Natación", type: "swimming" },
  { label: "Natación en piscina", type: "swimming" }, { label: "Aguas abiertas", type: "swimming" },
  { label: "Fuerza", type: "strength" }, { label: "Musculación", type: "strength" },
  { label: "Entrenamiento funcional", type: "strength" }, { label: "HIIT", type: "strength" },
  { label: "CrossFit", type: "strength" }, { label: "Yoga", type: "strength" },
  { label: "Pilates", type: "strength" }, { label: "Estiramientos", type: "strength" },
  { label: "Elíptica", type: "strength" }, { label: "Remo", type: "strength" },
  { label: "Escaladora", type: "strength" }, { label: "Entrenamiento en circuito", type: "strength" },
  { label: "Saltos de cuerda", type: "strength" }, { label: "Tenis", type: "other" },
  { label: "Pádel", type: "other" }, { label: "Bádminton", type: "other" },
  { label: "Squash", type: "other" }, { label: "Baloncesto", type: "other" },
  { label: "Voleibol", type: "other" }, { label: "Balonmano", type: "other" },
  { label: "Golf", type: "other" }, { label: "Boxeo", type: "other" },
  { label: "Artes marciales", type: "other" }, { label: "Baile", type: "other" },
  { label: "Patinaje", type: "other" }, { label: "Esquí", type: "other" },
  { label: "Snowboard", type: "other" }, { label: "Triatlón", type: "other" },
  { label: "Otro ejercicio", type: "other" },
];

function resolvedSportType(item: Pick<SportActivity, "sport_type" | "activity_name">): SportType {
  if (item.sport_type !== "other") return item.sport_type;
  const normalized = item.activity_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(futbol|football|soccer)\b/.test(normalized)) return "football";
  if (/\b(correr|carrera|running|run)\b/.test(normalized)) return "running";
  return "other";
}

function localDateLabel(value: string) {
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value + "T12:00:00"));
}

function integerOrNull(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

function decimalOrNull(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function SportActivitiesPanel() {
  const { user } = useAuth();
  const { date } = useGlobalDate();
  const queryClient = useQueryClient();
  const year = date.slice(0, 4);
  const [activityDate, setActivityDate] = useState(date);
  const [selectedYear, setSelectedYear] = useState<string>(date.slice(0, 4));
  const [selectedSport, setSelectedSport] = useState<SportType | "all">("all");
  const [activityTime, setActivityTime] = useState("");
  const [sportType, setSportType] = useState<SportType>("walking");
  const [activityName, setActivityName] = useState("Caminata");
  const [duration, setDuration] = useState("");
  const [distance, setDistance] = useState("");
  const [calories, setCalories] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => setActivityDate(date), [date]);
  useEffect(() => setSelectedYear(date.slice(0, 4)), [date]);

  const activitiesQuery = useQuery({
    queryKey: ["sport-activities", user?.id, "all-years"],
    queryFn: async () => {
      const { data, error } = await db.from("sport_activities")
        .select("id,activity_date,activity_time,sport_type,activity_name,duration_minutes,distance_km,calories_kcal,notes,source")
        .order("activity_date", { ascending: false })
        .order("activity_time", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SportActivity[];
    },
    enabled: Boolean(user?.id),
  });

  const saveActivity = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Inicia sesión para guardar la actividad.");
      if (!activityDate) throw new Error("Selecciona la fecha de la actividad.");
      if (!activityName.trim()) throw new Error("Escribe el nombre de la actividad.");
      const { error } = await db.from("sport_activities").insert({
        user_id: user.id,
        activity_date: activityDate,
        activity_time: activityTime || null,
        sport_type: sportType,
        activity_name: activityName.trim(),
        duration_minutes: integerOrNull(duration),
        distance_km: decimalOrNull(distance),
        calories_kcal: integerOrNull(calories),
        notes: notes.trim() || null,
        source: "manual",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setActivityName(SPORT_LABEL[sportType]);
      setActivityTime("");
      setDuration("");
      setDistance("");
      setCalories("");
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["sport-activities", user?.id] });
      void queryClient.invalidateQueries({ queryKey: ["lg", "life_events"] });
      toast.success("Actividad deportiva guardada en tu historial.");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "No se pudo guardar la actividad."),
  });

  const allActivities = activitiesQuery.data ?? [];
  const availableYears = Array.from(new Set(allActivities.map((item) => item.activity_date.slice(0, 4)))).sort((a, b) => b.localeCompare(a));
  const activities = allActivities.filter((item) => selectedYear === "all" || item.activity_date.startsWith(selectedYear));
  const effectiveSelectedSport = selectedSport === "all" || activities.some((item) => resolvedSportType(item) === selectedSport)
    ? selectedSport
    : "all";
  const visibleActivities = effectiveSelectedSport === "all"
    ? activities
    : activities.filter((item) => resolvedSportType(item) === effectiveSelectedSport);
  const walking = activities.filter((item) => resolvedSportType(item) === "walking");
  const cycling = activities.filter((item) => resolvedSportType(item) === "cycling");
  const walkingMinutes = walking.reduce((sum, item) => sum + (item.duration_minutes ?? 0), 0);
  const walksWithoutDuration = walking.filter((item) => item.duration_minutes == null).length;
  const cyclingKm = cycling.reduce((sum, item) => sum + (item.distance_km ?? 0), 0);
  const typeCounts = useMemo(() => ({
    swimming: activities.filter((item) => item.sport_type === "swimming").length,
    strength: activities.filter((item) => item.sport_type === "strength").length,
  }), [activities]);

  const chooseActivity = (activity: WatchActivity) => {
    setSportType(activity.type);
    setActivityName(activity.label);
  };
  const historyFilters = SPORT_FILTERS.filter(({ value }) =>
    value === "all" || activities.some((item) => resolvedSportType(item) === value),
  );

  return (
    <div className="space-y-4">
      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          <div>
            <h2 className="font-semibold">Deportes y actividad física</h2>
            <p className="text-xs text-muted-foreground">Registro manual disponible sin Strava ni otra suscripción.</p>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Actividades en {selectedYear === "all" ? "todos los años" : selectedYear}</p>
            <p className="text-2xl font-semibold tabular-nums">{activities.length}</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Minutos de caminata conocidos</p>
            <p className="text-2xl font-semibold tabular-nums">{walkingMinutes.toLocaleString("es-CO")}</p>
            <p className="text-[11px] text-muted-foreground">Meta anual: 250 min</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Distancia en ciclismo</p>
            <p className="text-2xl font-semibold tabular-nums">{cyclingKm.toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p>
            <p className="text-[11px] text-muted-foreground">Meta anual: 1.500 km</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Natación / funcional</p>
            <p className="text-2xl font-semibold tabular-nums">{typeCounts.swimming} / {typeCounts.strength}</p>
            <p className="text-[11px] text-muted-foreground">Sesiones registradas</p>
          </div>
        </div>
        <div className="rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
          {walksWithoutDuration > 0
            ? `${walksWithoutDuration} caminatas históricas no tenían duración en el archivo fuente; se conservan sin asignarles minutos.`
            : "Las cifras se calculan a partir de actividades registradas en POS."}
        </div>
      </section>


      <section className="glass space-y-3 rounded-2xl p-4">
        <div>
          <h3 className="font-semibold">Registrar actividad</h3>
          <p className="text-xs text-muted-foreground">Usa la fecha seleccionada en Vida o elige otra. Distancia, duración y calorías son opcionales.</p>
        </div>
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => { event.preventDefault(); saveActivity.mutate(); }}>
          <div className="space-y-2 sm:col-span-2 lg:col-span-4">
            <Label>Actividad · desliza para ver más ejercicios</Label>
            <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-2" role="group" aria-label="Selecciona un ejercicio">
              {WATCH_ACTIVITIES.map((activity) => {
                const Icon = SPORT_ICON[activity.type];
                const selected = activityName === activity.label;
                return (
                  <button
                    key={activity.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseActivity(activity)}
                    className={`flex min-h-10 shrink-0 snap-start items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition hover:border-primary ${selected ? "border-primary bg-primary/10 text-foreground" : "border-border bg-background/60 text-muted-foreground"}`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {activity.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-date">Fecha</Label>
            <Input id="sport-date" type="date" value={activityDate} onChange={(event) => setActivityDate(event.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-name">Nombre</Label>
            <Input id="sport-name" value={activityName} onChange={(event) => setActivityName(event.target.value)} maxLength={160} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-time">Hora (opcional)</Label>
            <Input id="sport-time" type="time" value={activityTime} onChange={(event) => setActivityTime(event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-duration">Duración (minutos)</Label>
            <Input id="sport-duration" type="number" min="0" step="1" inputMode="numeric" value={duration} onChange={(event) => setDuration(event.target.value)} placeholder="Ej. 30" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-distance">Distancia (km)</Label>
            <Input id="sport-distance" type="number" min="0" step="0.01" inputMode="decimal" value={distance} onChange={(event) => setDistance(event.target.value)} placeholder="Ej. 4.5" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-calories">Calorías (opcional)</Label>
            <Input id="sport-calories" type="number" min="0" step="1" inputMode="numeric" value={calories} onChange={(event) => setCalories(event.target.value)} placeholder="kcal" />
          </div>
          <div className="space-y-1 sm:col-span-2 lg:col-span-4">
            <Label htmlFor="sport-notes">Notas (opcional)</Label>
            <Input id="sport-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ruta, sensaciones, compañía…" />
          </div>
          <div className="sm:col-span-2 lg:col-span-4">
            <Button type="submit" disabled={saveActivity.isPending}>
              <Plus className="mr-1.5 h-4 w-4" />
              {saveActivity.isPending ? "Guardando…" : "Guardar actividad"}
            </Button>
          </div>
        </form>
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">{selectedSport === "all" ? "Historial deportivo" : `Historial · ${SPORT_LABEL[selectedSport].toLowerCase()}`}</h3>
            <p className="text-xs text-muted-foreground">{activities.length} registros en {selectedYear === "all" ? "todos los años" : selectedYear} · {visibleActivities.length} mostrados</p>
          </div>
          <select
            aria-label="Filtrar historial por año"
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            value={selectedYear}
            onChange={(event) => setSelectedYear(event.target.value)}
          >
            <option value={year}>{year}</option>
            {availableYears.filter((value) => value !== year).map((value) => <option key={value} value={value}>{value}</option>)}
            <option value="all">Todos los años</option>
          </select>
        </div>

        {activitiesQuery.isLoading && (
          <p className="text-sm text-muted-foreground">Cargando historial…</p>
        )}
        {activitiesQuery.isError && (
          <ErrorState message={activitiesQuery.error instanceof Error ? activitiesQuery.error.message : "No se pudo cargar el historial deportivo."} />
        )}
        {!activitiesQuery.isLoading && !activitiesQuery.isError && (
          <div className="space-y-3">
            <div className="flex snap-x gap-2 overflow-x-auto pb-2">
              {historyFilters.map(({ value, label, Icon }) => {
                const count = value === "all" ? activities.length : activities.filter((item) => resolvedSportType(item) === value).length;
                const selected = effectiveSelectedSport === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedSport(value)}
                    className={`flex min-w-[155px] shrink-0 snap-start items-center gap-2 rounded-xl border p-3 text-left transition hover:border-primary ${selected ? "border-primary bg-primary/10" : "bg-background/50"}`}
                  >
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold">{label}</span>
                      <span className="text-[11px] tabular-nums text-muted-foreground">{count} {count === 1 ? "registro" : "registros"}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {visibleActivities.length === 0 && (
              <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                {activities.length === 0
                  ? "Todavía no hay actividades en este periodo."
                  : `Todavía no hay registros de ${SPORT_LABEL[effectiveSelectedSport as SportType].toLowerCase()} en este periodo.`}
              </p>
            )}

            {visibleActivities.length > 0 && (
              <div className="max-h-[34rem] space-y-2 overflow-y-auto pr-1">
                {visibleActivities.map((item) => {
                  const activitySport = resolvedSportType(item);
                  const Icon = SPORT_ICON[activitySport];
                  const detail = [
                    item.duration_minutes == null ? null : `${item.duration_minutes} min`,
                    item.distance_km == null ? null : `${Number(item.distance_km).toLocaleString("es-CO")} km`,
                    item.calories_kcal == null ? null : `${item.calories_kcal} kcal`,
                  ].filter(Boolean).join(" · ");
                  return (
                    <article key={item.id} className="flex items-start gap-3 rounded-xl border p-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{item.activity_name}</p>
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{SPORT_LABEL[activitySport]}</span>
                          <span className="rounded-full border px-2 py-0.5 text-[10px] text-muted-foreground">
                            {item.source === "historical_habit" ? "Historial importado" : item.source === "strava" ? "Strava" : "Manual"}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {localDateLabel(item.activity_date)}
                          {item.activity_time ? ` · ${item.activity_time.slice(0, 5)}` : ""}
                          {detail ? ` · ${detail}` : " · Duración/distancia no disponibles en la fuente"}
                        </p>
                        {item.notes && <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
