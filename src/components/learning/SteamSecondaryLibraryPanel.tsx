import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ExternalLink, RefreshCw, Search, ShieldCheck, Users, Clipboard, FileUp, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  requestSteamApi,
  type SteamGame,
  type SteamLibraryResponse,
} from "@/components/learning/SteamLibraryPanel";

type Props = {
  alreadyImportedAppIds: number[];
  onImportSelected: (games: SteamGame[]) => Promise<void>;
  onHide: () => Promise<void>;
};

const SECONDARY_STEAM_ID = "76561198869346814";

// The code runs inside the authenticated Steam Store page. It exports game
// metadata only; Steam session cookies and authentication tokens stay in Steam.
const STEAM_FAMILY_BOOKMARKLET = String.raw`javascript:(async()=>{const target="76561198869346814";let box=null,msg=null,linkBox=null,objectUrl="";const show=s=>{if(!box){box=document.createElement("div");box.style.cssText="position:fixed;z-index:2147483647;top:16px;right:16px;width:min(440px,calc(100vw - 32px));padding:16px;border:1px solid #66c0f4;border-radius:12px;background:#171a21;color:#fff;font:14px/1.45 Arial,sans-serif;box-shadow:0 8px 32px #0009";const title=document.createElement("div");title.textContent="POS · Steam Families C";title.style.cssText="font-weight:700;color:#8bd0fa;margin-bottom:8px";msg=document.createElement("div");msg.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere";box.append(title,msg);document.body.append(box)}msg.textContent=s;console.log("[POS Steam Families]",s)};const fail=e=>{const m=e&&e.message?e.message:String(e);show("No se pudo exportar.\n"+m);alert("POS Steam Families: "+m)};try{show("Marcador C activo. Comprobando la sesión de Steam…");if(location.hostname!=="store.steampowered.com")throw Error("Abre https://store.steampowered.com/ en esta misma pestaña y vuelve a pulsar el marcador.");let userInfo={};const config=document.querySelector("#application_config")||document.querySelector("[data-userinfo]");try{userInfo=JSON.parse(config?.getAttribute("data-userinfo")||"{}")}catch{}const rawSid=userInfo.steamid||window.g_steamID||window.g_steamID64||"";const sid=String(rawSid);const label=(document.querySelector("#account_pulldown")?.textContent||"").replace(/\s+/g," ").trim();if(sid?sid!==target:!/Akari Toussaint/i.test(label))throw Error("La pestaña no parece estar conectada como Akari Toussaint (mcdowell_kurumi). Cuenta detectada: "+(label||sid||"sin identificar")+".");const v=n=>{let a=[];n=BigInt(n);do{let b=Number(n&127n);n>>=7n;if(n)b|=128;a.push(b)}while(n);return a};const tag=(f,w)=>v(BigInt(f*8+w));const vf=(f,n)=>[...tag(f,0),...v(n)];const ff=(f,n)=>{let a=[...tag(f,1)],x=BigInt(n);for(let i=0;i<8;i++){a.push(Number(x&255n));x>>=8n}return a};const sf=(f,s)=>{let b=[...new TextEncoder().encode(s)];return [...tag(f,2),...v(b.length),...b]};const parse=b=>{let i=0;const read=()=>{let n=0n,s=0n;for(let k=0;k<10;k++){if(i>=b.length)throw Error("Respuesta Protobuf incompleta.");let x=b[i++];n|=BigInt(x&127)<<s;if(!(x&128))return n;s+=7n}throw Error("Varint inválido.")};const out=[];while(i<b.length){const t=Number(read()),f=t>>>3,w=t&7;if(!f)throw Error("Campo Protobuf inválido.");if(w===0)out.push({f,w,v:read()});else if(w===1){if(i+8>b.length)throw Error("Respuesta incompleta.");let n=0n;for(let k=0;k<8;k++)n|=BigInt(b[i++])<<BigInt(k*8);out.push({f,w,v:n})}else if(w===2){const len=Number(read());if(!Number.isSafeInteger(len)||len<0||i+len>b.length)throw Error("Longitud Protobuf inválida.");out.push({f,w,v:b.slice(i,i+len)});i+=len}else if(w===5){i+=4;if(i>b.length)throw Error("Respuesta incompleta.")}else throw Error("Tipo Protobuf no compatible.")}return out};const text=f=>f?.w===2?new TextDecoder().decode(f.v):"";const b64=b=>btoa(String.fromCharCode(...b));const call=async(method,bytes)=>{show("Conectado como Akari. Consultando "+method+"… (máximo 20 segundos)");const u=new URL("/um/FamilyGroups/"+method+"/",location.origin);u.searchParams.set("input_protobuf_encoded",b64(bytes));const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);try{const r=await fetch(u,{credentials:"include",cache:"no-store",signal:controller.signal,headers:{Accept:"application/octet-stream"}});const body=new Uint8Array(await r.arrayBuffer());const er=r.headers.get("x-eresult");const detail=r.headers.get("x-error_message")||"";if(!r.ok||er!=="1")throw Error(method+" respondió HTTP "+r.status+" y EResult "+(er||"ausente")+(detail?". "+detail:"")+". Comprueba la sesión de Steam.");if(!body.length)throw Error(method+" respondió sin datos. Puede que Steam haya caducado la sesión.");return parse(body)}catch(e){if(e?.name==="AbortError")throw Error(method+" no respondió en 20 segundos. La petición quedó bloqueada o Steam no contestó.");throw e}finally{clearTimeout(timer)}};const family=await call("GetFamilyGroupForUser",[...vf(1,BigInt(target)),...vf(2,1)]);const groupId=family.find(x=>x.f===1&&x.w===0)?.v;const notMember=family.find(x=>x.f===2&&x.w===0)?.v===1n;if(!groupId||notMember)throw Error("Steam respondió, pero mcdowell_kurumi no aparece en un grupo de Steam Families (o la respuesta no contiene el grupo).");const groupField=family.find(x=>x.f===8&&x.w===2);const group=groupField?parse(groupField.v):[];const familyName=text(group.find(x=>x.f===1&&x.w===2))||"Steam Families";const memberCount=group.filter(x=>x.f===2&&x.w===2).length;const request=[...ff(1,groupId),...vf(2,1),...vf(3,1),...sf(5,"english"),...vf(6,10000),...vf(7,0),...ff(8,BigInt(target))];const library=await call("GetSharedLibraryApps",request);show("Steam respondió. Procesando la biblioteca familiar…");const games=library.filter(x=>x.f===1&&x.w===2).map(item=>{const fields=parse(item.v);const appid=Number(fields.find(x=>x.f===1&&x.w===0)?.v||0n);const owners=[];for(const owner of fields.filter(x=>x.f===2&&(x.w===1||x.w===2))){if(owner.w===1)owners.push(owner.v.toString());else for(let i=0;i+8<=owner.v.length;i+=8){let n=0n;for(let k=0;k<8;k++)n|=BigInt(owner.v[i+k])<<BigInt(k*8);owners.push(n.toString())}}const reason=Number(fields.find(x=>x.f===10&&x.w===0)?.v||0n);return{appid,name:text(fields.find(x=>x.f===6&&x.w===2))||("Juego "+appid),playtime_forever:Number(fields.find(x=>x.f===13&&x.w===0)?.v||0n),playtime_disconnected:0,playtime_2weeks:0,rtime_last_played:Number(fields.find(x=>x.f===12&&x.w===0)?.v||0n),steamid:target,accountLabel:"mcdowell_kurumi",source:owners.includes(target)?"own":"family",playable:reason===0,exclude_reason:reason===0?"":"Restricción de Steam (código "+reason+")"}}).filter(g=>Number.isSafeInteger(g.appid)&&g.appid>0);games.sort((a,b)=>a.name.localeCompare(b.name,"es",{sensitivity:"base"}));if(!games.length)throw Error("El grupo fue encontrado, pero Steam devolvió 0 juegos. No se creó el archivo.");const data={steamId:target,accountLabel:"mcdowell_kurumi",familyName,familyMemberCount:memberCount,game_count:games.length,games,fetched_at:new Date().toISOString()};const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(blob);if(!linkBox){linkBox=document.createElement("div");linkBox.style.cssText="margin-top:12px;padding-top:10px;border-top:1px solid #ffffff33";box.append(linkBox)}const download=document.createElement("a");download.href=objectUrl;download.download="steam-families-akari.json";download.textContent="Descargar steam-families-akari.json";download.style.cssText="display:block;padding:10px 12px;border-radius:8px;background:#66c0f4;color:#10202e;font-weight:700;text-align:center;text-decoration:none";linkBox.replaceChildren(download);show("Exportación lista: "+games.length+" juegos de "+familyName+". Pulsa el botón azul para descargar el archivo.");}catch(e){fail(e)}})();`.trim();

function steamMinutes(game: SteamGame) {
  return Math.max(0, Number(game.playtime_forever) || 0) + Math.max(0, Number(game.playtime_disconnected) || 0);
}

function formatPlaytime(minutes: number) {
  if (minutes <= 0) return "Sin tiempo";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours > 0 ? hours + " h " + rest + " min" : rest + " min";
}

type SteamFamilyExport = {
  steamId: string;
  accountLabel?: string;
  familyName?: string;
  familyMemberCount?: number;
  game_count?: number;
  fetched_at?: string;
  games: SteamGame[];
};

export function SteamSecondaryLibraryPanel({ alreadyImportedAppIds, onImportSelected, onHide }: Props) {
  const [games, setGames] = useState<SteamGame[]>([]);
  const [familyGames, setFamilyGames] = useState<SteamGame[] | null>(null);
  const [familyName, setFamilyName] = useState("");
  const [familyMemberCount, setFamilyMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [familyLoading, setFamilyLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [familyError, setFamilyError] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [fetchedAt, setFetchedAt] = useState("");
  const [familyFetchedAt, setFamilyFetchedAt] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const copyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(STEAM_FAMILY_BOOKMARKLET);
      setCopied(true);
      setFamilyError("");
    } catch {
      setFamilyError("Chrome no permitió copiar el marcador. Intenta copiar el código desde el botón del navegador.");
    }
  };

  const loadFamilyExport = async (file?: File) => {
    if (!file) return;
    setFamilyLoading(true);
    setFamilyError("");
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("El archivo supera el límite de 8 MB.");
      const payload = JSON.parse(await file.text()) as SteamFamilyExport;
      if (payload?.steamId !== SECONDARY_STEAM_ID || !Array.isArray(payload.games)) {
        throw new Error("El archivo no corresponde a la biblioteca de mcdowell_kurumi o no tiene un formato válido.");
      }
      const cleanGames = payload.games.map((game) => {
        const appid = Number(game?.appid);
        const name = String(game?.name || "").trim();
        if (!Number.isSafeInteger(appid) || appid <= 0 || !name) throw new Error("El archivo contiene un juego con datos inválidos.");
        return {
          appid,
          name,
          playtime_forever: Math.max(0, Number(game.playtime_forever) || 0),
          playtime_disconnected: Math.max(0, Number(game.playtime_disconnected) || 0),
          playtime_2weeks: Math.max(0, Number(game.playtime_2weeks) || 0),
          rtime_last_played: Math.max(0, Number(game.rtime_last_played) || 0),
          steamid: SECONDARY_STEAM_ID,
          accountLabel: "mcdowell_kurumi",
          source: game.source === "family" ? "family" as const : "own" as const,
          playable: game.playable !== false,
          exclude_reason: typeof game.exclude_reason === "string" ? game.exclude_reason.slice(0, 120) : "",
        } satisfies SteamGame;
      });
      if (!cleanGames.length) throw new Error("El archivo no contiene juegos para importar.");
      setFamilyGames(cleanGames);
      setFamilyName(String(payload.familyName || "Steam Families").slice(0, 100));
      setFamilyMemberCount(Math.max(0, Number(payload.familyMemberCount) || 0));
      setFamilyFetchedAt(String(payload.fetched_at || new Date().toISOString()));
      setSelected(new Set());
    } catch (cause) {
      setFamilyError(cause instanceof Error ? cause.message : "No se pudo leer el archivo exportado por Steam.");
    } finally {
      setFamilyLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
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

  const hidePanel = async () => {
    setHiding(true);
    try { await onHide(); }
    finally { setHiding(false); }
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
          <Button type="button" size="sm" variant="ghost" className="text-slate-200 hover:bg-white/10 hover:text-white" disabled={hiding} onClick={() => void hidePanel()}>
            <EyeOff className="mr-1.5 h-4 w-4" />{hiding ? "Ocultando…" : "Ocultar sección"}
          </Button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-300/30 bg-rose-950/40 p-3 text-sm text-rose-100">{error}</div>}

      <div className="space-y-3 rounded-xl border border-[#66c0f4]/20 bg-black/15 p-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-[#8bd0fa]" />
          <p className="text-sm font-semibold">Conectar Steam Families sin compartir credenciales</p>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Steam ahora consulta las bibliotecas familiares desde una página autenticada de su propia tienda. El POS no puede leer las cookies de Chrome, así que usarás un marcador que ejecuta la consulta dentro de Steam y descarga solamente los datos de los juegos. No se envían contraseñas, cookies ni tokens al POS.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-300">
          <li>Pulsa <strong>Copiar marcador de diagnóstico (versión C)</strong>. Crea un marcador NUEVO llamado <strong>Exportar Steam Families C</strong>; no reutilices el anterior.</li>
          <li>En Chrome, muestra la barra de marcadores con <kbd className="rounded bg-white/10 px-1">Ctrl + Shift + B</kbd>. Haz clic derecho sobre esa barra y elige <strong>Añadir página</strong>.</li>
          <li>Nómbrala <strong>Exportar Steam Families C</strong> y pega el código copiado en el campo URL. Guarda el marcador.</li>
          <li>Abre la <a className="text-[#8bd0fa] underline underline-offset-2" href="https://store.steampowered.com/" target="_blank" rel="noreferrer">Tienda de Steam</a> donde ya aparece Akari Toussaint y pulsa el marcador. Verás un panel de progreso. Cuando termine, pulsa el botón azul para descargar <code className="rounded bg-white/10 px-1">steam-families-akari.json</code>.</li>
          <li>Regresa al POS y carga ese archivo aquí abajo.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => void copyBookmarklet()}>
            <Clipboard className="mr-1.5 h-4 w-4" />{copied ? "Marcador C copiado" : "Copiar marcador de diagnóstico (versión C)"}
          </Button>
          <Button type="button" size="sm" variant="outline" className="border-white/25 bg-white/5 text-white hover:bg-white/10" disabled={familyLoading} onClick={() => fileInputRef.current?.click()}>
            <FileUp className="mr-1.5 h-4 w-4" />{familyLoading ? "Leyendo archivo…" : "Cargar archivo de Steam"}
          </Button>
          <input ref={fileInputRef} type="file" accept=".json,application/json" className="hidden" onChange={event => void loadFamilyExport(event.target.files?.[0])} />
        </div>
        {familyError && <p className="text-xs text-rose-200">{familyError}</p>}
        {familyGames && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span>{familyName} · {familyMemberCount} miembros · {ownCount} propios y {sharedCount} compartidos</span>
          <span>{familyFetchedAt ? "Exportación: " + new Date(familyFetchedAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : ""}</span>
        </div>}
        <p className="text-[10px] text-slate-400">El archivo contiene nombres, AppID y tiempos de juego. La sesión de Steam permanece en Chrome; el POS solo recibe el archivo de biblioteca que tú eliges cargar.</p>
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
                    {game.exclude_reason ? " · " + game.exclude_reason : ""}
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
      {!loading && !error && visibleGames.length === 0 && <p className="rounded-lg bg-white/5 p-3 text-sm text-slate-300">Steam no devolvió juegos propios para esta cuenta. Exporta el catálogo familiar si participa en Steam Families.</p>}
    </section>
  );
}
