import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, RefreshCw, Search, ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  requestSteamApi,
  type SteamFamilyLibraryResponse,
  type SteamGame,
  type SteamLibraryResponse,
} from "@/components/learning/SteamLibraryPanel";

type Props = {
  alreadyImportedAppIds: number[];
  onImportSelected: (games: SteamGame[]) => Promise<void>;
};

function steamMinutes(game: SteamGame) {
  return Math.max(0, Number(game.playtime_forever) || 0) + Math.max(0, Number(game.playtime_disconnected) || 0);
}

function formatPlaytime(minutes: number) {
  if (minutes <= 0) return "Sin tiempo";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours > 0 ? hours + " h " + rest + " min" : rest + " min";
}

export function SteamSecondaryLibraryPanel({ alreadyImportedAppIds, onImportSelected }: Props) {
  const [games, setGames] = useState<SteamGame[]>([]);
  const [familyGames, setFamilyGames] = useState<SteamGame[] | null>(null);
  const [familyName, setFamilyName] = useState("");
  const [familyMemberCount, setFamilyMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [familyLoading, setFamilyLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [familyError, setFamilyError] = useState("");
  const [query, setQuery] = useState("");
  const [webApiToken, setWebApiToken] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [fetchedAt, setFetchedAt] = useState("");
  const [familyFetchedAt, setFamilyFetchedAt] = useState("");

  const imported = useMemo(() => new Set(alreadyImportedAppIds), [alreadyImportedAppIds]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await requestSteamApi<SteamLibraryResponse>("/api/steam/library?source=brother");
      setGames(Array.isArray(result.games) ? result.games : []);
      setFetchedAt(result.fetched_at || new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo consultar la biblioteca propia de esta cuenta.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const connectFamilyLibrary = async () => {
    const token = webApiToken.trim();
    if (!token) {
      setFamilyError("Pega el valor webapi_token obtenido desde la sesión de Steam de mcdowell_kurumi.");
      return;
    }
    setWebApiToken("");
    setFamilyLoading(true);
    setFamilyError("");
    try {
      const result = await requestSteamApi<SteamFamilyLibraryResponse>("/api/steam/family-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const library = Array.isArray(result.games) ? result.games : [];
      setFamilyGames(library);
      setFamilyName(result.familyName || "Steam Families");
      setFamilyMemberCount(Number(result.familyMemberCount) || 0);
      setFamilyFetchedAt(result.fetched_at || new Date().toISOString());
      setSelected(new Set());
    } catch (cause) {
      setFamilyError(cause instanceof Error ? cause.message : "No se pudo consultar Steam Families.");
    } finally {
      setFamilyLoading(false);
    }
  };

  const visibleGames = familyGames ?? games;
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("es");
    return [...visibleGames]
      .filter(game => !term || game.name.toLocaleLowerCase("es").includes(term))
      .sort((a, b) => steamMinutes(b) - steamMinutes(a) || a.name.localeCompare(b.name, "es"));
  }, [visibleGames, query]);

  const selectable = filtered.filter(game => !imported.has(game.appid));
  const selectedGames = visibleGames.filter(game => selected.has(game.appid) && !imported.has(game.appid));

  const toggle = (appid: number, checked: boolean) => {
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(appid);
      else next.delete(appid);
      return next;
    });
  };

  const importGames = async () => {
    if (!selectedGames.length) return;
    setImporting(true);
    try {
      await onImportSelected(selectedGames);
      setSelected(new Set());
    } finally {
      setImporting(false);
    }
  };

  const ownCount = familyGames?.filter(game => game.source !== "family").length ?? 0;
  const sharedCount = familyGames?.filter(game => game.source === "family").length ?? 0;

  return (
    <section className="space-y-3 rounded-2xl border border-[#1b2838]/20 bg-gradient-to-br from-[#171a21] via-[#1b2838] to-[#20364b] p-3 text-white shadow-sm sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#8bd0fa]"><ShieldCheck className="h-6 w-6" /></div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#8bd0fa]">Biblioteca adicional · solo tu POS</p>
            <h3 className="font-semibold">mcdowell_kurumi</h3>
            <p className="text-xs text-slate-300">
              {familyGames
                ? familyGames.length.toLocaleString("es-CO") + " juegos en Steam Families · " + ownCount + " propios · " + sharedCount + " compartidos"
                : loading ? "Consultando juegos propios…" : games.length.toLocaleString("es-CO") + " juegos propios detectados"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" className="border-white/25 bg-white/5 text-white hover:bg-white/10" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={"mr-1.5 h-4 w-4 " + (loading ? "animate-spin" : "")} />{loading ? "Consultando…" : "Actualizar propios"}
          </Button>
          <a href="https://steamcommunity.com/profiles/76561198869346814/" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-white/25 px-3 text-sm text-white hover:bg-white/10">Perfil <ExternalLink className="ml-1.5 h-3.5 w-3.5" /></a>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-300/30 bg-rose-950/40 p-3 text-sm text-rose-100">{error}</div>}

      <div className="space-y-2 rounded-xl border border-[#66c0f4]/20 bg-black/15 p-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#8bd0fa]" />
          <p className="text-sm font-semibold">Incluir juegos compartidos de Steam Families</p>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Steam ofrece los juegos prestados mediante otra consulta, que requiere un token temporal de la cuenta mcdowell_kurumi.
          El token se usa únicamente durante esta consulta y POS no lo guarda.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-300">
          <li>Inicia sesión en Steam con la cuenta <strong>mcdowell_kurumi</strong> en el navegador.</li>
          <li>Abre <a className="text-[#8bd0fa] underline underline-offset-2" href="https://store.steampowered.com/pointssummary/ajaxgetasyncconfig" target="_blank" rel="noreferrer">esta página de Steam</a>.</li>
          <li>Busca el campo <code className="rounded bg-white/10 px-1 py-0.5">webapi_token</code> y copia solo su valor completo.</li>
          <li>Pégalo aquí y pulsa «Consultar biblioteca familiar».</li>
        </ol>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); void connectFamilyLibrary(); }}>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={webApiToken}
            onChange={event => setWebApiToken(event.target.value)}
            placeholder="Pega aquí el webapi_token de Steam"
            aria-label="Token temporal de Steam Families"
            className="min-w-0 border-white/15 bg-white/10 text-white placeholder:text-slate-400"
            disabled={familyLoading}
          />
          <Button type="submit" size="sm" disabled={familyLoading || !webApiToken.trim()} className="shrink-0">
            {familyLoading ? <><RefreshCw className="mr-1.5 h-4 w-4 animate-spin" />Consultando…</> : "Consultar biblioteca familiar"}
          </Button>
        </form>
        {familyError && <p className="text-xs text-rose-200">{familyError}</p>}
        {familyGames && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span>{familyName} · {familyMemberCount} miembros · {ownCount} propios y {sharedCount} compartidos</span>
          <span>{familyFetchedAt ? "Consulta: " + new Date(familyFetchedAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : ""}</span>
        </div>}
        <p className="text-[10px] text-slate-400">No compartas ese token por el chat. Se vacía del campo al iniciar la consulta y no se almacena en tu POS.</p>
      </div>

      {!error && visibleGames.length > 0 && <>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={event => setQuery(event.target.value)} placeholder={familyGames ? "Buscar en toda la biblioteca familiar…" : "Buscar un juego propio…"} className="border-white/15 bg-white/10 pl-9 text-white placeholder:text-slate-400" />
          </div>
          <span className="text-xs text-slate-300">{imported.size} vinculados · {selectedGames.length} seleccionados</span>
        </div>
        <div className="max-h-[420px] space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/10 p-1">
          {filtered.map(game => {
            const isImported = imported.has(game.appid);
            const isSelected = selected.has(game.appid) && !isImported;
            return (
              <label key={game.appid} className={"flex cursor-pointer items-center gap-3 rounded-lg p-2 transition " + (isImported ? "opacity-55" : "hover:bg-white/10")}>
                <input type="checkbox" checked={isSelected} disabled={isImported || loading || familyLoading || importing} onChange={event => toggle(game.appid, event.target.checked)} className="h-4 w-4 shrink-0 accent-sky-400" />
                <img src={"https://cdn.akamai.steamstatic.com/steam/apps/" + game.appid + "/capsule_184x69.jpg"} alt="" loading="lazy" className="h-10 w-[74px] shrink-0 rounded bg-slate-800 object-cover" />
                <span className="min-w-0 flex-1 text-sm">
                  {game.name}
                  <span className="block text-[11px] text-slate-400">
                    {isImported ? "Vinculado a tu ficha" : familyGames ? (game.source === "family" ? "Compartido por la familia" : "Propio de mcdowell_kurumi") : "AppID " + game.appid}
                    {game.playable === false ? " · No disponible para jugar" : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums text-slate-300">{formatPlaytime(steamMinutes(game))}</span>
              </label>
            );
          })}
          {filtered.length === 0 && <p className="p-4 text-center text-sm text-slate-300">No hay juegos que coincidan con la búsqueda.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-slate-400">{familyGames ? familyGames.length + " juegos en el catálogo familiar" : fetchedAt ? "Consulta: " + new Date(fetchedAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : ""}</p>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" className="text-slate-200 hover:bg-white/10 hover:text-white" disabled={!selectable.length || importing || familyLoading} onClick={() => setSelected(current => {
              const next = new Set(current);
              for (const game of selectable) next.add(game.appid);
              return next;
            })}>Seleccionar visibles</Button>
            <Button type="button" size="sm" disabled={!selectedGames.length || importing || familyLoading} onClick={() => void importGames()}>
              {importing ? "Vinculando…" : <><Check className="mr-1 h-4 w-4" />Vincular seleccionados ({selectedGames.length})</>}
            </Button>
          </div>
        </div>
        <p className="text-[10px] text-slate-400">Los juegos propios y compartidos se vinculan a tus fichas sin mezclar los tiempos de ambas cuentas.</p>
      </>}
      {!loading && !error && visibleGames.length === 0 && <p className="rounded-lg bg-white/5 p-3 text-sm text-slate-300">Steam no devolvió juegos propios para esta cuenta. Conecta Steam Families si la cuenta participa en una familia.</p>}
    </section>
  );
}
