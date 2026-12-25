import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bike, Footprints, Plus, Waves } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/common/States";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalDate } from "@/hooks/use-global-date";
import { StravaActivityPanel } from "@/components/integrations/StravaActivityPanel";

const db = supabase as any;

type SportType = "walking" | "cycling" | "swimming" | "strength" | "other";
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
  walking: "Caminata",
  cycling: "Bicicleta",
  swimming: "Natación",
  strength: "Ejercicio funcional",
  other: "Otra actividad",
};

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
  const [activityTime, setActivityTime] = useState("");
  const [sportType, setSportType] = useState<SportType>("walking");
  const [activityName, setActivityName] = useState("Caminata");
  const [duration, setDuration] = useState("");
  const [distance, setDistance] = useState("");
  const [calories, setCalories] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => setActivityDate(date), [date]);

  const activitiesQuery = useQuery({
    queryKey: ["sport-activities", user?.id, year],
    queryFn: async () => {
      const { data, error } = await db.from("sport_activities")
        .select("id,activity_date,activity_time,sport_type,activity_name,duration_minutes,distance_km,calories_kcal,notes,source")
        .gte("activity_date", `${year}-01-01`)
        .lte("activity_date", `${year}-12-31`)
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

  const activities = activitiesQuery.data ?? [];
  const walking = activities.filter((item) => item.sport_type === "walking");
  const cycling = activities.filter((item) => item.sport_type === "cycling");
  const walkingMinutes = walking.reduce((sum, item) => sum + (item.duration_minutes ?? 0), 0);
  const walksWithoutDuration = walking.filter((item) => item.duration_minutes == null).length;
  const cyclingKm = cycling.reduce((sum, item) => sum + (item.distance_km ?? 0), 0);
  const typeCounts = useMemo(() => ({
    swimming: activities.filter((item) => item.sport_type === "swimming").length,
    strength: activities.filter((item) => item.sport_type === "strength").length,
  }), [activities]);

  const chooseSport = (value: SportType) => {
    setSportType(value);
    setActivityName(SPORT_LABEL[value]);
  };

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
            <p className="text-xs text-muted-foreground">Actividades en {year}</p>
            <p className="text-2xl font-semibold tabular-nums">{activities.length}</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Minutos de caminata conocidos</p>
            <p className="text-2xl font-semibold tabular-nums">{walkingMinutes.toLocaleString("es-CO")}</p>
            <p className="text-[11px] text-muted-foreground">Meta anual: 250 min</p>
          </div>
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">Distancia en bicicleta</p>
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

      <StravaActivityPanel year={year} />

      <section className="glass space-y-3 rounded-2xl p-4">
        <div>
          <h3 className="font-semibold">Registrar actividad</h3>
          <p className="text-xs text-muted-foreground">Usa la fecha seleccionada en Vida o elige otra. Distancia, duración y calorías son opcionales.</p>
        </div>
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => { event.preventDefault(); saveActivity.mutate(); }}>
          <div className="space-y-1">
            <Label htmlFor="sport-date">Fecha</Label>
            <Input id="sport-date" type="date" value={activityDate} onChange={(event) => setActivityDate(event.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sport-type">Actividad</Label>
            <select id="sport-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={sportType} onChange={(event) => chooseSport(event.target.value as SportType)}>
              <option value="walking">Caminata</option>
              <option value="cycling">Bicicleta</option>
              <option value="swimming">Natación</option>
              <option value="strength">Ejercicio funcional</option>
              <option value="other">Otra actividad</option>
            </select>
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
          <h3 className="font-semibold">Historial de {year}</h3>
          <span className="text-xs text-muted-foreground">{activities.length} registros</span>
        </div>
        {activitiesQuery.isLoading ? <p className="text-sm text-muted-foreground">Cargando historial…</p>
          : activitiesQuery.isError ? <ErrorState message={activitiesQuery.error instanceof Error ? activitiesQuery.error.message : "No se pudo cargar el historial deportivo."} />
          : activities.length === 0 ? <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Todavía no hay actividades para este año.</p>
          : <div className="max-h-[34rem] space-y-2 overflow-y-auto pr-1">
            {activities.map((item) => {
              const Icon = item.sport_type === "walking" ? Footprints : item.sport_type === "cycling" ? Bike : item.sport_type === "swimming" ? Waves : Activity;
              const detail = [
                item.duration_minutes == null ? null : `${item.duration_minutes} min`,
                item.distance_km == null ? null : `${Number(item.distance_km).toLocaleString("es-CO")} km`,
                item.calories_kcal == null ? null : `${item.calories_kcal} kcal`,
              ].filter(Boolean).join(" · ");
              return (
                <article key={item.id} className="flex items-start gap-3 rounded-xl border p-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{item.activity_name}</p>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{SPORT_LABEL[item.sport_type]}</span>
                      <span className="rounded-full border px-2 py-0.5 text-[10px] text-muted-foreground">{item.source === "historical_habit" ? "Historial importado" : item.source === "strava" ? "Strava" : "Manual"}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{localDateLabel(item.activity_date)}{item.activity_time ? ` · ${item.activity_time.slice(0,5)}` : ""}{detail ? ` · ${detail}` : " · Duración/distancia no disponibles en la fuente"}</p>
                    {item.notes && <p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>}
                  </div>
                </article>
              );
            })}
          </div>}
      </section>
    </div>
  );
}
