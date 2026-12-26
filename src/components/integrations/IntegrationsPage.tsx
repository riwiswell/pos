import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, Cloud, ExternalLink, Gamepad2, Link2, RefreshCw, ShieldCheck, Smartphone, Watch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";


type StravaStatus = {
  configured: boolean;
  connected: boolean;
  athleteName?: string | null;
  lastSyncedAt?: string | null;
  needsMigration?: boolean;
  nextPage?: number;
  error?: string;
  summary?: { activities?: number; rideKm?: number; walkMinutes?: number };
};

async function readApi(response: Response) {
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) throw new Error(String(body.error || "No se pudo completar la operación."));
  return body;
}

export function IntegrationsPage() {
  const { session } = useAuth();
  const token = session?.access_token;
  const [strava, setStrava] = useState<StravaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar Strava.");
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (result === "connected") setNotice("Strava quedó conectado. Ya puedes importar tus actividades.");
    else if (result === "denied") setError("No concediste el permiso de lectura de actividades.");
    else if (result === "error") setError("Strava no pudo completar la autorización. Revisa la configuración e inténtalo de nuevo.");
    if (result) {
      params.delete("strava");
      window.history.replaceState({}, "", window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash);
    }
  }, []);

  useEffect(() => { void loadStatus(); }, [loadStatus]);

  const connectStrava = async () => {
    setBusy(true); setError("");
    try {
      const result = await api("/api/strava/connect", "POST");
      if (typeof result.authorizationUrl !== "string") throw new Error("POS no recibió la dirección de autorización de Strava.");
      window.location.assign(result.authorizationUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo iniciar la conexión con Strava.");
      setBusy(false);
    }
  };

  const syncStrava = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api("/api/strava/sync", "POST", { year: "all", force: true });
      setStrava((current) => current ? { ...current, connected: true, summary: result.summary, nextPage: result.nextPage, lastSyncedAt: result.summary?.lastSyncedAt || new Date().toISOString() } : current);
      setNotice((result.imported ?? 0) + " actividades procesadas y actualizadas en Deportes." + (result.continuationRequired ? " Pulsa Continuar historial para traer las siguientes 5.000." : " Sincronización histórica completa."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo sincronizar Strava.");
    } finally { setBusy(false); }
  };

  const disconnectStrava = async () => {
    setBusy(true); setError("");
    try {
      await api("/api/strava/disconnect", "DELETE");
      setStrava((current) => current ? { ...current, connected: false, athleteName: null, lastSyncedAt: null } : current);
      setNotice("Strava se desconectó. El historial ya importado se conservó en Deportes.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo desconectar Strava.");
    } finally { setBusy(false); }
  };

  const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString("es-CO") : "Aún no sincronizado";

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20">
      <header className="space-y-1">
        <div className="flex items-center gap-2"><Link2 className="h-5 w-5 text-primary" /><h1 className="text-xl font-semibold">Cuentas e integraciones</h1></div>
        <p className="text-sm text-muted-foreground">Administra las plataformas y servicios que conectas con tu Personal OS. Cada usuario autoriza su propia cuenta; tus conexiones no se comparten con otras personas.</p>
      </header>

      {notice && <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      <section className="glass space-y-3 rounded-2xl p-4">
        <div>
          <h2 className="font-semibold">Ocio y videojuegos</h2>
          <p className="text-xs text-muted-foreground">Bibliotecas, actividad y progreso en plataformas de juegos.</p>
        </div>
        <article className="rounded-xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#66c0f4]"><Gamepad2 className="h-6 w-6" /></span>
              <div>
                <h3 className="font-semibold">Steam</h3>
                <p className="text-xs text-muted-foreground">Biblioteca, tiempo jugado, juegos familiares y logros.</p>
              </div>
            </div>
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">Integración incluida</span>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Steam ya está integrado en Ocio Digital. La sincronización de biblioteca y tiempos se administra desde ese módulo para mantener los datos de Steam junto al historial y progreso de POS, sin duplicar juegos.</p>
          <a href="/ocio" className="mt-3 inline-flex items-center gap-1 text-sm text-primary underline underline-offset-4">Abrir Ocio Digital <ExternalLink className="h-3.5 w-3.5" /></a>
        </article>
      </section>

      <section className="glass space-y-4 rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-6 w-6" /></span>
            <div><h2 className="font-semibold">Strava</h2><p className="text-xs text-muted-foreground">Actividades, recorridos, distancias y duración · solo lectura</p></div>
          </div>
          {strava?.connected
            ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
            : <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{loading ? "Consultando…" : strava?.configured ? "Sin conectar" : "Configuración pendiente"}</span>}
        </div>

        {loading ? <p className="text-sm text-muted-foreground">Consultando el estado de tu cuenta…</p> : null}
        {!loading && strava?.needsMigration && <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">Falta crear la estructura segura de Strava en la base de datos original de POS. Ejecuta la migración indicada en el repositorio antes de conectar la cuenta.</p>}
        {!loading && strava && !strava.configured && <p className="text-sm text-muted-foreground">El conector ya está incluido en POS, pero falta registrar las credenciales de la aplicación Strava como secretos del Worker de Cloudflare. Hasta completar ese paso, el botón de autorización permanece desactivado.</p>}

        {strava?.connected && (
          <div className="space-y-3">
            <p className="text-sm">Conectado a <strong>{strava.athleteName || "tu cuenta de Strava"}</strong></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Actividades este año</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.activities ?? 0).toLocaleString("es-CO")}</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Bicicleta</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.rideKm ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Caminata</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.walkMinutes ?? 0).toLocaleString("es-CO")} min</p></div>
            </div>
            <p className="text-xs text-muted-foreground">Última sincronización: {formatDate(strava.lastSyncedAt)}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {strava?.connected ? <>
            <Button size="sm" onClick={() => void syncStrava()} disabled={busy}><RefreshCw className={"mr-1.5 h-4 w-4 " + (busy ? "animate-spin" : "")} />{busy ? "Sincronizando…" : (strava.nextPage && strava.nextPage > 1 ? "Continuar historial" : "Sincronizar todo el historial")}</Button>
            <Button size="sm" variant="outline" onClick={() => { if (window.confirm("¿Desconectar Strava? El historial que ya se importó permanecerá en Deportes.")) void disconnectStrava(); }} disabled={busy}>Desconectar</Button>
          </> : <Button size="sm" onClick={() => void connectStrava()} disabled={busy || loading || !strava?.configured || Boolean(strava?.needsMigration)}><ExternalLink className="mr-1.5 h-4 w-4" />Conectar Strava</Button>}
          <Button size="sm" variant="ghost" onClick={() => void loadStatus()} disabled={loading || busy}><RefreshCw className="mr-1.5 h-4 w-4" />Actualizar estado</Button>
        </div>
        <p className="text-[11px] text-muted-foreground">POS solicita permiso de lectura. No publica, modifica ni elimina entrenamientos en Strava. Al desconectar, Strava revoca el permiso y el historial ya importado se conserva.</p>
      </section>

      <section className="space-y-3">
        <div><h2 className="font-semibold">Otras integraciones de salud y deporte</h2><p className="text-xs text-muted-foreground">Estas conexiones están identificadas en el centro para que puedas ver qué falta para cada una. No se muestran como conectadas hasta contar con una integración real.</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Watch className="h-5 w-5 text-primary" /><h3 className="font-semibold">Samsung Health / Galaxy Watch</h3></div>
            <p className="text-sm text-muted-foreground">Requiere un puente Android nativo con Samsung Health Data SDK. No es posible leer los datos directamente desde esta página web.</p>
            <a className="inline-flex items-center gap-1 text-xs text-primary underline" href="https://developer.samsung.com/health/data/" target="_blank" rel="noreferrer">Documentación oficial <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Smartphone className="h-5 w-5 text-primary" /><h3 className="font-semibold">Android Health Connect</h3></div>
            <p className="text-sm text-muted-foreground">Puede reunir actividades de apps y relojes compatibles. POS necesita un componente Android nativo para solicitar permisos y leer ese almacén local.</p>
            <a className="inline-flex items-center gap-1 text-xs text-primary underline" href="https://developer.android.com/health-and-fitness/health-connect" target="_blank" rel="noreferrer">Documentación oficial <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Watch className="h-5 w-5 text-primary" /><h3 className="font-semibold">Garmin Connect</h3></div>
            <p className="text-sm text-muted-foreground">Garmin ofrece API personales y programas para desarrolladores, pero requieren habilitar acceso y credenciales propias antes de conectar usuarios.</p>
            <a className="inline-flex items-center gap-1 text-xs text-primary underline" href="https://developer.garmin.com/gc-developer-program/" target="_blank" rel="noreferrer">Programa oficial de Garmin <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Cloud className="h-5 w-5 text-primary" /><h3 className="font-semibold">Google Health / Fitbit</h3></div>
            <p className="text-sm text-muted-foreground">La conexión se debe hacer mediante OAuth y los permisos de la API disponible para la cuenta. Todavía no está activada en POS.</p>
            <a className="inline-flex items-center gap-1 text-xs text-primary underline" href="https://developers.google.com/health" target="_blank" rel="noreferrer">Documentación de Google Health <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-primary" /><h3 className="font-semibold">Nike Run Club</h3></div>
            <p className="text-sm text-muted-foreground">No hay una conexión oficial directa implementada en POS. La alternativa es incorporar importación de entrenamientos exportados.</p>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-primary" /><h3 className="font-semibold">adidas Running</h3></div>
            <p className="text-sm text-muted-foreground">No hay una conexión oficial directa implementada en POS. La alternativa es incorporar importación de entrenamientos exportados.</p>
          </article>
        </div>
      </section>

      <section className="rounded-2xl border border-border/70 p-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold">Privacidad de las conexiones</h2></div>
        <p className="mt-2 text-sm text-muted-foreground">Cada persona conecta sus propias cuentas desde su sesión. Los permisos y tokens se guardan asociados a su usuario; nunca se usa la cuenta de una persona para completar el historial de otra. Las conexiones externas son de solo lectura salvo que se indique expresamente lo contrario.</p>
      </section>
    </div>
  );
}
