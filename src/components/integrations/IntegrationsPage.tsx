import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Cloud,
  ExternalLink,
  Gamepad2,
  HeartPulse,
  Link2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Watch,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

type StravaStatus = {
  configured: boolean;
  connected: boolean;
  athleteName?: string | null;
  lastSyncedAt?: string | null;
  needsMigration?: boolean;
  nextPage?: number;
  summary?: { activities?: number; rideKm?: number; walkMinutes?: number };
};

type SteamStatus = {
  steamId: string;
  accountLabel: string;
  game_count: number;
  total_playtime_minutes: number;
  games: Array<{ appid: number; name: string; playtime_forever: number }>;
  fetched_at: string;
};

async function readApi(response: Response) {
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) throw new Error(String(body.error || "No se pudo completar la operación."));
  return body;
}

function statusPill(label: string, tone: "good" | "muted" | "warning" = "muted") {
  const styles = tone === "good"
    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
    : tone === "warning"
      ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "bg-muted text-muted-foreground";
  return <span className={"rounded-full px-2.5 py-1 text-xs font-medium " + styles}>{label}</span>;
}

export function IntegrationsPage() {
  const { session } = useAuth();
  const token = session?.access_token;
  const userId = session?.user?.id;
  const queryClient = useQueryClient();
  const [strava, setStrava] = useState<StravaStatus | null>(null);
  const [steam, setSteam] = useState<SteamStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [steamLoading, setSteamLoading] = useState(true);
  const [steamBusy, setSteamBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [steamError, setSteamError] = useState("");
  const [notice, setNotice] = useState("");

  const api = useCallback(async (path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: Record<string, unknown>) => {
    if (!token) throw new Error("Inicia sesión de nuevo para administrar tus conexiones.");
    const response = await fetch(path, {
      method,
      headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return readApi(response);
  }, [token]);

  const loadStatus = useCallback(async () => {
    if (!token) { setLoading(false); return; }
    setError("");
    try {
      setStrava(await api("/api/strava/status") as StravaStatus);
    } catch {
      setError("No se pudo consultar el estado de Strava. Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  const loadSteam = useCallback(async (announce = false) => {
    if (!token || !userId) { setSteamLoading(false); return; }
    setSteamLoading(true);
    setSteamError("");
    try {
      const result = await api("/api/steam/library") as SteamStatus;
      setSteam(result);
      queryClient.setQueryData(["steam", "library", userId], result);
      if (announce) {
        setNotice("Steam respondió correctamente. Al abrir Ocio, POS aplicará los datos recibidos a tu biblioteca y actualizará los tiempos oficiales.");
      }
    } catch {
      setSteam(null);
      setSteamError("No pudimos leer tu biblioteca. Comprueba que los detalles de juegos estén visibles en Steam y vuelve a intentarlo.");
    } finally {
      setSteamLoading(false);
      setSteamBusy(false);
    }
  }, [api, queryClient, token, userId]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => { void loadSteam(); }, [loadSteam]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (result === "connected") setNotice("Strava quedó conectado. Ya puedes importar tus actividades.");
    else if (result === "denied") setError("No concediste el permiso para leer tus actividades de Strava.");
    else if (result === "error") setError("No se pudo completar la conexión con Strava. Vuelve a intentarlo.");
    if (result) {
      params.delete("strava");
      window.history.replaceState({}, "", window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash);
    }
  }, []);

  const connectStrava = async () => {
    setBusy(true); setError("");
    try {
      const result = await api("/api/strava/connect", "POST");
      if (typeof result.authorizationUrl !== "string") throw new Error("No se pudo iniciar la autorización.");
      window.location.assign(result.authorizationUrl);
    } catch {
      setError("La conexión con Strava aún no está disponible. Inténtalo de nuevo más tarde.");
      setBusy(false);
    }
  };

  const syncStrava = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api("/api/strava/sync", "POST", { year: "all", force: true });
      setStrava((current) => current ? { ...current, connected: true, summary: result.summary, nextPage: result.nextPage, lastSyncedAt: result.summary?.lastSyncedAt || new Date().toISOString() } : current);
      setNotice((result.imported ?? 0) + " actividades procesadas y actualizadas en Deportes." + (result.continuationRequired ? " Puedes continuar para importar el siguiente grupo de actividades." : " El historial disponible quedó sincronizado."));
    } catch {
      setError("No se pudo importar el historial de Strava. Inténtalo de nuevo.");
    } finally { setBusy(false); }
  };

  const disconnectStrava = async () => {
    setBusy(true); setError("");
    try {
      await api("/api/strava/disconnect", "DELETE");
      setStrava((current) => current ? { ...current, connected: false, athleteName: null, lastSyncedAt: null } : current);
      setNotice("Strava se desconectó. Las actividades que ya se importaron se conservaron en Deportes.");
    } catch {
      setError("No se pudo desconectar Strava. Inténtalo de nuevo.");
    } finally { setBusy(false); }
  };

  const formatDate = (value?: string | null) => value
    ? new Date(value).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })
    : "Aún no sincronizado";

  const stravaStatusLabel = loading ? "Consultando…" : strava?.connected
    ? "Conectado"
    : strava?.needsMigration
      ? "En preparación"
      : strava?.configured
        ? "Sin conectar"
        : "Aún no disponible";

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20">
      <header className="space-y-1">
        <div className="flex items-center gap-2"><Link2 className="h-5 w-5 text-primary" /><h1 className="text-xl font-semibold">Integraciones</h1></div>
        <p className="text-sm text-muted-foreground">Este es el único lugar para revisar y administrar las conexiones externas. Algunas aplicaciones requieren que autorices tu cuenta; otras consultan información pública. Los datos se muestran en el módulo de POS donde los necesitas.</p>
        <p className="text-xs text-muted-foreground">POS solo solicita los permisos necesarios para leer los datos que elijas compartir. No publica cambios en tus cuentas externas.</p>
      </header>

      {notice && <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Gamepad2 className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Ocio y videojuegos</h2><p className="text-xs text-muted-foreground">Bibliotecas, horas de juego, logros y estadísticas.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#66c0f4]"><Gamepad2 className="h-6 w-6" /></span>
              <div><h3 className="font-semibold">Steam</h3><p className="text-xs text-muted-foreground">Steam Web API · consulta de biblioteca y progreso</p></div>
            </div>
            {steamLoading ? statusPill("Comprobando…") : steam ? statusPill("Fuente disponible", "good") : statusPill("No se pudo comprobar", "warning")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Consulta los juegos de tu perfil, las horas registradas, la última actividad y los logros que Steam permite mostrar.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Ocio → Videojuegos. Steam es la fuente principal de las horas; tus notas, objetivos y sesiones complementarias permanecen en POS. También puedes agregar juegos seleccionados de una biblioteca familiar desde Ocio. No necesitas compartir tu contraseña: el perfil y los detalles de juegos deben estar visibles para poder consultarlos.</p></div>
          </div>
          {steam && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Juegos recibidos</p><p className="text-lg font-semibold tabular-nums">{Number(steam.game_count || steam.games?.length || 0).toLocaleString("es-CO")}</p></div>
            <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Horas en Steam</p><p className="text-lg font-semibold tabular-nums">{(Math.max(0, Number(steam.total_playtime_minutes) || 0) / 60).toLocaleString("es-CO", { maximumFractionDigits: 1 })} h</p></div>
            <div className="col-span-2 rounded-xl border p-3 sm:col-span-1"><p className="text-xs text-muted-foreground">Última consulta</p><p className="mt-1 text-sm font-medium">{formatDate(steam.fetched_at)}</p></div>
          </div>}
          {steamError && <p className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-sm text-muted-foreground">{steamError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setSteamBusy(true); void loadSteam(true); }} disabled={steamLoading || steamBusy}>
              <RefreshCw className={"mr-1.5 h-4 w-4 " + (steamLoading || steamBusy ? "animate-spin" : "")} />{steamLoading || steamBusy ? "Consultando…" : "Actualizar biblioteca"}
            </Button>
            <a href="https://steamcommunity.com/profiles/76561199548249989/" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm">Ver perfil de Steam <ExternalLink className="h-3.5 w-3.5" /></a>
            <a href="/ocio" className="inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm">Abrir Ocio <ExternalLink className="h-3.5 w-3.5" /></a>
          </div>
          <p className="text-xs text-muted-foreground">No escribas ni compartas tu contraseña de Steam en POS. Para consultar tu biblioteca, Steam debe permitir que se vean los detalles de tus juegos.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-6 w-6" /></span>
              <div><h3 className="font-semibold">Chess.com</h3><p className="text-xs text-muted-foreground">API pública de perfiles y partidas</p></div>
            </div>
            {statusPill("Fuente pública", "good")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Consulta el perfil público de ajedrez, las clasificaciones por modalidad, las estadísticas y las partidas recientes.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Ocio → Ajedrez. No requiere que compartas tu contraseña: utiliza la información que Chess.com hace pública en el perfil.</p></div>
          </div>
          <a href="/ocio" className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-4">Abrir Ajedrez en Ocio <ExternalLink className="h-3.5 w-3.5" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Deporte y actividad física</h2><p className="text-xs text-muted-foreground">Entrenamientos, recorridos, distancias, ritmos y métricas deportivas.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">Strava</h3><p className="text-xs text-muted-foreground">Strava API · autorización de lectura</p></div></div>
            {strava?.connected ? statusPill(stravaStatusLabel, "good") : statusPill(stravaStatusLabel, strava?.needsMigration ? "warning" : "muted")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Importa tus entrenamientos de carrera, ciclismo, caminata y otros deportes, con su fecha, duración, distancia y demás datos disponibles.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, dentro de tu historial de actividades. POS no publica ni modifica entrenamientos en Strava.</p></div>
          </div>
          {loading && <p className="text-sm text-muted-foreground">Consultando la conexión…</p>}
          {!loading && strava?.needsMigration && <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">La conexión de Strava está en preparación. Todavía no puedes autorizar tu cuenta desde POS.</p>}
          {!loading && strava && !strava.configured && <p className="text-sm text-muted-foreground">Strava todavía no está habilitado para conectarse con POS. No necesitas hacer ningún cambio en tu cuenta.</p>}
          {strava?.connected && <div className="space-y-3">
            <p className="text-sm">Cuenta conectada: <strong>{strava.athleteName || "tu cuenta de Strava"}</strong></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Actividades este año</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.activities ?? 0).toLocaleString("es-CO")}</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Bicicleta</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.rideKm ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Caminata</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.walkMinutes ?? 0).toLocaleString("es-CO")} min</p></div>
            </div>
            <p className="text-xs text-muted-foreground">Última sincronización: {formatDate(strava.lastSyncedAt)}</p>
          </div>}
          <div className="flex flex-wrap gap-2">
            {strava?.connected ? <>
              <Button size="sm" onClick={() => void syncStrava()} disabled={busy}><RefreshCw className={"mr-1.5 h-4 w-4 " + (busy ? "animate-spin" : "")} />{busy ? "Sincronizando…" : strava.nextPage && strava.nextPage > 1 ? "Continuar historial" : "Sincronizar actividades"}</Button>
              <Button size="sm" variant="outline" onClick={() => { if (window.confirm("¿Desconectar Strava? Las actividades ya importadas permanecerán en Deportes.")) void disconnectStrava(); }} disabled={busy}>Desconectar</Button>
            </> : <Button size="sm" onClick={() => void connectStrava()} disabled={busy || loading || !strava?.configured || Boolean(strava?.needsMigration)}><ExternalLink className="mr-1.5 h-4 w-4" />{strava?.configured && !strava?.needsMigration ? "Conectar Strava" : "Conexión no disponible"}</Button>}
            <Button size="sm" variant="ghost" onClick={() => void loadStatus()} disabled={loading || busy}><RefreshCw className="mr-1.5 h-4 w-4" />Actualizar estado</Button>
          </div>
          <p className="text-xs text-muted-foreground">Al conectar, puedes autorizar solo la lectura de tus actividades. Al desconectar, POS conserva el historial que ya importaste.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-500/10 text-slate-500"><Watch className="h-6 w-6" /></span><div><h3 className="font-semibold">Garmin Connect</h3><p className="text-xs text-muted-foreground">Garmin Activity API y Health API</p></div></div>{statusPill("Aún no disponible")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Comparte actividades deportivas y, según el dispositivo y los permisos, métricas como pasos, frecuencia cardíaca, sueño y calorías.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">Los entrenamientos se mostrarían en Deportes y las métricas de bienestar en Salud.</p></div></div>
          <p className="text-sm text-muted-foreground">Garmin Connect puede compartir datos seleccionados —como pasos, distancia, frecuencia cardíaca y sueño— con Health Connect en Android 14 o superior. Es una transferencia en un solo sentido. Para consultar más detalles de actividades también existe su API para desarrolladores; POS aún no está conectado por ninguna de estas vías.</p>
          <a href="https://developer.garmin.com/gc-developer-program/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Conocer el programa de Garmin <ExternalLink className="h-3 w-3" /></a>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-rose-500/10 text-rose-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">Nike Run Club</h3><p className="text-xs text-muted-foreground">Registro de carreras y recorridos</p></div></div>{statusPill("Sin conexión en POS")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Registra tus carreras, distancia, duración, ritmo y recorridos GPS desde la aplicación de Nike.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, junto a las actividades de otras plataformas.</p></div></div>
          <p className="text-sm text-muted-foreground">En Android, Nike Run Club indica que puede sincronizar entrenamientos y frecuencia cardíaca con Google Fit. Google Fit, a su vez, puede compartir datos compatibles con Health Connect. POS aún no importa estas sesiones; la idea es recibirlas mediante la conexión común cuando esté habilitada. No necesitas compartir tu contraseña de Nike.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-500/10 text-blue-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">adidas Running</h3><p className="text-xs text-muted-foreground">Historial deportivo de adidas / Runtastic</p></div></div>{statusPill("Sin sincronización automática", "warning")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Guarda carreras y otras sesiones deportivas, con distancia, duración, velocidad, frecuencia cardíaca y recorridos GPS cuando están disponibles.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, integradas en tu historial de actividades.</p></div></div>
          <p className="text-sm text-muted-foreground">La sincronización automática mediante una API externa no está habilitada para POS. Puedes exportar tus datos desde adidas Running, pero POS todavía no tiene un importador para esos archivos.</p>
          <a href="https://www.adidas.es/ayuda/adidas-runtastic/exportando-datos-cuenta" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Cómo exportar tus datos de adidas Running <ExternalLink className="h-3 w-3" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><HeartPulse className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Salud y dispositivos</h2><p className="text-xs text-muted-foreground">Sueño, pasos, frecuencia cardíaca, actividad y otros indicadores.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Watch className="h-6 w-6" /></span><div><h3 className="font-semibold">Samsung Health / Galaxy Watch</h3><p className="text-xs text-muted-foreground">Datos de salud registrados por el teléfono y el reloj</p></div></div>{statusPill("En preparación", "warning")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Reúne los registros que Samsung Health recibe de tu Galaxy Watch, como pasos, entrenamientos, sueño y frecuencia cardíaca, según lo que elijas compartir.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">Los entrenamientos en Deportes y las demás métricas compatibles en Salud.</p></div></div>
          <p className="text-sm text-muted-foreground">Samsung Health puede compartir con Health Connect registros compatibles del Galaxy Watch, como pasos, sesiones de ejercicio, frecuencia cardíaca y sueño. POS está preparando una única conexión a Health Connect para recibir esos datos junto con los de otras aplicaciones compatibles. No necesitas cambiar nada por ahora.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600"><Smartphone className="h-6 w-6" /></span><div><h3 className="font-semibold">Health Connect (Android)</h3><p className="text-xs text-muted-foreground">Centro común de datos de salud del teléfono</p></div></div>{statusPill("En preparación", "warning")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Reúne información que otras aplicaciones compatibles guardan en Android: pasos, ejercicios, sueño, nutrición, medidas corporales y signos vitales.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Salud y Deportes, según el tipo de registro que cada aplicación comparta.</p></div></div>
          <p className="text-sm text-muted-foreground">Health Connect funciona como un punto común: reúne datos de las aplicaciones que los comparten. Samsung Health puede enviar registros del Galaxy Watch; Garmin Connect puede compartir datos compatibles en Android 14 o superior; y Google Fit también puede sincronizar datos con este centro. No todas las marcas o aplicaciones comparten la misma información. POS prepara una sola conexión para leer los registros que autorices.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-500/10 text-blue-500"><Cloud className="h-6 w-6" /></span><div><h3 className="font-semibold">Google Health API (Fitbit y Pixel Watch)</h3><p className="text-xs text-muted-foreground">Datos de salud asociados a tu cuenta de Google</p></div></div>{statusPill("Aún no disponible")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Permite compartir registros compatibles de dispositivos Fitbit y Google Pixel Watch, como actividad, pasos, sueño y otras métricas disponibles.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Salud y Deportes, sin mezclar los datos de tus distintas fuentes.</p></div></div>
          <p className="text-sm text-muted-foreground">Google sustituyó la antigua API web de Fitbit por Google Health API. POS aún no tiene habilitada esta conexión; cuando esté lista, podrás autorizarla con tu cuenta de Google.</p>
          <a href="https://developers.google.com/health/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Información oficial de Google Health <ExternalLink className="h-3 w-3" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Cloud className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Fuentes de contenido</h2><p className="text-xs text-muted-foreground">Servicios que ayudan a completar fichas y portadas. No necesitan conectar una cuenta.</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Google Books API</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Busca información bibliográfica y portadas sugeridas cuando agregas un libro.</p>
            <p className="text-xs text-muted-foreground">Los resultados se utilizan en Aprendizaje → Libros. No importa tu historial de lectura ni necesita acceso a tu cuenta de Google.</p>
            <a href="https://books.google.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Abrir Google Books <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Wikipedia API</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Ayuda a encontrar imágenes de referencia y portadas para películas y videojuegos cuando agregas una ficha.</p>
            <p className="text-xs text-muted-foreground">Se utiliza en Ocio y no lee ni modifica información de tus cuentas.</p>
            <a href="https://www.wikipedia.org/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Abrir Wikipedia <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Steam Store API</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Busca fichas e imágenes oficiales de videojuegos para completar sus portadas.</p>
            <p className="text-xs text-muted-foreground">Se utiliza en Ocio → Videojuegos. Es distinta de la conexión de biblioteca Steam: no consulta tus horas ni requiere autorizar una cuenta.</p>
            <a href="https://store.steampowered.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Abrir Steam Store <ExternalLink className="h-3 w-3" /></a>
          </article>
        </div>
      </section>

      <section className="rounded-2xl border border-border/70 p-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">Privacidad y control</h2></div>
        <p className="mt-2 text-sm text-muted-foreground">Cada conexión utiliza los permisos de la cuenta que tú autorizas. Puedes desconectar los servicios que admiten esa opción. Al hacerlo, POS conserva el historial que ya se importó, salvo que decidas eliminarlo desde el módulo correspondiente. Los servicios que todavía no están disponibles no leen ningún dato.</p>
        <p className="mt-2 text-xs text-muted-foreground">Los servicios externos no son equivalentes: algunos permiten conexión directa, otros necesitan autorización especial y otros solo permiten exportar archivos. POS indicará cuándo cada opción esté realmente lista para usarse.</p>
      </section>
    </div>
  );
}
