import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Gamepad2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export type SteamGame = {
  appid: number;
  name: string;
  playtime_forever: number;
  playtime_disconnected?: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
  img_icon_url?: string;
  steamid?: string;
  accountLabel?: string;
  source?: "own" | "family";
  playable?: boolean;
  exclude_reason?: string;
  isDemo?: boolean;
};

export type SteamFamilyLibraryResponse = {
  steamId: string;
  accountLabel: string;
  familyName: string;
  familyMemberCount: number;
  game_count: number;
  games: SteamGame[];
  fetched_at: string;
};

export type SteamLibraryResponse = {
  steamId: string;
  game_count: number;
  total_playtime_minutes: number;
  games: SteamGame[];
  fetched_at: string;
};

export type SteamAchievement = {
  apiname: string;
  name: string;
  description?: string;
  achieved: boolean;
  unlocktime?: number;
  icon?: string;
};

export type SteamAchievementsResponse = {
  supported: boolean;
  message?: string;
  unlocked?: number;
  locked?: number;
  total?: number;
  achievements?: SteamAchievement[];
};

export type SteamAchievementState = {
  loading?: boolean;
  data?: SteamAchievementsResponse;
  error?: string;
};

class SteamApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = "SteamApiError";
    this.code = code;
  }
}

export async function requestSteamApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error("Tu sesión del POS no está activa. Inicia sesión de nuevo.");
  }
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("Authorization", "Bearer " + data.session.access_token);
  const response = await fetch(path, {
    ...init,
    method: init.method || "GET",
    headers,
    cache: "no-store",
  });
  let payload: any = {};
  try { payload = await response.json(); } catch { /* handled below */ }
  if (!response.ok) {
    throw new SteamApiError(typeof payload.error === "string" ? payload.error : "Steam no pudo entregar los datos de tu cuenta.", typeof payload.code === "string" ? payload.code : undefined);
  }
  return payload as T;
}

function formatSteamHours(minutes: number) {
  return (Math.max(0, minutes) / 60).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " h";
}

export function SteamLibraryPanel({ onLibraryLoaded }: { onLibraryLoaded?: (games: SteamGame[]) => void }) {
  const [games, setGames] = useState<SteamGame[]>([]);
  const [gameCount, setGameCount] = useState(0);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");

  const syncLibrary = useCallback(async () => {
    setLoading(true);
    setError("");
    setErrorCode("");
    try {
      const result = await requestSteamApi<SteamLibraryResponse>("/api/steam/library");
      const library = Array.isArray(result.games) ? result.games : [];
      setGames(library);
      setGameCount(Number(result.game_count) || library.length);
      setTotalMinutes(Number(result.total_playtime_minutes) || 0);
      setFetchedAt(result.fetched_at || new Date().toISOString());
      onLibraryLoaded?.(library);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar tu biblioteca de Steam.");
      setErrorCode(cause instanceof SteamApiError ? cause.code || "" : "");
    } finally {
      setLoading(false);
    }
  }, [onLibraryLoaded]);

  useEffect(() => { void syncLibrary(); }, [syncLibrary]);

  const playedGames = games.filter((game) => Number(game.playtime_forever) + Number(game.playtime_disconnected || 0) > 0).length;

  return (
    <section className="space-y-3 rounded-2xl border border-[#1b2838]/25 bg-gradient-to-br from-[#171a21] via-[#1b2838] to-[#20364b] p-3 text-white shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#8bd0fa]"><Gamepad2 className="h-7 w-7" /></div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8bd0fa]">Cuenta conectada</p>
            <h2 className="text-lg font-semibold">Biblioteca de Steam</h2>
            <p className="text-xs text-slate-300">Tus juegos se integran con los registros manuales, sin crear títulos duplicados.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href="https://steamcommunity.com/profiles/76561199548249989/" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/20 px-3 text-sm text-white hover:bg-white/10">
            Perfil <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <Button type="button" size="sm" onClick={() => void syncLibrary()} disabled={loading} className="bg-[#66c0f4] text-[#10202e] hover:bg-[#8bd0fa]">
            <RefreshCw className={"mr-1.5 h-4 w-4 " + (loading ? "animate-spin" : "")} />{loading ? "Consultando…" : "Sincronizar Steam"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300/30 bg-rose-950/40 p-3 text-sm text-rose-100">
          <p className="font-medium">No se pudo importar tu biblioteca.</p>
          <p className="mt-1">{error}</p>
          {errorCode === "steam_api_key_invalid" ? (
            <>
              <p className="mt-2 text-xs text-rose-100/80">La clave Web API guardada en Cloudflare fue rechazada. Registra una clave nueva o activa y reemplaza el secreto STEAM_API_KEY del Worker pos. No compartas esa clave en el chat ni la guardes en el código.</p>
              <a className="mt-2 inline-flex items-center gap-1 underline underline-offset-2" href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noreferrer">Administrar clave API de Steam <ExternalLink className="h-3 w-3" /></a>
            </>
          ) : errorCode === "steam_profile_private" ? (
            <>
              <p className="mt-2 text-xs text-rose-100/80">Steam debe permitir que tu perfil y los detalles de juegos sean visibles públicamente.</p>
              <a className="mt-2 inline-flex items-center gap-1 underline underline-offset-2" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer">Revisar privacidad de Steam <ExternalLink className="h-3 w-3" /></a>
            </>
          ) : null}
        </div>
      )}

      {!error && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-xs text-slate-300">Juegos en Steam</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : gameCount.toLocaleString("es-CO")}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-xs text-slate-300">Tiempo total registrado</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : formatSteamHours(totalMinutes)}</p>
            </div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3 sm:col-span-1">
              <p className="text-xs text-slate-300">Juegos con tiempo jugado</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : playedGames.toLocaleString("es-CO")}</p>
            </div>
          </div>
          {fetchedAt && <p className="text-[11px] text-slate-400">Última sincronización: {new Date(fetchedAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}. Los títulos aparecen una sola vez en la biblioteca inferior.</p>}
          {loading && games.length === 0 && <p className="text-xs text-slate-300">Consultando tu biblioteca y vinculando tus juegos…</p>}
        </>
      )}
    </section>
  );
}
