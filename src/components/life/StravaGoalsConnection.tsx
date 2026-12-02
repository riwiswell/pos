import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Bike, ExternalLink, Footprints, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

type StravaMonth = { period: string; amount: number };
export type StravaGoalSummary = {
  connected: boolean;
  athleteName?: string | null;
  lastSyncedAt?: string | null;
  rideKm: number;
  walkMinutes: number;
  rideByMonth: StravaMonth[];
  walkByMonth: StravaMonth[];
};

type Props = { year: string; onSummaryChange: (summary: StravaGoalSummary | null) => void };

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) throw new Error(String(body.error || "No se pudo completar la operación con Strava."));
  return body;
}

export function StravaGoalsConnection({ year, onSummaryChange }: Props) {
  const { session } = useAuth();
  const token = session?.access_token;
  const [summary, setSummary] = useState<StravaGoalSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lastLoadKey = useRef("");

  const api = useCallback(async (path: string, method: "GET" | "POST" = "GET", body?: Record<string, unknown>) => {
    if (!token) throw new Error("Tu sesión de POS no está disponible. Vuelve a iniciar sesión.");
    const response = await fetch(path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return readJson(response);
  }, [token]);

  const applySummary = useCallback((value: StravaGoalSummary | null) => {
    setSummary(value);
    onSummaryChange(value);
  }, [onSummaryChange]);

  const loadAndSync = useCallback(async (force: boolean) => {
    if (!token) { setLoading(false); applySummary(null); return; }
    setError("");
    try {
      const current = await api("/api/strava/status?year=" + encodeURIComponent(year));
      if (!current.connected) {
        applySummary({ connected: false, rideKm: 0, walkMinutes: 0, rideByMonth: [], walkByMonth: [] });
        return;
      }
      if (current.summary) applySummary(current.summary as StravaGoalSummary);
      const synced = await api("/api/strava/sync", "POST", { year, force });
      applySummary(synced.summary as StravaGoalSummary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar Strava.");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [api, applySummary, token, year]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (result === "connected") setNotice("Strava quedó conectado. POS está sincronizando tus actividades.");
    else if (result === "denied") setError("No se concedió el permiso de lectura de actividades de Strava.");
    else if (result === "error") setError("Strava no pudo completar la autorización. Revisa la aplicación y vuelve a intentarlo.");
    if (result) {
      params.delete("strava");
      const nextUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    const key = String(token || "anonymous") + ":" + year;
    if (lastLoadKey.current === key) return;
    lastLoadKey.current = key;
    setLoading(true);
    void loadAndSync(false);
  }, [loadAndSync, token, year]);

  const connect = async () => {
    setConnecting(true);
    setError("");
    try {
      const result = await api("/api/strava/connect", "POST");
      if (typeof result.authorizationUrl !== "string") throw new Error("POS no recibió la dirección de autorización de Strava.");
      window.location.assign(result.authorizationUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo iniciar la conexión con Strava.");
      setConnecting(false);
    }
  };

  const syncNow = () => {
    if (syncing) return;
    setSyncing(true);
    void loadAndSync(true);
  };

  return (
    <section className="glass space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-5 w-5" /></span>
          <div><h3 className="font-semibold">Strava · actividad física</h3><p className="text-xs text-muted-foreground">Fuente automática para bicicleta y caminatas</p></div>
        </div>
        {summary?.connected ? (
          <Button size="sm" variant="outline" onClick={syncNow} disabled={syncing || loading}>
            <RefreshCw className={"mr-1 h-3.5 w-3.5 " + (syncing ? "animate-spin" : "")} />{syncing ? "Sincronizando…" : "Sincronizar"}
          </Button>
        ) : (
          <Button size="sm" onClick={() => void connect()} disabled={connecting || loading || !token}>
            <ExternalLink className="mr-1 h-3.5 w-3.5" />{connecting ? "Abriendo Strava…" : "Conectar Strava"}
          </Button>
        )}
      </div>
      {notice && <p className="rounded-lg border border-primary/20 bg-primary/5 p-2 text-xs text-primary">{notice}</p>}
      {loading && <p className="text-xs text-muted-foreground">Consultando la conexión y sincronizando actividades…</p>}
      {summary?.connected ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Conectado a {summary.athleteName || "tu cuenta Strava"} · permiso de solo lectura</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Bike className="h-4 w-4" /> Bicicleta · {year}</div>
              <p className="mt-1 text-xl font-semibold tabular-nums">{summary.rideKm.toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Footprints className="h-4 w-4" /> Caminata · {year}</div>
              <p className="mt-1 text-xl font-semibold tabular-nums">{summary.walkMinutes.toLocaleString("es-CO")} min</p>
            </div>
          </div>
          {summary.lastSyncedAt && <p className="text-[11px] text-muted-foreground">Última sincronización: {new Date(summary.lastSyncedAt).toLocaleString("es-CO")}</p>}
        </div>
      ) : !loading ? (
        <p className="text-xs text-muted-foreground">Conecta Strava para que VIDA calcule los kilómetros en bicicleta y los minutos caminando directamente desde tus actividades.</p>
      ) : null}
      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error}</p>}
      <p className="text-[11px] text-muted-foreground">POS solo consulta tus actividades. No publica entrenamientos ni modifica datos de Strava.</p>
    </section>
  );
}
