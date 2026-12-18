import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestSteamApi, type SteamGame, type SteamLibraryResponse } from "@/components/learning/SteamLibraryPanel";

type Props = {
  alreadyImportedAppIds: number[];
  onImportSelected: (games: SteamGame[]) => Promise<void>;
};
function steamMinutes(game:SteamGame){
  return Math.max(0,Number(game.playtime_forever)||0)+Math.max(0,Number(game.playtime_disconnected)||0);
}
function formatPlaytime(minutes:number){
  if(minutes<=0)return "Sin tiempo";
  const hours=Math.floor(minutes/60),rest=minutes%60;
  return hours>0?hours+" h "+rest+" min":rest+" min";
}
export function SteamSecondaryLibraryPanel({alreadyImportedAppIds,onImportSelected}:Props){
  const[games,setGames]=useState<SteamGame[]>([]);
  const[loading,setLoading]=useState(true);
  const[importing,setImporting]=useState(false);
  const[error,setError]=useState("");
  const[query,setQuery]=useState("");
  const[selected,setSelected]=useState<Set<number>>(new Set());
  const[fetchedAt,setFetchedAt]=useState("");
  const imported=useMemo(()=>new Set(alreadyImportedAppIds),[alreadyImportedAppIds]);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const result=await requestSteamApi<SteamLibraryResponse>("/api/steam/library?source=brother");
      setGames(Array.isArray(result.games)?result.games:[]);
      setFetchedAt(result.fetched_at||new Date().toISOString());
    }catch(cause){
      setError(cause instanceof Error?cause.message:"No se pudo consultar la biblioteca adicional.");
    }finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);
  const filtered=useMemo(()=>{
    const term=query.trim().toLocaleLowerCase("es");
    return [...games].filter(game=>!term||game.name.toLocaleLowerCase("es").includes(term))
      .sort((a,b)=>steamMinutes(b)-steamMinutes(a)||a.name.localeCompare(b.name));
  },[games,query]);
  const selectable=filtered.filter(game=>!imported.has(game.appid));
  const selectedGames=games.filter(game=>selected.has(game.appid)&&!imported.has(game.appid));
  const toggle=(appid:number,checked:boolean)=>{
    setSelected(current=>{
      const next=new Set(current);
      if(checked)next.add(appid);else next.delete(appid);
      return next;
    });
  };
  const importGames=async()=>{
    if(!selectedGames.length)return;
    setImporting(true);
    try{await onImportSelected(selectedGames);setSelected(new Set());}
    finally{setImporting(false);}
  };
  return <section className="space-y-3 rounded-2xl border border-[#1b2838]/20 bg-gradient-to-br from-[#171a21] via-[#1b2838] to-[#20364b] p-3 text-white shadow-sm sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-[#8bd0fa]"><ShieldCheck className="h-6 w-6"/></div>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#8bd0fa]">Biblioteca adicional · solo tu POS</p>
          <h3 className="font-semibold">mcdowell_kurumi</h3>
          <p className="text-xs text-slate-300">{loading?"Consultando biblioteca…":games.length.toLocaleString("es-CO")+" juegos disponibles · "+games.filter(game=>steamMinutes(game)>0).length+" con tiempo jugado"}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="border-white/25 bg-white/5 text-white hover:bg-white/10" disabled={loading} onClick={()=>void load()}>
          <RefreshCw className={"mr-1.5 h-4 w-4 "+(loading?"animate-spin":"")}/>{loading?"Consultando…":"Actualizar"}
        </Button>
        <a href="https://steamcommunity.com/profiles/76561198869346814/" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-white/25 px-3 text-sm text-white hover:bg-white/10">Perfil</a>
      </div>
    </div>
    {error&&<div className="rounded-xl border border-rose-300/30 bg-rose-950/40 p-3 text-sm text-rose-100">{error}<p className="mt-1 text-xs text-rose-100/80">Steam debe permitir que el perfil y los detalles de juegos de esta cuenta sean públicos.</p></div>}
    {!error&&games.length>0&&<>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/>
          <Input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Buscar un juego de esta cuenta…" className="border-white/15 bg-white/10 pl-9 text-white placeholder:text-slate-400"/>
        </div>
        <span className="text-xs text-slate-300">{imported.size} vinculados · {selectedGames.length} seleccionados</span>
      </div>
      <div className="max-h-[420px] space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-black/10 p-1">
        {filtered.map(game=>{
          const isImported=imported.has(game.appid);
          const isSelected=selected.has(game.appid)&&!isImported;
          return <label key={game.appid} className={"flex cursor-pointer items-center gap-3 rounded-lg p-2 transition "+(isImported?"opacity-55":"hover:bg-white/10")}>
            <input type="checkbox" checked={isSelected} disabled={isImported||loading||importing} onChange={event=>toggle(game.appid,event.target.checked)} className="h-4 w-4 shrink-0 accent-sky-400"/>
            <img src={"https://cdn.akamai.steamstatic.com/steam/apps/"+game.appid+"/capsule_184x69.jpg"} alt="" loading="lazy" className="h-10 w-[74px] shrink-0 rounded object-cover bg-slate-800"/>
            <span className="min-w-0 flex-1 text-sm">{game.name}<span className="block text-[11px] text-slate-400">{isImported?"Vinculado a tu ficha":"AppID "+game.appid}</span></span>
            <span className="shrink-0 text-right text-xs tabular-nums text-slate-300">{formatPlaytime(steamMinutes(game))}</span>
          </label>;
        })}
        {filtered.length===0&&<p className="p-4 text-center text-sm text-slate-300">No hay juegos que coincidan con la búsqueda.</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-400">{fetchedAt?"Consulta: "+new Date(fetchedAt).toLocaleString("es-CO",{dateStyle:"medium",timeStyle:"short"}):" "}</p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="ghost" className="text-slate-200 hover:bg-white/10 hover:text-white" disabled={!selectable.length||importing} onClick={()=>setSelected(current=>{
            const next=new Set(current);
            for(const game of selectable)next.add(game.appid);
            return next;
          })}>Seleccionar visibles</Button>
          <Button type="button" size="sm" disabled={!selectedGames.length||importing} onClick={()=>void importGames()}>
            {importing?"Importando…":<><Check className="mr-1 h-4 w-4"/>Vincular seleccionados ({selectedGames.length})</>}
          </Button>
        </div>
      </div>
      <p className="text-[10px] text-slate-400">Solo se vinculan los juegos marcados. Sus horas y logros quedan asociados a mcdowell_kurumi, separados de tu cuenta principal.</p>
    </>}
    {!loading&&!error&&games.length===0&&<p className="rounded-lg bg-white/5 p-3 text-sm text-slate-300">Steam no devolvió juegos para esta cuenta. Revisa que los detalles de juegos estén configurados como públicos.</p>}
  </section>;
}
