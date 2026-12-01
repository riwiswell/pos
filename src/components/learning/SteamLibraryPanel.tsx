import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock3, ExternalLink, Gamepad2, RefreshCw, Search, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

type SteamGame = {
  appid: number;
  name: string;
  playtime_forever: number;
  playtime_2weeks?: number;
  rtime_last_played?: number;
  img_icon_url?: string;
};
type SteamLibraryResponse = {
  steamId: string;
  game_count: number;
  total_playtime_minutes: number;
  games: SteamGame[];
  fetched_at: string;
};
type SteamAchievement = {
  apiname: string;
  name: string;
  description?: string;
  achieved: boolean;
  unlocktime?: number;
  icon?: string;
};
type SteamAchievementsResponse = {
  supported: boolean;
  message?: string;
  unlocked?: number;
  total?: number;
  achievements?: SteamAchievement[];
};
type AchievementState = {
  loading?: boolean;
  data?: SteamAchievementsResponse;
  error?: string;
};

async function steamRequest<T>(path: string): Promise<T> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error("Tu sesión del POS no está activa. Inicia sesión de nuevo.");
  const response = await fetch(path, {
    method: "GET",
    headers: { Accept: "application/json", Authorization: "Bearer " + data.session.access_token },
    cache: "no-store",
  });
  let payload: any = {};
  try { payload = await response.json(); } catch { /* handled below */ }
  if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Steam no pudo entregar los datos de tu cuenta.");
  return payload as T;
}

function formatHours(minutes: number) {
  const hours = Math.max(0, minutes) / 60;
  return hours.toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " h";
}
function formatLastPlayed(timestamp?: number) {
  if (!timestamp) return "Sin fecha de última partida";
  return new Date(timestamp * 1000).toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

export function SteamLibraryPanel() {
  const [games, setGames] = useState<SteamGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"hours" | "recent" | "name">("hours");
  const [achievements, setAchievements] = useState<Record<number, AchievementState>>({});

  const syncLibrary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await steamRequest<SteamLibraryResponse>("/api/steam/library");
      setGames(Array.isArray(result.games) ? result.games : []);
      setFetchedAt(result.fetched_at || new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar tu biblioteca de Steam.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void syncLibrary(); }, [syncLibrary]);

  const loadAchievements = async (appid: number) => {
    setAchievements((current) => ({ ...current, [appid]: { ...current[appid], loading: true, error: undefined } }));
    try {
      const result = await steamRequest<SteamAchievementsResponse>("/api/steam/achievements?appid=" + encodeURIComponent(String(appid)));
      setAchievements((current) => ({ ...current, [appid]: { data: result } }));
    } catch (cause) {
      setAchievements((current) => ({ ...current, [appid]: { error: cause instanceof Error ? cause.message : "No se pudieron consultar los logros." } }));
    }
  };

  const visibleGames = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("es");
    return [...games]
      .filter((game) => !term || game.name.toLocaleLowerCase("es").includes(term))
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
        if (sort === "recent") return (Number(b.rtime_last_played) || 0) - (Number(a.rtime_last_played) || 0) || b.playtime_forever - a.playtime_forever;
        return b.playtime_forever - a.playtime_forever || a.name.localeCompare(b.name, "es", { sensitivity: "base" });
      });
  }, [games, query, sort]);

  const totalMinutes = games.reduce((sum, game) => sum + Math.max(0, Number(game.playtime_forever) || 0), 0);
  const playedGames = games.filter((game) => Number(game.playtime_forever) > 0).length;

  return (
    <section className="space-y-4 rounded-2xl border border-[#1b2838]/25 bg-gradient-to-br from-[#171a21] via-[#1b2838] to-[#20364b] p-3 text-white shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#8bd0fa]"><Gamepad2 className="h-7 w-7" /></div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8bd0fa]">Cuenta conectada</p>
            <h2 className="text-lg font-semibold">Biblioteca de Steam</h2>
            <p className="text-xs text-slate-300">Juegos y tiempo jugado consultados directamente desde Steam.</p>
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
          <p className="mt-2 text-xs text-rose-100/80">Steam debe permitir que tu perfil y los detalles de tus juegos sean visibles públicamente para consultar esta información.</p>
          <a className="mt-2 inline-flex items-center gap-1 underline underline-offset-2" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer">Revisar privacidad de Steam <ExternalLink className="h-3 w-3" /></a>
        </div>
      )}

      {!error && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-xs text-slate-300">Juegos en Steam</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : games.length.toLocaleString("es-CO")}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-xs text-slate-300">Tiempo total registrado</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : formatHours(totalMinutes)}</p>
            </div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-white/5 p-3 sm:col-span-1">
              <p className="text-xs text-slate-300">Juegos con tiempo jugado</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{loading && games.length === 0 ? "…" : playedGames.toLocaleString("es-CO")}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar en tus juegos…" className="border-white/15 bg-[#101820] pl-9 text-white placeholder:text-slate-400" />
            </div>
            <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} className="h-10 rounded-md border border-white/15 bg-[#101820] px-3 text-sm text-white">
              <option value="hours">Más jugados</option>
              <option value="recent">Última partida</option>
              <option value="name">A–Z</option>
            </select>
          </div>

          {loading && games.length === 0 && <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300">Consultando tu biblioteca de Steam…</p>}
          {!loading && games.length === 0 && !error && <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300">Steam no devolvió juegos para este perfil.</p>}
          {games.length > 0 && visibleGames.length === 0 && <p className="rounded-xl bg-white/5 p-4 text-sm text-slate-300">No hay juegos que coincidan con la búsqueda.</p>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleGames.map((game) => {
              const achievementState = achievements[game.appid];
              const achievementData = achievementState?.data;
              const unlocked = Number(achievementData?.unlocked) || 0;
              const total = Number(achievementData?.total) || 0;
              const percentage = total > 0 ? Math.round((unlocked / total) * 100) : 0;
              return (
                <article key={game.appid} className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-[#111a23]">
                  <img
                    src={"https://cdn.akamai.steamstatic.com/steam/apps/" + game.appid + "/header.jpg"}
                    alt={"Portada de " + game.name}
                    loading="lazy"
                    className="h-auto w-full aspect-[460/215] object-cover"
                    onError={(event) => { event.currentTarget.style.visibility = "hidden"; }}
                  />
                  <div className="space-y-2 p-3">
                    <h3 className="line-clamp-2 min-h-10 text-sm font-semibold">{game.name}</h3>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                      <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 text-[#8bd0fa]" />{formatHours(Number(game.playtime_forever) || 0)}</span>
                      <span className="truncate">{formatLastPlayed(game.rtime_last_played)}</span>
                    </div>
                    {Number(game.playtime_2weeks) > 0 && <p className="text-xs text-slate-400">Últimas 2 semanas: {formatHours(Number(game.playtime_2weeks))}</p>}
                    <div className="border-t border-white/10 pt-2">
                      {!achievementData && !achievementState?.loading && (
                        <Button type="button" variant="ghost" size="sm" className="h-8 w-full justify-start px-1 text-[#8bd0fa] hover:bg-white/5 hover:text-white" onClick={() => void loadAchievements(game.appid)}>
                          <Trophy className="mr-1.5 h-4 w-4" />Consultar logros reales
                        </Button>
                      )}
                      {achievementState?.loading && <p className="text-xs text-slate-300">Consultando logros de Steam…</p>}
                      {achievementState?.error && <p className="text-xs text-rose-300">{achievementState.error}</p>}
                      {achievementData?.supported && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs"><span className="font-medium">Logros desbloqueados</span><span className="tabular-nums">{unlocked} / {total} · {percentage}%</span></div>
                          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-[#66c0f4]" style={{ width: percentage + "%" }} /></div>
                          {achievementData.achievements?.slice(0, 4).map((item) => (
                            <div key={item.apiname} className="flex items-center gap-2 text-xs">
                              {item.icon ? <img src={item.icon} alt="" className="h-7 w-7 rounded object-cover" loading="lazy" /> : <Trophy className="h-4 w-4 shrink-0 text-slate-400" />}
                              <div className="min-w-0 flex-1">
                                <p className={"truncate " + (item.achieved ? "text-white" : "text-slate-400")}>{item.name || item.apiname}</p>
                                {item.achieved && <p className="text-[10px] text-[#8bd0fa]">Desbloqueado</p>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {achievementData && !achievementData.supported && <p className="text-xs text-slate-400">{achievementData.message || "Este juego no publica logros consultables mediante Steam."}</p>}
                      {achievementData && <Button type="button" variant="ghost" size="sm" className="h-7 px-1 text-xs text-slate-400 hover:text-white" onClick={() => void loadAchievements(game.appid)}>Actualizar logros</Button>}
                    </div>
                    <a href={"https://store.steampowered.com/app/" + game.appid + "/"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white">Ficha en Steam <ExternalLink className="h-3 w-3" /></a>
                  </div>
                </article>
              );
            })}
          </div>
          {fetchedAt && <p className="text-[11px] text-slate-400">Datos consultados: {new Date(fetchedAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}. Las horas y los logros provienen de Steam; no son estimaciones del POS.</p>}
        </>
      )}
    </section>
  );
}
