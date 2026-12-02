import { useMemo, useState } from "react";
import { Activity, Bike, Footprints, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalDate } from "@/hooks/use-global-date";
import { usePersonalList, usePersonalMutations } from "@/hooks/use-personal-domains";

type PhysicalActivity = {
  id: string; user_id: string; activity_type: "walking" | "running" | "cycling" | "swimming" | "soccer" | "gym" | "hiking" | "other";
  title: string | null; occurred_on: string; duration_minutes: number; distance_km: number | null;
  calories_kcal: number | null; notes: string | null; source: string; created_at: string;
};
const TYPES = [
  ["walking", "Caminata", "🚶"], ["running", "Carrera", "🏃"], ["cycling", "Ciclismo", "🚴"],
  ["swimming", "Natación", "🏊"], ["soccer", "Fútbol", "⚽"], ["gym", "Gimnasio", "🏋️"],
  ["hiking", "Senderismo", "🥾"], ["other", "Otra", "🏅"],
] as const;
const blank = (date: string) => ({ activity_type: "walking" as PhysicalActivity["activity_type"], title: "", occurred_on: date, duration_minutes: "30", distance_km: "", calories_kcal: "", notes: "" });
export function PhysicalActivityPanel() {
  const { user } = useAuth();
  const { date } = useGlobalDate();
  const q = usePersonalList<PhysicalActivity>("physical_activities", "occurred_on");
  const m = usePersonalMutations("physical_activities");
  const [form, setForm] = useState(blank(date));
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const rows = useMemo(() => [...(q.data ?? [])].sort((a,b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at)), [q.data]);
  const totalMinutes = rows.filter(x => x.occurred_on.slice(0,4) === date.slice(0,4)).reduce((s,x) => s + Number(x.duration_minutes || 0), 0);
  const cyclingKm = rows.filter(x => x.occurred_on.slice(0,4) === date.slice(0,4) && x.activity_type === "cycling").reduce((s,x) => s + Number(x.distance_km || 0), 0);
  const walkingMinutes = rows.filter(x => x.occurred_on.slice(0,4) === date.slice(0,4) && x.activity_type === "walking").reduce((s,x) => s + Number(x.duration_minutes || 0), 0);
  const openNew = () => { setForm(blank(date)); setEditing(null); setShowForm(true); };
  const openEdit = (x: PhysicalActivity) => { setForm({ activity_type:x.activity_type, title:x.title ?? "", occurred_on:x.occurred_on, duration_minutes:String(x.duration_minutes), distance_km:x.distance_km == null ? "" : String(x.distance_km), calories_kcal:x.calories_kcal == null ? "" : String(x.calories_kcal), notes:x.notes ?? "" }); setEditing(x.id); setShowForm(true); };
  const save = async () => {
    if (!user?.id) { toast.error("Inicia sesión para registrar tu actividad."); return; }
    const duration = Number(form.duration_minutes), distance = form.distance_km.trim() ? Number(form.distance_km.replace(",", ".")) : null, calories = form.calories_kcal.trim() ? Number(form.calories_kcal) : null;
    if (!form.occurred_on || !Number.isInteger(duration) || duration < 1 || duration > 1440 || (distance != null && (!Number.isFinite(distance) || distance < 0)) || (calories != null && (!Number.isInteger(calories) || calories < 0))) { toast.error("Revisa la fecha, duración, distancia y calorías."); return; }
    const payload = { user_id:user.id, activity_type:form.activity_type, title:form.title.trim() || null, occurred_on:form.occurred_on, duration_minutes:duration, distance_km:distance, calories_kcal:calories, notes:form.notes.trim() || null, source:"manual" };
    try { if (editing) await m.update.mutateAsync({ id:editing, patch:payload }); else await m.create.mutateAsync(payload); setShowForm(false); setEditing(null); toast.success(editing ? "Actividad actualizada." : "Actividad registrada."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar la actividad."); }
  };
  const remove = async (id:string) => { if (!window.confirm("¿Eliminar esta actividad?")) return; try { await m.remove.mutateAsync(id); toast.success("Actividad eliminada."); } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo eliminar."); } };
  const label = (type:string) => TYPES.find(x=>x[0]===type)?.[1] ?? "Actividad";
  return <section className="space-y-4">
    <div className="grid grid-cols-3 gap-2">
      <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Minutos · {date.slice(0,4)}</p><p className="text-xl font-semibold tabular-nums">{totalMinutes}</p></div>
      <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Caminata</p><p className="text-xl font-semibold tabular-nums">{walkingMinutes} <span className="text-xs font-normal">min</span></p></div>
      <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Bicicleta</p><p className="text-xl font-semibold tabular-nums">{cyclingKm.toLocaleString("es-CO",{maximumFractionDigits:2})} <span className="text-xs font-normal">km</span></p></div>
    </div>
    <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold flex items-center gap-2"><Activity className="h-4 w-4"/> Registro de actividad</h2><p className="text-xs text-muted-foreground">Tus actividades manuales e importadas estarán reunidas aquí.</p></div><Button size="sm" onClick={openNew}><Plus className="mr-1 h-4 w-4"/> Registrar</Button></div>
    {showForm && <div className="glass space-y-3 rounded-xl p-3">
      <div className="flex items-center justify-between"><h3 className="font-medium">{editing ? "Editar actividad" : "Nueva actividad"}</h3><Button size="sm" variant="ghost" onClick={()=>setShowForm(false)}>Cancelar</Button></div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs text-muted-foreground col-span-2">Tipo<select className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.activity_type} onChange={e=>setForm({...form,activity_type:e.target.value as PhysicalActivity["activity_type"]})}>{TYPES.map(x=><option key={x[0]} value={x[0]}>{x[2]} {x[1]}</option>)}</select></label>
        <label className="text-xs text-muted-foreground col-span-2">Nombre (opcional)<Input className="mt-1" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="Ej. Caminata por el parque"/></label>
        <label className="text-xs text-muted-foreground">Fecha<Input className="mt-1" type="date" value={form.occurred_on} onChange={e=>setForm({...form,occurred_on:e.target.value})}/></label>
        <label className="text-xs text-muted-foreground">Duración (min)<Input className="mt-1" type="number" min="1" max="1440" value={form.duration_minutes} onChange={e=>setForm({...form,duration_minutes:e.target.value})}/></label>
        <label className="text-xs text-muted-foreground">Distancia (km)<Input className="mt-1" inputMode="decimal" value={form.distance_km} onChange={e=>setForm({...form,distance_km:e.target.value})} placeholder="Opcional"/></label>
        <label className="text-xs text-muted-foreground">Calorías (kcal)<Input className="mt-1" type="number" min="0" value={form.calories_kcal} onChange={e=>setForm({...form,calories_kcal:e.target.value})} placeholder="Opcional"/></label>
        <label className="text-xs text-muted-foreground col-span-2">Notas<textarea className="mt-1 min-h-16 w-full rounded-md border border-input bg-background p-2 text-sm" value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label>
      </div><Button className="w-full" disabled={m.create.isPending || m.update.isPending} onClick={()=>void save()}>Guardar actividad</Button>
    </div>}
    {q.isLoading ? <p className="text-sm text-muted-foreground">Cargando actividades…</p> : q.isError ? <p className="text-sm text-destructive">No se pudo cargar el historial de actividad.</p> : rows.length === 0 ? <div className="rounded-xl border border-dashed p-6 text-center"><Activity className="mx-auto mb-2 h-7 w-7 text-muted-foreground"/><p className="font-medium">Aún no hay actividades</p><p className="text-xs text-muted-foreground">Registra tu primera caminata, rodada o sesión de ejercicio.</p></div> : <div className="space-y-2">{rows.map(x=><article key={x.id} className="glass flex items-center justify-between gap-3 rounded-xl p-3"><div className="min-w-0"><p className="font-medium text-sm">{TYPES.find(t=>t[0]===x.activity_type)?.[2]} {x.title || label(x.activity_type)}</p><p className="text-xs text-muted-foreground">{x.occurred_on} · {x.duration_minutes} min{x.distance_km != null ? " · "+Number(x.distance_km).toLocaleString("es-CO")+" km" : ""} · {x.source === "manual" ? "Manual" : "Importada"}</p>{x.notes && <p className="mt-1 text-xs text-muted-foreground">{x.notes}</p>}</div><div className="flex shrink-0 gap-1"><Button size="icon" variant="ghost" aria-label="Editar actividad" onClick={()=>openEdit(x)}><Pencil className="h-4 w-4"/></Button><Button size="icon" variant="ghost" aria-label="Eliminar actividad" onClick={()=>void remove(x.id)}><Trash2 className="h-4 w-4"/></Button></div></article>)}</div>}
    <p className="text-[11px] text-muted-foreground">Fuente actual: registro manual. Conexiones externas (Strava, Health Connect/Samsung, Nike y Adidas) aún no están activadas.</p>
  </section>;
}
