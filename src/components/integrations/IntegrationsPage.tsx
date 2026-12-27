import { useCallback, useEffect, useRef, useState } from "react";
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
  statusError?: boolean;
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

type ProviderStatuses = {
  chess: boolean;
  strava: boolean;
  healthConnect: boolean;
  samsungHealth: boolean;
  garmin: boolean;
  nike: boolean;
  adidas: boolean;
  googleHealth: boolean;
  sourcePackages?: string[];
};

function callPersonalOSNative(method: "getStatus" | "connect" | "readActivities", ...args: unknown[]) {
  return new Promise<Record<string, any>>((resolve, reject) => {
    const bridgeWindow = window as any;
    const native = bridgeWindow.PersonalOSNative;
    if (!native || typeof native[method] !== "function") {
      reject(new Error("Esta conexión requiere abrir POS desde la aplicación Android Personal OS."));
      return;
    }
    const callbackId = "pos-hc-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    bridgeWindow.__posNativeCallbacks ??= {};
    bridgeWindow.__posNativeResolve = (id: string, raw: string) => {
      const callback = bridgeWindow.__posNativeCallbacks?.[id];
      if (!callback) return;
      delete bridgeWindow.__posNativeCallbacks[id];
      try { callback.resolve(JSON.parse(raw)); }
      catch { callback.reject(new Error("La respuesta de Health Connect no es válida.")); }
    };
    const timeout = window.setTimeout(() => {
      delete bridgeWindow.__posNativeCallbacks[callbackId];
      reject(new Error("Health Connect no respondió. Abre de nuevo Personal OS e inténtalo otra vez."));
    }, 45000);
    bridgeWindow.__posNativeCallbacks[callbackId] = {
      resolve: (value: Record<string, any>) => { window.clearTimeout(timeout); resolve(value); },
      reject: (error: Error) => { window.clearTimeout(timeout); reject(error); },
    };
    try { native[method](callbackId, ...args); }
    catch (error) {
      window.clearTimeout(timeout);
      delete bridgeWindow.__posNativeCallbacks[callbackId];
      reject(error instanceof Error ? error : new Error("No se pudo llamar a Health Connect."));
    }
  });
}

function sportFromLabel(value: string): "football" | "cycling" | "running" | "walking" | "swimming" | "strength" | "other" {
  const text = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/football|soccer|futbol/.test(text)) return "football";
  if (/bike|bici|cycling|ride|ciclismo|ciclo/.test(text)) return "cycling";
  if (/run|carrera|correr/.test(text)) return "running";
  if (/walk|hike|caminata|senderismo/.test(text)) return "walking";
  if (/swim|natacion/.test(text)) return "swimming";
  if (/strength|fitness|gym|fuerza|entrenamiento/.test(text)) return "strength";
  return "other";
}

function xmlText(parent: Element, tag: string) {
  return parent.getElementsByTagNameNS("*", tag)[0]?.textContent?.trim() || "";
}

async function parseAdidasExport(file: File) {
  const text = await file.text();
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.querySelector("parsererror")) throw new Error("El archivo GPX o TCX no contiene XML válido.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hash = Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, "0")).join("");
  const label = file.name.replace(/\.(gpx|tcx)$/i, "").replace(/[_-]+/g, " ");
  const inferSport = (value: string) => sportFromLabel(value + " " + file.name);
  const parsed: Array<Record<string, unknown>> = [];
  const tcxActivities = Array.from(document.getElementsByTagNameNS("*", "Activity"));
  if (tcxActivities.length) {
    tcxActivities.forEach((activity, index) => {
      const sportLabel = activity.getAttribute("Sport") || "";
      const laps = Array.from(activity.getElementsByTagNameNS("*", "Lap"));
      const startText = xmlText(activity, "Id") || xmlText(activity, "Time");
      const start = startText ? new Date(startText) : null;
      const seconds = laps.reduce((sum, lap) => sum + Number(xmlText(lap, "TotalTimeSeconds") || 0), 0);
      const meters = laps.reduce((sum, lap) => sum + Number(xmlText(lap, "DistanceMeters") || 0), 0);
      const calories = laps.reduce((sum, lap) => sum + Number(xmlText(lap, "Calories") || 0), 0);
      if (!start || !Number.isFinite(start.getTime()) || seconds <= 0) return;
      parsed.push({
        id: hash + ":" + index,
        activity_date: start.toISOString().slice(0, 10),
        activity_time: start.toTimeString().slice(0, 8),
        sport_type: inferSport(sportLabel),
        activity_name: sportLabel || label || "Actividad adidas Running",
        duration_minutes: Math.max(1, Math.round(seconds / 60)),
        distance_km: meters > 0 ? Math.round(meters / 10) / 100 : null,
        calories_kcal: calories > 0 ? Math.round(calories) : null,
      });
    });
  } else {
    const points = Array.from(document.getElementsByTagNameNS("*", "trkpt"));
    const usable = points.map(point => ({
      lat: Number(point.getAttribute("lat")),
      lon: Number(point.getAttribute("lon")),
      time: new Date(xmlText(point, "time")),
    })).filter(point => Number.isFinite(point.lat) && Number.isFinite(point.lon) && Number.isFinite(point.time.getTime()));
    if (usable.length < 2) throw new Error("El GPX debe incluir al menos dos puntos GPS con fecha y hora.");
    const radians = (value: number) => value * Math.PI / 180;
    let meters = 0;
    for (let i = 1; i < usable.length; i++) {
      const a = usable[i - 1], b = usable[i];
      const dLat = radians(b.lat - a.lat), dLon = radians(b.lon - a.lon);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2;
      meters += 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    }
    const start = usable[0].time, end = usable[usable.length - 1].time;
    const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
    if (minutes <= 0) throw new Error("El GPX no tiene una duración válida.");
    parsed.push({
      id: hash + ":0",
      activity_date: start.toISOString().slice(0, 10),
      activity_time: start.toTimeString().slice(0, 8),
      sport_type: inferSport(xmlText(document.documentElement, "name")),
      activity_name: xmlText(document.documentElement, "name") || label || "Actividad adidas Running",
      duration_minutes: minutes,
      distance_km: Math.round(meters / 10) / 100,
      calories_kcal: null,
    });
  }
  if (!parsed.length) throw new Error("No encontré actividades con fecha y duración válidas en el archivo.");
  return parsed;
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
  const [providerStatus, setProviderStatus] = useState<ProviderStatuses>({
    chess:false,strava:false,healthConnect:false,samsungHealth:false,garmin:false,nike:false,adidas:false,googleHealth:false
  });
  const [healthConnectBusy,setHealthConnectBusy]=useState(false);
  const [adidasBusy,setAdidasBusy]=useState(false);
  const [googleHealthBusy,setGoogleHealthBusy]=useState(false);
  const adidasFileInput=useRef<HTMLInputElement>(null);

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
      setStrava({ configured: false, connected: false, statusError: true });
      setError("No se pudo comprobar el estado de Strava. Puedes volver a intentarlo desde esta pantalla.");
    } finally {
      setLoading(false);
    }
  }, [api, token]);

  const loadProviderStatuses = useCallback(async () => {
    if (!token) return;
    try {
      const result = await api("/api/integrations/status") as any;
      setProviderStatus({
        chess: result.chess === true,
        strava: result.strava === true,
        healthConnect: result.healthConnect === true,
        samsungHealth: result.samsungHealth === true,
        garmin: result.garmin === true,
        nike: result.nike === true,
        adidas: result.adidas === true,
        googleHealth: result.googleHealth === true,
        sourcePackages: Array.isArray(result.sourcePackages) ? result.sourcePackages : [],
      });
    } catch {
      setProviderStatus({
        chess:false,strava:false,healthConnect:false,samsungHealth:false,garmin:false,nike:false,adidas:false,googleHealth:false
      });
    } finally {
    }
  }, [api, token]);

  const syncNativeHealthConnect = useCallback(async (requestPermission: boolean) => {
    setHealthConnectBusy(true);
    setError("");
    try {
      const permission = await callPersonalOSNative(requestPermission ? "connect" : "getStatus");
      if (permission.connected !== true) {
        if (permission.error) throw new Error(String(permission.error));
        await api("/api/health-connect/sync", "POST", {
          device_status:{connected:false,source_packages:[]}, activities:[]
        }).catch(()=>undefined);
        await loadProviderStatuses();
        if (requestPermission) throw new Error("No concediste el permiso de lectura de entrenamientos a Personal OS.");
        return;
      }
      const history = await callPersonalOSNative("readActivities", 180);
      const activities = Array.isArray(history.activities) ? history.activities : [];
      const result = await api("/api/health-connect/sync", "POST", {
        device_status:{
          connected:true,
          source_packages:Array.isArray(history.source_packages)?history.source_packages:[]
        },
        activities
      });
      await loadProviderStatuses();
      setNotice("Health Connect conectado. POS recibió " + Number(result.imported || 0).toLocaleString("es-CO") + " entrenamientos nuevos o actualizados.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo conectar con Health Connect.");
    } finally {
      setHealthConnectBusy(false);
    }
  }, [api, loadProviderStatuses]);

  const importAdidasExport = async (file?: File) => {
    if (!file) return;
    setAdidasBusy(true);
    setError("");
    setNotice("");
    try {
      const activities = await parseAdidasExport(file);
      const result = await api("/api/adidas/import", "POST", {activities});
      await loadProviderStatuses();
      setNotice("Se importaron " + Number(result.imported || 0).toLocaleString("es-CO") + " actividades de adidas Running en Deportes.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo importar el archivo de adidas Running.");
    } finally {
      setAdidasBusy(false);
      if (adidasFileInput.current) adidasFileInput.current.value = "";
    }
  };

  const loadSteam = useCallback(async (announce = false) => {
    if (!token || !userId) { setSteamLoading(false); return; }
    setSteamLoading(true);
    setSteamError("");
    try {
      const result = await api("/api/steam/library") as SteamStatus;
      setSteam(result);
      queryClient.setQueryData(["steam", "library", userId], result);
      if (announce) {
        setNotice("Steam respondió correctamente. Al abrir Entretenimiento, POS aplicará los datos recibidos a tu biblioteca y actualizará los tiempos oficiales.");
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
  useEffect(() => { void loadProviderStatuses(); }, [loadProviderStatuses]);

  useEffect(() => {
    if (!(window as any).PersonalOSNative) return;
    let cancelled = false;
    void (async () => {
      try {
        const nativeStatus = await callPersonalOSNative("getStatus");
        const history = nativeStatus.connected
          ? await callPersonalOSNative("readActivities", 180)
          : { activities: [], source_packages: [] };
        if (cancelled) return;
        await api("/api/health-connect/sync", "POST", {
          device_status:{
            connected:nativeStatus.connected===true,
            source_packages:Array.isArray(history.source_packages)?history.source_packages:[]
          },
          activities:Array.isArray(history.activities)?history.activities:[]
        });
        if (!cancelled) await loadProviderStatuses();
      } catch {
        // Browser-only sessions have no native Android bridge. The server-side
        // connection status remains available to all devices.
      }
    })();
    return () => { cancelled = true; };
  }, [api,loadProviderStatuses]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stravaResult = params.get("strava");
    const googleResult = params.get("googlehealth");
    if (stravaResult === "connected") setNotice("Strava quedó conectado. Ya puedes importar tus actividades.");
    else if (stravaResult === "denied") setError("No concediste el permiso para leer tus actividades de Strava.");
    else if (stravaResult === "error") setError("No se pudo completar la conexión de Strava. Vuelve a intentarlo.");
    if (googleResult === "connected") setNotice("Google Health quedó conectado. Ya puedes importar tus entrenamientos.");
    else if (googleResult === "not_linked") setError("Google autorizó el acceso, pero tu cuenta todavía no está vinculada a Google Health. Abre la app Google Health, inicia sesión con tu cuenta personal y crea o migra tu perfil.");
    else if (googleResult === "denied") setError("No concediste el permiso de lectura a Google Health.");
    else if (googleResult === "error") setError("No se pudo completar la conexión de Google Health. Comprueba las credenciales y vuelve a intentarlo.");
    if (stravaResult || googleResult) {
      params.delete("strava");
      params.delete("googlehealth");
      window.history.replaceState({}, "", window.location.pathname + (params.toString() ? "?" + params.toString() : "") + window.location.hash);
      void loadProviderStatuses();
    }
  }, [loadProviderStatuses]);

  const connectGoogleHealth = async () => {
    setGoogleHealthBusy(true);setError("");setNotice("");
    try {
      const result=await api("/api/google-health/connect","POST");
      if(typeof result.authorizationUrl!=="string")throw new Error("No se pudo iniciar la autorización de Google Health.");
      window.location.assign(result.authorizationUrl);
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"No se pudo iniciar la conexión de Google Health.");
      setGoogleHealthBusy(false);
    }
  };
  const syncGoogleHealth = async () => {
    setGoogleHealthBusy(true);setError("");setNotice("");
    try {
      const result=await api("/api/google-health/sync","POST");
      await loadProviderStatuses();
      setNotice("Google Health: "+Number(result.imported||0).toLocaleString("es-CO")+" entrenamientos importados o actualizados en Deportes.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"No se pudo sincronizar Google Health.");
    } finally {setGoogleHealthBusy(false);}
  };
  const disconnectGoogleHealth = async () => {
    setGoogleHealthBusy(true);setError("");setNotice("");
    try {
      await api("/api/google-health/disconnect","DELETE");
      await loadProviderStatuses();
      setNotice("Google Health se desconectó. Los entrenamientos ya importados se conservaron en Deportes.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"No se pudo desconectar Google Health.");
    } finally {setGoogleHealthBusy(false);}
  };

  const connectStrava = async () => {
    setBusy(true); setError("");
    try {
      const result = await api("/api/strava/connect", "POST");
      if (typeof result.authorizationUrl !== "string") throw new Error("No se pudo iniciar la autorización.");
      window.location.assign(result.authorizationUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo iniciar la conexión de Strava.");
      setBusy(false);
    }
  };

  const syncStrava = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api("/api/strava/sync", "POST", { year: "all", force: true });
      setStrava((current) => current ? { ...current, connected: true, statusError: false, summary: result.summary, nextPage: result.nextPage, lastSyncedAt: result.summary?.lastSyncedAt || new Date().toISOString() } : current);
      setNotice((result.imported ?? 0) + " actividades procesadas y actualizadas en Deportes." + (result.continuationRequired ? " Puedes continuar para importar el siguiente grupo de actividades." : " El historial disponible quedó sincronizado."));
      await loadProviderStatuses();
    } catch {
      setError("No se pudo importar el historial de Strava. Inténtalo de nuevo.");
    } finally { setBusy(false); }
  };

  const disconnectStrava = async () => {
    setBusy(true); setError("");
    try {
      await api("/api/strava/disconnect", "DELETE");
      setStrava((current) => current ? { ...current, connected: false, athleteName: null, lastSyncedAt: null } : current);
      await loadProviderStatuses();
      setNotice("Strava se desconectó. Las actividades que ya se importaron se conservaron en Deportes.");
    } catch {
      setError("No se pudo desconectar Strava. Inténtalo de nuevo.");
    } finally { setBusy(false); }
  };

  const formatDate = (value?: string | null) => value
    ? new Date(value).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })
    : "Aún no sincronizado";

  const stravaConnected = strava?.connected === true;
  const steamConnected = steam !== null;
  const statusText = (connected:boolean) => connected ? "Conectado" : "No conectado";

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20">
      <header className="space-y-1">
        <div className="flex items-center gap-2"><Link2 className="h-5 w-5 text-primary" /><h1 className="text-xl font-semibold">Integraciones</h1></div>
        <p className="text-sm text-muted-foreground">Este es el único lugar para revisar y administrar las conexiones externas. Algunas aplicaciones requieren que autorices tu cuenta; otras consultan información pública. Los datos se muestran en el módulo de POS donde los necesitas.</p>
        <p className="text-xs text-muted-foreground">Cada servicio muestra Conectado únicamente después de verificar el permiso o recibir datos de esa fuente.</p>
      </header>

      {notice && <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-sm">{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}

      <section aria-label="Estado de las conexiones" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Steam</p><div className="mt-1">{statusPill(statusText(steamConnected), steamConnected ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Strava</p><div className="mt-1">{statusPill(statusText(stravaConnected), stravaConnected ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Chess.com</p><div className="mt-1">{statusPill(statusText(providerStatus.chess), providerStatus.chess ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Health Connect</p><div className="mt-1">{statusPill(statusText(providerStatus.healthConnect), providerStatus.healthConnect ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Samsung Health</p><div className="mt-1">{statusPill(statusText(providerStatus.samsungHealth), providerStatus.samsungHealth ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Garmin Connect</p><div className="mt-1">{statusPill(statusText(providerStatus.garmin), providerStatus.garmin ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Nike Run Club</p><div className="mt-1">{statusPill(statusText(providerStatus.nike), providerStatus.nike ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">adidas Running</p><div className="mt-1">{statusPill(statusText(providerStatus.adidas), providerStatus.adidas ? "good" : "muted")}</div></div>
        <div className="rounded-xl border border-border/70 bg-card/70 p-2.5"><p className="text-xs font-medium">Google Health</p><div className="mt-1">{statusPill(statusText(providerStatus.googleHealth), providerStatus.googleHealth ? "good" : "muted")}</div></div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Gamepad2 className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Entretenimiento y videojuegos</h2><p className="text-xs text-muted-foreground">Bibliotecas, horas de juego, logros y estadísticas.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#66c0f4]"><Gamepad2 className="h-6 w-6" /></span>
              <div><h3 className="font-semibold">Steam</h3><p className="text-xs text-muted-foreground">Biblioteca, horas de juego y logros</p></div>
            </div>
            {statusPill(statusText(steamConnected), steamConnected ? "good" : "muted")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Consulta los juegos de tu perfil, las horas registradas, la última actividad y los logros que Steam permite mostrar.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Entretenimiento → Videojuegos. Steam es la fuente principal de las horas; tus notas, objetivos y sesiones complementarias permanecen en POS. También puedes agregar juegos seleccionados de una biblioteca familiar desde Entretenimiento. No necesitas compartir tu contraseña: el perfil y los detalles de juegos deben estar visibles para poder consultarlos.</p></div>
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
            <a href="/ocio" className="inline-flex h-9 items-center gap-1 rounded-md border px-3 text-sm">Abrir Entretenimiento <ExternalLink className="h-3.5 w-3.5" /></a>
          </div>
          <p className="text-xs text-muted-foreground">No escribas ni compartas tu contraseña de Steam en POS. Para consultar tu biblioteca, Steam debe permitir que se vean los detalles de tus juegos.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-6 w-6" /></span>
              <div><h3 className="font-semibold">Chess.com</h3><p className="text-xs text-muted-foreground">API pública de perfiles y partidas</p></div>
            </div>
            {statusPill(statusText(providerStatus.chess), providerStatus.chess ? "good" : "muted")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Consulta el perfil público de ajedrez, las clasificaciones por modalidad, las estadísticas y las partidas recientes.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Entretenimiento → Ajedrez. No requiere que compartas tu contraseña: utiliza la información que Chess.com hace pública en el perfil.</p></div>
          </div>
          <a href="/ocio" className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-4">Abrir Ajedrez en Entretenimiento <ExternalLink className="h-3.5 w-3.5" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Deporte y actividad física</h2><p className="text-xs text-muted-foreground">Entrenamientos, recorridos, distancias, ritmos y métricas deportivas.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-500/10 text-orange-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">Strava</h3><p className="text-xs text-muted-foreground">Entrenamientos de tu cuenta de Strava</p></div></div>
            {statusPill(statusText(stravaConnected), stravaConnected ? "good" : "muted")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Importa tus entrenamientos de carrera, ciclismo, caminata y otros deportes, con su fecha, duración, distancia y demás datos disponibles.</p></div>
            <div><p className="text-xs font-semibold">¿Dónde aparecen?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, dentro de tu historial de actividades. POS no publica ni modifica entrenamientos en Strava.</p></div>
          </div>
          {loading && <p className="text-sm text-muted-foreground">Consultando la conexión…</p>}
          {!loading && strava?.needsMigration && <p className="text-sm text-muted-foreground">Falta ejecutar la migración de conexión de Strava en el proyecto Supabase de POS.</p>}
          {!loading && strava && !strava.configured && !strava.statusError && !strava.needsMigration && <p className="text-sm text-muted-foreground">Para activar el botón Conectar Strava faltan STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET de una aplicación de desarrollador, además de la clave de cifrado del Worker.</p>}
          {strava?.connected && <div className="space-y-3">
            <p className="text-sm">Cuenta conectada: <strong>{strava.athleteName || "tu cuenta de Strava"}</strong></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Actividades este año</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.activities ?? 0).toLocaleString("es-CO")}</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Bicicleta</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.rideKm ?? 0).toLocaleString("es-CO", { maximumFractionDigits: 2 })} km</p></div>
              <div className="rounded-xl border p-3"><p className="text-xs text-muted-foreground">Caminata</p><p className="text-lg font-semibold tabular-nums">{(strava.summary?.walkMinutes ?? 0).toLocaleString("es-CO")} min</p></div>
            </div>
            <p className="text-xs text-muted-foreground">Última sincronización: {formatDate(strava.lastSyncedAt)}</p>
          </div>}
          <div className="flex flex-wrap items-center gap-2">
            {strava?.connected ? <>
              <Button size="sm" onClick={() => void syncStrava()} disabled={busy}><RefreshCw className={"mr-1.5 h-4 w-4 " + (busy ? "animate-spin" : "")} />{busy ? "Sincronizando…" : strava.nextPage && strava.nextPage > 1 ? "Continuar historial" : "Sincronizar actividades"}</Button>
              <Button size="sm" variant="outline" onClick={() => { if (window.confirm("¿Desconectar Strava? Las actividades ya importadas permanecerán en Deportes.")) void disconnectStrava(); }} disabled={busy}>Desconectar</Button>
            </> : strava?.configured && !strava?.needsMigration && !strava?.statusError ? <Button size="sm" onClick={() => void connectStrava()} disabled={busy || loading}><ExternalLink className="mr-1.5 h-4 w-4" />Conectar Strava</Button> : <span className="text-xs text-muted-foreground">{strava?.statusError ? "No se pudo verificar el estado." : "Faltan las credenciales de la aplicación Strava en el servidor."}</span>}
            <Button size="sm" variant="outline" onClick={() => void loadStatus()} disabled={loading || busy}><RefreshCw className="mr-1.5 h-4 w-4" />{loading ? "Comprobando…" : "Actualizar estado"}</Button>
          </div>
          <p className="text-xs text-muted-foreground">Cuando esté conectado, puedes importar tus actividades. Al desconectarlo, el historial ya importado se conserva en Deportes.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-slate-500/10 text-slate-500"><Watch className="h-6 w-6" /></span><div><h3 className="font-semibold">Garmin Connect</h3><p className="text-xs text-muted-foreground">Actividad y métricas del reloj</p></div></div>{statusPill(statusText(providerStatus.garmin), providerStatus.garmin ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Comparte actividades deportivas y, según el dispositivo y los permisos, métricas como pasos, frecuencia cardíaca, sueño y calorías.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">Los entrenamientos se mostrarían en Deportes y las métricas de bienestar en Salud.</p></div></div>
          <p className="text-sm text-muted-foreground">Garmin se detecta cuando Garmin Connect comparte sesiones deportivas con Health Connect y POS recibe al menos un registro de esa fuente. En Garmin Connect, habilita Health Connect desde sus ajustes de aplicaciones conectadas y luego autoriza la lectura en Personal OS para Android.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-rose-500/10 text-rose-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">Nike Run Club</h3><p className="text-xs text-muted-foreground">Registro de carreras y recorridos</p></div></div>{statusPill(statusText(providerStatus.nike), providerStatus.nike ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Registra tus carreras, distancia, duración, ritmo y recorridos GPS desde la aplicación de Nike.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, junto a las actividades de otras plataformas.</p></div></div>
          <p className="text-sm text-muted-foreground">Nike Run Club se conecta a POS a través de Strava. En Nike Run Club abre Perfil → Configuración → Socios → Strava y autoriza la vinculación. POS marcará Nike como conectado cuando reciba una actividad identificada como procedente de Nike; la conexión solo envía actividades nuevas después de vincular las cuentas.</p>
          <a href="https://support.strava.com/es/articles/15401850-nike-y-strava" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Ver cómo conectar Nike con Strava <ExternalLink className="h-3 w-3" /></a>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-500/10 text-blue-500"><Activity className="h-6 w-6" /></span><div><h3 className="font-semibold">adidas Running</h3><p className="text-xs text-muted-foreground">Historial deportivo de adidas / Runtastic</p></div></div>{statusPill(statusText(providerStatus.adidas), providerStatus.adidas ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Guarda carreras y otras sesiones deportivas, con distancia, duración, velocidad, frecuencia cardíaca y recorridos GPS cuando están disponibles.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Deportes, integradas en tu historial de actividades.</p></div></div>
          <p className="text-sm text-muted-foreground">adidas Running no ofrece una conexión OAuth directa disponible para POS. Exporta tus actividades en GPX o TCX y súbelas aquí; POS las agregará a Deportes sin duplicarlas.</p>
          <input ref={adidasFileInput} type="file" accept=".gpx,.tcx,application/gpx+xml,application/vnd.garmin.tcx+xml,application/xml,text/xml" className="sr-only" onChange={event => void importAdidasExport(event.target.files?.[0])} />
          <Button size="sm" variant="outline" onClick={() => adidasFileInput.current?.click()} disabled={adidasBusy}><ExternalLink className="mr-1.5 h-4 w-4" />{adidasBusy ? "Importando actividades…" : "Importar archivo GPX o TCX"}</Button>
          <a href="https://www.adidas.es/ayuda/adidas-runtastic/exportando-datos-cuenta" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Cómo exportar tus datos de adidas Running <ExternalLink className="h-3 w-3" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><HeartPulse className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Salud y dispositivos</h2><p className="text-xs text-muted-foreground">Sueño, pasos, frecuencia cardíaca, actividad y otros indicadores.</p></div></div>
        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Watch className="h-6 w-6" /></span><div><h3 className="font-semibold">Samsung Health / Galaxy Watch</h3><p className="text-xs text-muted-foreground">Datos de salud registrados por el teléfono y el reloj</p></div></div>{statusPill(statusText(providerStatus.samsungHealth), providerStatus.samsungHealth ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Reúne los registros que Samsung Health recibe de tu Galaxy Watch, como pasos, entrenamientos, sueño y frecuencia cardíaca, según lo que elijas compartir.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">Los entrenamientos en Deportes y las demás métricas compatibles en Salud.</p></div></div>
          <p className="text-sm text-muted-foreground">Samsung Health comparte algunos datos con Health Connect. Activa el permiso de ejercicio en Samsung Health → Ajustes → Health Connect y después pulsa Conectar en el apartado Health Connect de abajo. Samsung solo aparecerá como conectado cuando POS detecte registros procedentes de Samsung Health.</p>
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-500/10 text-emerald-600"><Smartphone className="h-6 w-6" /></span><div><h3 className="font-semibold">Health Connect (Android)</h3><p className="text-xs text-muted-foreground">Centro común de datos de salud del teléfono</p></div></div>{statusPill(statusText(providerStatus.healthConnect), providerStatus.healthConnect ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Reúne información que otras aplicaciones compatibles guardan en Android: pasos, ejercicios, sueño, nutrición, medidas corporales y signos vitales.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Salud y Deportes, según el tipo de registro que cada aplicación comparta.</p></div></div>
          <p className="text-sm text-muted-foreground">Health Connect es el punto común de Android. Personal OS solicita permiso de solo lectura para entrenamientos; importa fecha, disciplina, nombre y duración, y detecta si los registros vienen de Samsung Health o Garmin Connect. Los demás tipos de datos no se importan todavía.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void syncNativeHealthConnect(true)} disabled={healthConnectBusy}><Smartphone className={"mr-1.5 h-4 w-4 " + (healthConnectBusy ? "animate-pulse" : "")}/>{healthConnectBusy ? "Conectando…" : providerStatus.healthConnect ? "Actualizar Health Connect" : "Conectar Health Connect"}</Button>
            <Button size="sm" variant="outline" onClick={() => void syncNativeHealthConnect(false)} disabled={healthConnectBusy}>Comprobar conexión</Button>
          </div>
          {(typeof window === "undefined" || !(window as any).PersonalOSNative) && <p className="text-xs text-muted-foreground">Para autorizar esta conexión, abre POS desde la aplicación Personal OS en tu teléfono Android. El navegador del computador no puede solicitar permisos de Health Connect.</p>}
        </article>

        <article className="glass space-y-3 rounded-2xl p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-blue-500/10 text-blue-500"><Cloud className="h-6 w-6" /></span><div><h3 className="font-semibold">Google Health (Fitbit y Pixel Watch)</h3><p className="text-xs text-muted-foreground">Datos de salud asociados a tu cuenta de Google</p></div></div>{statusPill(statusText(providerStatus.googleHealth), providerStatus.googleHealth ? "good" : "muted")}</div>
          <div className="grid gap-3 sm:grid-cols-2"><div><p className="text-xs font-semibold">¿Para qué sirve?</p><p className="mt-1 text-sm text-muted-foreground">Permite compartir registros compatibles de dispositivos Fitbit y Google Pixel Watch, como actividad, pasos, sueño y otras métricas disponibles.</p></div><div><p className="text-xs font-semibold">¿Dónde aparecerían?</p><p className="mt-1 text-sm text-muted-foreground">En Salud y Deportes, sin mezclar los datos de tus distintas fuentes.</p></div></div>
          <p className="text-sm text-muted-foreground">Google Health usa OAuth de solo lectura para importar entrenamientos de Fitbit y Pixel Watch. Antes de conectar, vincula tu cuenta personal en la aplicación Google Health. POS verifica el vínculo con Google antes de cambiar el estado a Conectado y conserva el historial al desconectar.</p>
          <div className="flex flex-wrap items-center gap-2">
            {providerStatus.googleHealth
              ? <><Button size="sm" onClick={() => void syncGoogleHealth()} disabled={googleHealthBusy}>{googleHealthBusy?"Sincronizando…":"Sincronizar entrenamientos"}</Button><Button size="sm" variant="outline" onClick={() => void disconnectGoogleHealth()} disabled={googleHealthBusy}>Desconectar</Button></>
              : <Button size="sm" onClick={() => void connectGoogleHealth()} disabled={googleHealthBusy}>{googleHealthBusy?"Abriendo Google…":"Conectar Google Health"}</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Para habilitar la conexión agrega en Cloudflare los secretos GOOGLE_HEALTH_CLIENT_ID, GOOGLE_HEALTH_CLIENT_SECRET y GOOGLE_HEALTH_TOKEN_ENCRYPTION_KEY. En Google Cloud habilita Google Health API y registra como URI de redirección autorizada: https://pos.riwiswell.workers.dev/api/google-health/callback. El consentimiento debe ser External y tu cuenta personal debe estar en Test users mientras la app esté en pruebas.</p>
          <a href="https://developers.google.com/health/setup" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Configurar Google Health y OAuth <ExternalLink className="h-3 w-3" /></a>
        </article>
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><Cloud className="h-5 w-5 text-primary" /><div><h2 className="font-semibold">Fuentes de contenido</h2><p className="text-xs text-muted-foreground">Servicios que ayudan a completar fichas y portadas. No necesitan conectar una cuenta.</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Google Books</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Busca información bibliográfica y portadas sugeridas cuando agregas un libro.</p>
            <p className="text-xs text-muted-foreground">Los resultados se utilizan en Aprendizaje → Libros. No importa tu historial de lectura ni necesita acceso a tu cuenta de Google.</p>
            <a href="https://books.google.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Abrir Google Books <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Wikipedia</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Ayuda a encontrar imágenes de referencia y portadas para películas y videojuegos cuando agregas una ficha.</p>
            <p className="text-xs text-muted-foreground">Se utiliza en Entretenimiento y no lee ni modifica información de tus cuentas.</p>
            <a href="https://www.wikipedia.org/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">Abrir Wikipedia <ExternalLink className="h-3 w-3" /></a>
          </article>
          <article className="glass space-y-2 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">Steam Store</h3>{statusPill("Consulta automática", "good")}</div>
            <p className="text-sm text-muted-foreground">Busca fichas e imágenes oficiales de videojuegos para completar sus portadas.</p>
            <p className="text-xs text-muted-foreground">Se utiliza en Entretenimiento → Videojuegos. Es distinta de la conexión de biblioteca Steam: no consulta tus horas ni requiere autorizar una cuenta.</p>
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
