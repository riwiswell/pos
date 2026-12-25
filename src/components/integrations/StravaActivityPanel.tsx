import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bike, Footprints, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

type MonthTotal = { period: string; amount: number };
export type StravaActivitySummary = {
  connected: boolean;
  athleteName?: string | null;
  lastSyncedAt?: string | null;
  rideKm: number;
  walkMinutes: number;
  rideByMonth: MonthTotal[];
  walkByMonth: MonthTotal[];
  activities?: number;
};

type Props = { year?: string; onSummaryChange?: (summary: StravaActivitySummary | null) => void };

async function readJson(response: Response) {
  const body = await response.json().catch(() => ({})) as Record<string, any>;
  if (!response.ok) throw new Error(String(body.error || "No se pudo completar la operación con Strava."));
  return body;
}

export function StravaActivityPanel({ year: requestedYear, onSummaryChange }: Props = {}) {
  const { session } = useAuth();
  const token = session?.access_token;
  const queryClient = useQueryClient();
  const year = requestedYear ?? String(new Date().getFullYear());
  const [summary, setSummary] = useState<StravaActivitySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const applySummary = useCallback((value: StravaActivitySummary | null) => {
    setSummary(value);
    onSummaryChange?.(value);
  }, [onSummaryChange]);

  const api = useCallback(async (path: string, method: "GET" | "POST" = "GET", body?: Record<string, unknown>) => {
    if (!token) throw new Error("Tu sesión de POS no está disponible. Vuelve a iniciar sesión.");
    const response = await fetch(path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    return readJson(response);
  }, [token]);

  const load = useCallback(async (force: boolean) => {
    if (!token) {
      setLoading(false);
      applySummary(null);
      return;
    }
    setError("");
    try {
      const current = await api("/api/strava/status?year=" + encodeURIComponent(year));
      if (!current.connected) {
        applySummary({ connected: false, rideKm: 0, walkMinutes: 0, rideByMonth: [], walkByMonth: [] });
        return;
      }
      if (current.summary) applySummary(current.summary as StravaActivitySummary);
      const synced = await api("/api/strava/sync", "POST", { year, force });
      applySummary(synced.summary as StravaActivitySummary);
      // Strava activities are mirrored into the unified Deportes history.
      void queryClient.invalidateQueries({ queryKey: ["sport-activities"] });
      void queryClient.invalidateQueries({ queryKey: ["personal-domain", "sport_activities"] });
      void queryClient.invalidateQueries({ queryKey: ["lg", "life_events"] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar Strava.");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [api, applySummary, queryClient, token, year]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (result === "connected") setNotice("Strava quedó conectado. POS está leyendo tus actividades.");
    else if (result === "denied") setError("No se concedió el permiso de lectura de actividades de Strava.");
    else if (result === "error") setError("Strava no pudo completar la autorización. Revisa la aplicación y vuelve a intentarlo.");
    if (result) {
      params.delete("strava");
      const nextUrl = window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void load(false);
  }, [load]);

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
    void load(true);
  };

  const disconnect = async () => {
    setDisconnecting(true);
    setError("");
    try {
      await api("/api/strava/disconnect", "POST");
      applySummary({ connected: false, rideKm: 0, walkMinutes: 0, rideByMonth: [], walkByMonth: [] });
      setNotice("Strava se desconectó. El historial ya importado se conservó en POS.");
      toast.success("Strava desconectado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo desconectar Strava.");
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <section className="glass space-y-3 rounded-2xl border border-orange-500/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-5 w-5" /></span>
          <div>
            <h3 className="font-semibold">Strava · actividad física</h3>
            <p className="text-xs text-muted-foreground">Bicicleta y caminatas verificadas desde tu cuenta</p>
          </div>
        </div>
        {summary?.connected ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={syncNow} disabled={syncing || loading}>
              <RefreshCw className={"mr-1 h-3.5 w-3.5 " + (syncing ? "animate-spin" : "")} />{syncing ? "Sincronizando…" : "Sincronizar"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void disconnect()} disabled={disconnecting}>
              <Unplug className="mr-1 h-3.5 w-3.5" />{disconnecting ? "Desconectando…" : "Desconectar"}
            </Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => void connect()} disabled={connecting || loading || !token}>
            {connecting ? "Abriendo Strava…" : "Conectar Strava"}
          </Button>
        )}
      </div>
      {notice && <p className="rounded-lg border border-primary/20 bg-primary/5 p-2 text-xs text-primary">{notice}</p>}
      {loading && <p className="text-xs text-muted-foreground">Consultando la conexión y sincronizando actividades…</p>}
      {summary?.connected && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Conectado a {summary.athleteName || "tu cuenta Strava"} · permiso de solo lectura</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Bike className="h-4 w-4" /> Bicicleta · {year}</div>
              <p className="mt-1 text-xl font-semibold tabular-nums">{summary.rideKm.toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p>
            </div>
            <div className="rounded-xl border bg-muted/20 p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground"><Footprints className="h-4 w-4" /> Caminata · {year}</div>
              <p className="mt-1 text-xl font-semibold tabular-nums">{summary.walkMinutes.toLocaleString("es-CO")} min</p>
            </div>
          </div>
          {summary.lastSyncedAt && <p className="text-[11px] text-muted-foreground">Última sincronización: {new Date(summary.lastSyncedAt).toLocaleString("es-CO")}</p>}
        </div>
      )}
      {!summary?.connected && !loading && (
        <p className="text-xs text-muted-foreground">Conecta Strava para importar distancia y tiempo de tus actividades de bicicleta y caminata. POS no publica ni modifica entrenamientos.</p>
      )}
      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error}</p>}
      <p className="text-[11px] text-muted-foreground">POS guarda únicamente el resumen que necesita para tus estadísticas: tipo, fecha, distancia y tiempo en movimiento. Los tokens se cifran en el Worker y no se envían al navegador.</p>
    </section>
  );
}
