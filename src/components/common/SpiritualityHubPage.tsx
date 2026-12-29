import { useMemo, useState } from "react";
import { BookOpen, Church, HandHeart, Heart, Plus, ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader";
import { BibleReadingPanel } from "@/components/learning/BibleReadingPanel";
import { useLGList, useLGMutations } from "@/hooks/use-life-graph";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalDate } from "@/hooks/use-global-date";

type SpiritualEntry = {
  id: string;
  entry_date: string;
  kind: string;
  title: string | null;
  content: string | null;
  scripture_reference?: string | null;
  prayer_answered?: boolean | null;
  legacy_completed?: boolean | null;
  legacy_source_log_id?: string | null;
  minutes?: number | null;
  fasting?: boolean | null;
  prophecy?: boolean | null;
  answered_note?: string | null;
};

const KIND_LABELS: Record<string, string> = {
  prayer: "Oración",
  church: "Asistencia al culto",
  service: "Servicio",
  reflection: "Reflexión",
  gratitude: "Gratitud",
  reading: "Lectura bíblica",
  prophecy: "Profecía",
  fasting: "Ayuno",
};

export function SpiritualityHubPage() {
  const { user } = useAuth();
  const { date } = useGlobalDate();
  const entries = useLGList("spiritual_entries", "entry_date");
  const mutations = useLGMutations("spiritual_entries");
  const books = useLGList("learning_items");
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [noteKind, setNoteKind] = useState("reflection");
  const [minutes, setMinutes] = useState("");
  const [prayerAnswered, setPrayerAnswered] = useState(false);
  const [answeredNote, setAnsweredNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const bible = (books.data ?? []).find((item: any) =>
    item.kind === "book" && ["la biblia", "biblia"].includes(String(item.title ?? "").trim().toLowerCase())
  );
  const rows = (entries.data ?? []) as SpiritualEntry[];
  const grouped = useMemo(() => {
    const groups = new Map<string, SpiritualEntry[]>();
    for (const item of rows) {
      const list = groups.get(item.entry_date) ?? [];
      list.push(item);
      groups.set(item.entry_date, list);
    }
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [rows]);

  const save = async (
    kind: string,
    title: string,
    content: string | null = null,
    scripture_reference: string | null = null,
    options: { minutes?: number | null; prayer_answered?: boolean | null; answered_note?: string | null } = {},
  ) => {
    if (!user?.id) return;
    try {
      await mutations.create.mutateAsync({
        user_id: user.id,
        entry_date: date,
        kind,
        title,
        content,
        scripture_reference,
        minutes: options.minutes ?? null,
        prayer_answered: kind === "prayer" ? options.prayer_answered ?? false : null,
        answered_note: kind === "prayer" ? options.answered_note ?? null : null,
        fasting: kind === "fasting",
        prophecy: kind === "prophecy",
      });
      toast.success(kind === "prayer" ? "Oración registrada." : kind === "church" ? "Asistencia registrada." : "Registro guardado.");
      setNote("");
      setReference("");
      setMinutes("");
      setPrayerAnswered(false);
      setAnsweredNote("");
      setShowNote(false);
    } catch {
      // El hook muestra el error de guardado.
    }
  };

  const selectedYear = date.slice(0, 4);
  const yearRows = rows.filter((row) => row.entry_date.slice(0, 4) === selectedYear);
  const currentCount = (kind: string) => yearRows.filter((row) => row.kind === kind).length;
  const removeEntry = async (entry: SpiritualEntry) => {
    if (!window.confirm("¿Eliminar este registro espiritual del " + entry.entry_date + "?")) return;
    try {
      await mutations.remove.mutateAsync(entry.id);
      toast.success("Registro eliminado.");
    } catch {
      // El hook muestra el error de eliminación.
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-4 pb-24">
      <GlobalDateHeader />
      <header className="flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Church className="h-5 w-5" /></div>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">Espiritualidad</h1>
          <p className="text-sm text-muted-foreground">Un espacio para registrar tu vida espiritual y continuar tus lecturas.</p>
        </div>
      </header>

      <section className="grid grid-cols-3 gap-2">
        <article className="glass flex items-center gap-2 rounded-xl p-3">
          <Heart className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0"><p className="text-xl font-semibold tabular-nums">{currentCount("prayer")}</p><p className="text-xs text-muted-foreground">Oraciones · {selectedYear}</p></div>
        </article>
        <article className="glass flex items-center gap-2 rounded-xl p-3">
          <Church className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0"><p className="text-xl font-semibold tabular-nums">{currentCount("church")}</p><p className="text-xs text-muted-foreground">Cultos · {selectedYear}</p></div>
        </article>
        <article className="glass flex items-center gap-2 rounded-xl p-3">
          <HandHeart className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0"><p className="text-xl font-semibold tabular-nums">{currentCount("service")}</p><p className="text-xs text-muted-foreground">Servicio · {selectedYear}</p></div>
        </article>
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Hoy · {date}</h2>
          <span className="text-xs text-muted-foreground">Registro rápido</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button className="justify-start gap-2" onClick={() => void save("prayer", "Oración")} disabled={mutations.create.isPending}><Heart className="h-4 w-4" /> Oré</Button>
          <Button variant="outline" className="justify-start gap-2" onClick={() => void save("church", "Asistencia al culto")} disabled={mutations.create.isPending}><Church className="h-4 w-4" /> Asistí al culto</Button>
          <Button variant="outline" className="justify-start gap-2" onClick={() => void save("service", "Servicio")} disabled={mutations.create.isPending}><HandHeart className="h-4 w-4" /> Serví</Button>
        </div>
        <Button variant="ghost" size="sm" className="px-1" onClick={() => setShowNote((value) => !value)}><Plus className="mr-1 h-4 w-4" /> Otro registro espiritual</Button>
        {showNote && <div className="space-y-2 rounded-xl border p-3">
          <label className="block space-y-1 text-xs text-muted-foreground">Tipo de registro
            <select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={noteKind} onChange={(event) => setNoteKind(event.target.value)}>
              <option value="prayer">Oración</option>
              <option value="church">Asistencia al culto</option>
              <option value="service">Servicio</option>
              <option value="reflection">Reflexión</option>
              <option value="gratitude">Gratitud</option>
              <option value="reading">Lectura bíblica</option>
              <option value="prophecy">Profecía</option>
              <option value="fasting">Ayuno</option>
            </select>
          </label>
          <Input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Referencia bíblica (opcional)" />
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} className="w-full rounded-md border bg-background p-3 text-sm" placeholder="Escribe una nota o reflexión (opcional)" />
          <label className="block space-y-1 text-xs text-muted-foreground">Duración en minutos (opcional)
            <Input type="number" min="1" max="1440" value={minutes} onChange={(event) => setMinutes(event.target.value)} placeholder="Ej. 30" />
          </label>
          {noteKind === "prayer" && <div className="space-y-2 rounded-lg bg-muted/40 p-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={prayerAnswered} onChange={(event) => setPrayerAnswered(event.target.checked)} /> Oración respondida</label>
            {prayerAnswered && <Input value={answeredNote} onChange={(event) => setAnsweredNote(event.target.value)} placeholder="¿Cómo fue respondida? (opcional)" />}
          </div>}
          <Button size="sm" disabled={mutations.create.isPending || (minutes.trim() !== "" && (!Number.isInteger(Number(minutes)) || Number(minutes) < 1 || Number(minutes) > 1440))} onClick={() => {
            const duration = minutes.trim() ? Number(minutes) : null;
            void save(noteKind, KIND_LABELS[noteKind] ?? "Registro", note.trim() || null, reference.trim() || null, {
              minutes: duration,
              prayer_answered: noteKind === "prayer" ? prayerAnswered : null,
              answered_note: answeredNote.trim() || null,
            });
          }}>Guardar registro</Button>
        </div>}
      </section>

      <section className="glass space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Biblia</h2><p className="text-xs text-muted-foreground">Tu lectura y progreso.</p></div></div>
        {books.isLoading ? <p className="text-sm text-muted-foreground">Cargando…</p> : bible ? <BibleReadingPanel learningItemId={bible.id} /> : <p className="text-sm text-muted-foreground">No encontramos «La Biblia» en tu biblioteca. Puedes agregarla desde Aprendizaje.</p>}
        <a href="/biblia" className="inline-flex text-xs text-primary underline underline-offset-4">Abrir plan completo</a>
      </section>

      <section className="space-y-3">
        <Button type="button" variant="outline" className="w-full justify-between rounded-xl" onClick={() => setShowHistory((value) => !value)} aria-expanded={showHistory}>
          <span className="font-medium">Historial espiritual · {rows.length}</span>
          {showHistory ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
        {showHistory && <>
          {entries.isLoading && <p className="text-sm text-muted-foreground">Cargando historial…</p>}
          {entries.isError && <p className="text-sm text-destructive">No se pudo cargar el historial espiritual.</p>}
          {!entries.isLoading && grouped.length === 0 && <p className="rounded-xl border p-4 text-sm text-muted-foreground">Aún no hay registros.</p>}
          {grouped.map(([day, items]) => <article key={day} className="glass space-y-2 rounded-xl p-3">
            <h3 className="text-sm font-semibold">{day}</h3>
            {items.map((item) => {
              const legacy = Boolean(item.legacy_source_log_id);
              return <div key={item.id} className="flex items-start gap-3 rounded-lg border border-border/60 p-3">
                <span className="mt-0.5 text-lg" aria-hidden>{item.kind === "prayer" ? "🙏" : item.kind === "church" ? "⛪" : item.kind === "service" ? "🤲" : "📖"}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{item.title || KIND_LABELS[item.kind] || item.kind}</p>
                  {item.scripture_reference && <p className="text-xs text-muted-foreground">{item.scripture_reference}</p>}
                  {item.content && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{item.content.replace(/\\n/g, "\n").replace(/\\r/g, "\r")}</p>}
                  {typeof item.minutes === "number" && item.minutes > 0 && <p className="mt-1 text-xs text-muted-foreground">{item.minutes} min</p>}
                  {item.fasting && <p className="mt-1 text-xs text-muted-foreground">Ayuno</p>}
                  {item.prophecy && <p className="mt-1 text-xs text-muted-foreground">Profecía</p>}
                  {legacy && <p className="mt-1 text-xs text-muted-foreground">Registro histórico · {item.legacy_completed ? "Completado" : "Sin marcar"}</p>}
                  {item.kind === "prayer" && item.prayer_answered === true && <p className="mt-1 text-xs text-muted-foreground">Oración respondida{item.answered_note ? ": " + item.answered_note : ""}</p>}
                  {item.kind === "prayer" && item.prayer_answered === false && <p className="mt-1 text-xs text-muted-foreground">Aún no marcada como respondida</p>}
                </div>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Eliminar registro espiritual" title="Eliminar registro" disabled={mutations.remove.isPending} onClick={() => void removeEntry(item)}>
                  <Trash2 className="h-4 w-4 text-destructive"/>
                </Button>
              </div>;
            })}
          </article>)}
        </>}
      </section>

    </main>
  );
}
