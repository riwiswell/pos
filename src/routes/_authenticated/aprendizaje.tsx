import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen,Check,ChevronDown,ChevronUp,Clock,ExternalLink,FileText,ImagePlus,NotebookPen,Pencil,Plus,Save,Search,Trash2,X } from "lucide-react";
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader"; import { HelpTip } from "@/components/common/HelpTip"; import { RichTextEditor } from "@/components/common/RichTextEditor";
import { SafeRichText } from "@/components/common/SafeRichText";
import { ErrorState } from "@/components/common/States";
import { useLGList,useLGMutations } from "@/hooks/use-life-graph"; import { lifeGraphService } from "@/services/life-graph.service"; import { useAuth } from "@/hooks/use-auth"; import { useProfile } from "@/hooks/use-profile"; import { useGlobalDate } from "@/hooks/use-global-date";
import { BibleChapterProgressSummary, BibleReadingPanel } from "@/components/learning/BibleReadingPanel";
import { usePrivatePhotos } from "@/hooks/use-private-photos";
import { privateMediaService } from "@/services/private-media.service";
import { supabase } from "@/integrations/supabase/client";
import { todayISO } from "@/lib/date";
import {
  isRemoteLearningCoverPath,
  lookupLearningCover,
  resolveLearningCoverUrl,
  preloadLearningCover,
} from "@/services/learning-cover.service";
import { CoverLightbox } from "@/components/learning/CoverLightbox";
import { requestSteamApi, type SteamAchievementState, type SteamGame, type SteamLibraryResponse } from "@/components/learning/SteamLibraryPanel";
import { SteamSecondaryLibraryPanel } from "@/components/learning/SteamSecondaryLibraryPanel";
export const Route=createFileRoute("/_authenticated/aprendizaje")({component:LearningPage});
const LANGS=[
 {code:"en",name:"Inglés",variants:[["en-US","Estados Unidos","🇺🇸"],["en-GB","Reino Unido","🇬🇧"]]},
 {code:"it",name:"Italiano",variants:[["it-IT","Italia","🇮🇹"]]},
 {code:"pt",name:"Portugués",variants:[["pt-BR","Brasil","🇧🇷"],["pt-PT","Portugal","🇵🇹"]]},
 {code:"fr",name:"Francés",variants:[["fr-FR","Francia","🇫🇷"],["fr-CA","Canadá","🇨🇦"]]},
];
function localeInfo(locale:string){
  for(const lang of LANGS){
    const variant=lang.variants.find((item:any)=>item[0]===locale);
    if(variant)return {flag:variant[2],country:variant[1],language:lang.name};
  }
  return {flag:"🌐",country:locale||"Variante",language:"Idioma"};
}
function flagForLocale(locale:string){return localeInfo(locale).flag;}
function flagForLanguageProfile(profile:any){
  const fallback=LANGS.find((lang:any)=>lang.code===profile.language_code)?.variants?.[0]?.[0]||"";
  return flagForLocale(profile.locale_code||fallback);
}
const PRIMARY_STEAM_PROFILE_ID="76561199548249989";
const SECONDARY_STEAM_PROFILE_ID="76561198869346814";
function steamPlaytimeMinutes(game:Pick<SteamGame,"playtime_forever"|"playtime_disconnected">|null|undefined):number{
  return Math.max(0,Math.round(Number(game?.playtime_forever)||0))+Math.max(0,Math.round(Number(game?.playtime_disconnected)||0));
}
function minutesToHoursInput(minutes:unknown){
  const value=Math.max(0,Math.floor(Number(minutes)||0));
  const hours=Math.floor(value/60);
  const remainder=value%60;
  return String(hours)+":"+String(remainder).padStart(2,"0");
}
function hoursInputToMinutes(raw:string):number|null{
  const value=raw.trim();
  if(!value)return null;
  const clock=value.match(/^(\d{1,5}):([0-5]\d)$/);
  if(clock){
    const minutes=Number(clock[1])*60+Number(clock[2]);
    return Number.isSafeInteger(minutes)&&minutes<=1000000?minutes:null;
  }
  // Keep accepting older decimal-hour entries (for example 10,5) for compatibility.
  const hours=Number(value.replace(",","."));
  if(!Number.isFinite(hours)||hours<0||hours>1000000/60)return null;
  return Math.round(hours*60);
}
async function stableSteamRowId(seed:string):Promise<string>{
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(seed));
  const hex=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,"0")).join("").slice(0,32).split("");
  hex[12]="5";
  hex[16]=((parseInt(hex[16],16)&3)|8).toString(16);
  const value=hex.join("");
  return value.slice(0,8)+"-"+value.slice(8,12)+"-"+value.slice(12,16)+"-"+value.slice(16,20)+"-"+value.slice(20);
}
function steamSnapshotNote(appid:number,minutes:number,capturedAt=Date.now(),steamid?:string,source:"own"|"family"="own",playable=true){
  return steamid?"steam-playtime:v4:"+steamid+":"+appid+":"+minutes+":"+capturedAt+":"+source+":"+(playable?"1":"0"):"steam-playtime:v2:"+appid+":"+minutes+":"+capturedAt;
}
function parseSteamSnapshotNote(value:unknown):{appid:number;minutes:number;capturedAt:number;steamid?:string;source?:"own"|"family";playable?:boolean}|null{
  const note=String(value??"");
  const family=note.match(/^steam-playtime:v4:(\d+):(\d+):(\d+):(\d+):(own|family):([01])$/);
  if(family){
    const steamid=family[1],appid=Number(family[2]),minutes=Number(family[3]),capturedAt=Number(family[4]);
    return /^\d{17}$/.test(steamid)&&Number.isSafeInteger(appid)&&appid>0&&Number.isSafeInteger(minutes)&&minutes>=0&&Number.isSafeInteger(capturedAt)&&capturedAt>0?{steamid,appid,minutes,capturedAt,source:family[5] as "own"|"family",playable:family[6]==="1"}:null;
  }
  const secondary=note.match(/^steam-playtime:v3:(\d+):(\d+):(\d+):(\d+)$/);
  if(secondary){
    const steamid=secondary[1],appid=Number(secondary[2]),minutes=Number(secondary[3]),capturedAt=Number(secondary[4]);
    return /^\d{17}$/.test(steamid)&&Number.isSafeInteger(appid)&&appid>0&&Number.isSafeInteger(minutes)&&minutes>=0&&Number.isSafeInteger(capturedAt)&&capturedAt>0?{steamid,appid,minutes,capturedAt,source:"own",playable:true}:null;
  }
  const match=note.match(/^steam-playtime:v[12]:(\d+):(\d+):(\d+)$/);
  if(!match)return null;
  const appid=Number(match[1]),minutes=Number(match[2]),capturedAt=Number(match[3]);
  return Number.isSafeInteger(appid)&&appid>0&&Number.isSafeInteger(minutes)&&minutes>=0&&Number.isSafeInteger(capturedAt)&&capturedAt>0?{appid,minutes,capturedAt}:null;
}
type LearningSort = "used_desc" | "used_asc" | "title_asc" | "title_desc" | "recent" | "oldest" | "genre";
const GAME_PLATFORMS = ["PC","PlayStation 5","PlayStation 4","PlayStation 3","Xbox Series X/S","Xbox One","Xbox 360","Nintendo Switch","Steam Deck","Android / iOS","Otra"];
const GAME_GENRES = ["Acción","Aventura","Acción y Aventuras","Mundo abierto","Rol (RPG)","RPG de acción","JRPG","Disparos (FPS)","Disparos en tercera persona","Terror / Survival horror","Sigilo","Plataformas","Carreras","Deportes","Estrategia","Puzles","Simulación","Lucha","Narrativo","Musical","Otro"];
const INITIAL_READING_ORDER = [
  "los 5 lenguajes del amor",
  "el hombre en busca de sentido",
  "roba como un artista",
  "la historia del arte",
  "conceptos fundamentales de la historia del arte",
];
function sortLearningItems(items:any[],sessions:any[],sort:LearningSort,steamLastPlayedByItemId:Map<string,string>=new Map()){
 const usage=new Map<string,number>(),sessionCounts=new Map<string,number>(),latest=new Map<string,string>();
 for(const session of sessions){if(session.activity_type==="game_steam_snapshot")continue;const id=String(session.learning_item_id||"");if(!id)continue;usage.set(id,(usage.get(id)||0)+Math.max(0,Number(session.minutes)||0));sessionCounts.set(id,(sessionCounts.get(id)||0)+1);const date=String(session.session_date||session.created_at||"");if(date>String(latest.get(id)||""))latest.set(id,date);}
 return [...items].sort((a,b)=>{
  const aId=String(a.id),bId=String(b.id),aCount=sessionCounts.get(aId)||0,bCount=sessionCounts.get(bId)||0,aMinutes=Math.max(usage.get(aId)||0,Number(a.minutes_total)||0),bMinutes=Math.max(usage.get(bId)||0,Number(b.minutes_total)||0),aProgress=Math.max(0,Number(a.progress)||0),bProgress=Math.max(0,Number(b.progress)||0),aLast=String(steamLastPlayedByItemId.get(aId)||latest.get(aId)||a.updated_at||a.created_at||""),bLast=String(steamLastPlayedByItemId.get(bId)||latest.get(bId)||b.updated_at||b.created_at||"");
  const names=String(a.title||"").localeCompare(String(b.title||""),"es",{sensitivity:"base",numeric:true});
  const createdA=String(a.created_at||""),createdB=String(b.created_at||"");
  if(sort==="title_asc")return names;
  if(sort==="title_desc")return -names;
  if(sort==="genre")return String(a.genre||"Sin género").localeCompare(String(b.genre||"Sin género"),"es",{sensitivity:"base"})||names;
  if(sort==="used_asc")return aMinutes-bMinutes||aCount-bCount||aProgress-bProgress||names;
  if(sort==="recent")return bLast.localeCompare(aLast)||createdB.localeCompare(createdA)||names;
  if(sort==="oldest"){
   const aPinned=INITIAL_READING_ORDER.indexOf(String(a.title||"").trim().toLocaleLowerCase("es"));
   const bPinned=INITIAL_READING_ORDER.indexOf(String(b.title||"").trim().toLocaleLowerCase("es"));
   if(aPinned!==-1||bPinned!==-1){
    if(aPinned===-1)return 1;
    if(bPinned===-1)return -1;
    if(aPinned!==bPinned)return aPinned-bPinned;
   }
   return createdA.localeCompare(createdB)||names;
  }
  return bMinutes-aMinutes||bCount-aCount||bProgress-aProgress||bLast.localeCompare(aLast)||names;
 });
}
function LearningSortControl({value,onChange,includeGenre=false}:{value:LearningSort;onChange:(value:LearningSort)=>void;includeGenre?:boolean}){return <select aria-label="Ordenar elementos" title="Ordenar elementos" className="h-9 max-w-[148px] rounded-lg border border-input bg-background px-2 text-xs text-foreground" value={value} onChange={event=>onChange(event.target.value as LearningSort)}><option value="used_desc">Más usado</option><option value="used_asc">Menos usado</option>{includeGenre&&<option value="genre">Género</option>}<option value="title_asc">A–Z</option><option value="title_desc">Z–A</option><option value="recent">Más reciente</option><option value="oldest">Más antiguo</option></select>;}
type ChessApiData={profile:any;stats:any;games:any[];archives:string[]};
export function ChessDashboard(){
 const[data,setData]=useState<ChessApiData|null>(null);
 const[practiceMinutes,setPracticeMinutes]=useState("30");
 const[practiceDate,setPracticeDate]=useState(todayISO());
 const[practiceSource,setPracticeSource]=useState("Estudio y tácticas");
 const[practiceSaving,setPracticeSaving]=useState(false);
 const sessionMutation=useLGMutations("learning_sessions");
 const[loading,setLoading]=useState(true);
 const[error,setError]=useState("");
 const[sessions,setSessions]=useState<any[]>([]);
 const{data:items}=useLGList("learning_items");
 const{data:allSessions}=useLGList("learning_sessions","session_date");
 const{user}=useAuth();
 const chessItem=(items||[]).find((item:any)=>item.kind==="chess"||/ajedrez/i.test(String(item.title||"")));
 const chessSessions=(allSessions||[]).filter((entry:any)=>entry.learning_item_id===chessItem?.id&&Number(entry.minutes)>0);
 const totalMinutes=chessSessions.reduce((sum:number,entry:any)=>sum+Math.max(0,Number(entry.minutes)||0),0);
 useEffect(()=>{
  let active=true;
  const load=async()=>{
   setLoading(true);setError("");
   try{
    const {data:{session},error:sessionError}=await supabase.auth.getSession();if(sessionError||!session)throw new Error("Inicia sesión de nuevo para consultar Chess.com.");const response=await fetch("/api/chess/profile",{headers:{Accept:"application/json",Authorization:"Bearer "+session.access_token},cache:"no-store"});
    const payload=await response.json();
    if(!response.ok)throw new Error(payload.error||"No se pudo consultar Chess.com.");
    if(active)setData(payload);
   }catch(e){if(active)setError(e instanceof Error?e.message:"No se pudo cargar Chess.com.");}
   finally{if(active)setLoading(false);}
  };
  void load();return()=>{active=false};
 },[]);
 const ratingRows=Object.entries(data?.stats||{}).filter(([key,value]:any)=>key.startsWith("chess_")&&value?.last?.rating).map(([key,value]:any)=>({key:key.replace("chess_","").replaceAll("_"," "),rating:value.last.rating,best:value.best?.rating,record:value.record||{}}));
 const totals=ratingRows.reduce((acc,row)=>({wins:acc.wins+(Number(row.record.win)||0),losses:acc.losses+(Number(row.record.loss)||0),draws:acc.draws+(Number(row.record.draw)||0)}),{wins:0,losses:0,draws:0});
 const latestGames=[...(data?.games||[])].sort((a:any,b:any)=>(Number(b.end_time)||0)-(Number(a.end_time)||0)).slice(0,8);
 const gameOutcome=(game:any)=>{const username=String(data?.profile?.username||"").toLowerCase();const isWhite=String(game.white?.username||"").toLowerCase()===username;const mine=isWhite?game.white:game.black;const result=String(mine?.result||"");if(["win","checkmated","timeout","resigned","abandoned","lose"].includes(result))return result==="win"?"Victoria":"Derrota";if(["agreed","repetition","stalemate","insufficient","50move","timevsinsufficient","threecheck","draw"].includes(result))return "Tablas";return result||"Resultado no disponible"};
 const dateLabel=(stamp:number)=>stamp?new Date(stamp*1000).toLocaleDateString("es-CO",{day:"2-digit",month:"short",year:"numeric"}):"Fecha no disponible";
 return <section className="space-y-4">
  <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950 p-4 text-white shadow-sm">
   <div className="absolute -right-8 -top-10 text-[190px] leading-none text-white/5">♞</div>
   <div className="relative flex items-center gap-3">
    {data?.profile?.avatar?<img src={data.profile.avatar} alt="Avatar de Chess.com" className="h-16 w-16 rounded-2xl border-2 border-white/30 object-cover"/>:<div className="grid h-16 w-16 place-items-center rounded-2xl border border-white/20 bg-white/10 text-4xl">♟</div>}
    <div className="min-w-0 flex-1"><p className="text-xs uppercase tracking-[.2em] text-amber-200">Tu espacio de ajedrez</p><h2 className="truncate text-xl font-semibold">{data?.profile?.name||"Ricardo"}</h2><a href="https://www.chess.com/member/ricardowiswell" target="_blank" rel="noreferrer" className="text-sm text-amber-100 underline underline-offset-2">@ricardowiswell ↗</a></div>
    <span className="rounded-full border border-white/20 bg-white/10 px-2 py-1 text-[10px]">Chess.com</span>
   </div>
   <p className="relative mt-4 max-w-xl text-sm text-slate-200">Partidas verificadas y práctica personal, reunidas en un solo lugar.</p>
  </div>
  {loading&&<div className="glass rounded-2xl p-4 text-sm text-muted-foreground">Consultando tu perfil y tus estadísticas…</div>}
  {error&&<div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"><p>{error}</p><Button size="sm" variant="outline" className="mt-2" onClick={()=>location.reload()}>Reintentar</Button></div>}
  {data&&<>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
    <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Victorias</p><p className="mt-1 text-2xl font-semibold tabular-nums">{totals.wins.toLocaleString("es-CO")}</p></div>
    <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Derrotas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{totals.losses.toLocaleString("es-CO")}</p></div>
    <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Tablas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{totals.draws.toLocaleString("es-CO")}</p></div>
    <div className="glass rounded-xl p-3"><p className="text-xs text-muted-foreground">Práctica en POS</p><p className="mt-1 text-2xl font-semibold tabular-nums">{Math.floor(totalMinutes/60)}h {totalMinutes%60}m</p><p className="text-[10px] text-muted-foreground">{chessSessions.length} sesiones registradas</p></div>
   </div>
   <div className="space-y-2"><div className="flex items-center justify-between"><h3 className="font-semibold">Tu nivel por modalidad</h3><span className="text-[10px] text-muted-foreground">Datos públicos de Chess.com</span></div>
    {ratingRows.length? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{ratingRows.map(row=><div key={row.key} className="glass rounded-xl p-3"><p className="truncate text-xs capitalize text-muted-foreground">{row.key}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{Number(row.rating).toLocaleString("es-CO")}</p><p className="text-[10px] text-muted-foreground">Máximo {row.best?Number(row.best).toLocaleString("es-CO"):"—"}</p></div>)}</div>:<div className="glass rounded-xl p-3 text-sm text-muted-foreground">Chess.com aún no publica puntuaciones para tus modalidades.</div>}
   </div>
   <div className="glass rounded-2xl p-3"><div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">Partidas recientes</h3><span className="text-xs text-muted-foreground">{latestGames.length} mostradas</span></div>
    {latestGames.length?<div className="divide-y">{latestGames.map((game:any,index:number)=><a key={game.uuid||game.url||index} href={game.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-muted text-lg">♟</span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{game.white?.username} vs. {game.black?.username}</span><span className="block text-xs capitalize text-muted-foreground">{String(game.time_class||"partida").replaceAll("_"," ")} · {dateLabel(Number(game.end_time))}</span></span><span className={"text-xs font-medium "+(gameOutcome(game)==="Victoria"?"text-emerald-600":gameOutcome(game)==="Derrota"?"text-destructive":"text-muted-foreground")}>{gameOutcome(game)}</span></a>)}</div>:<p className="text-sm text-muted-foreground">No hay partidas en los últimos archivos consultados.</p>}
   </div>
   <div className="glass rounded-2xl p-3"><h3 className="font-semibold">Tu práctica en POS</h3><p className="mt-1 text-sm text-muted-foreground">Registra también estudio, tácticas y partidas presenciales. Estos minutos no se mezclan con las partidas importadas de Chess.com.</p>
    {chessItem?<div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs text-muted-foreground">Actividad<select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={practiceSource} onChange={e=>setPracticeSource(e.target.value)}><option>Estudio y tácticas</option><option>Partida presencial</option><option>Partida online</option><option>Análisis de partidas</option></select></label><label className="text-xs text-muted-foreground">Duración (minutos)<Input className="mt-1" type="number" min="1" max="1440" value={practiceMinutes} onChange={e=>setPracticeMinutes(e.target.value)}/></label><label className="text-xs text-muted-foreground">Fecha<Input className="mt-1" type="date" max={todayISO()} value={practiceDate} onChange={e=>setPracticeDate(e.target.value)}/></label><div className="flex items-end"><Button size="sm" className="w-full" disabled={practiceSaving} onClick={async()=>{const mins=Number(practiceMinutes);if(!Number.isInteger(mins)||mins<1||mins>1440||!practiceDate||practiceDate>todayISO()){toast.error("Revisa la duración y la fecha de la práctica.");return;}setPracticeSaving(true);try{await sessionMutation.create.mutateAsync({user_id:user?.id,learning_item_id:chessItem.id,session_date:practiceDate,minutes:mins,activity_type:"chess",notes:"Ajedrez · "+practiceSource});setPracticeMinutes("30");toast.success("Práctica de ajedrez registrada.");}catch(e){toast.error(e instanceof Error?e.message:"No se pudo guardar la práctica.");}finally{setPracticeSaving(false);}}}>Registrar práctica</Button></div></div>:<p className="mt-2 text-xs text-amber-700">No encontré una ficha de Ajedrez existente para enlazar las sesiones. No he creado otra ni alterado tus registros.</p>}
    <a href="https://www.chess.com/member/ricardowiswell/stats" target="_blank" rel="noreferrer" className="mt-3 inline-flex h-9 items-center rounded-md border px-3 text-sm">Ver estadísticas completas ↗</a></div>
   <p className="text-[11px] text-muted-foreground">Chess.com actualiza la API pública de forma periódica (puede tardar hasta 12 horas). POS no está afiliado a Chess.com. Partidas consultadas: {data.archives?.length||0} archivos mensuales disponibles; se muestran los tres más recientes.</p>
  </>}
 </section>;
}

function LearningPage(){
  const[tab,setTab]=useState("books");
  const{data:profile}=useProfile();
  const booksHidden=profile?.hidden_features?.["learning.books"]===true;
  const current=booksHidden&&tab==="books"?"languages":tab;
  const tabsClass=booksHidden?"grid-cols-2":"grid-cols-3";
  return <div className="space-y-5 pb-24">
    <GlobalDateHeader/>
    <div className="learning-page-heading">
      <h1 className="flex items-center gap-2 text-xl font-semibold">Aprendizaje <HelpTip helpKey="learning"/></h1>
      <p className="text-sm text-muted-foreground">Libros, idiomas, cursos y recursos para desarrollar tus conocimientos.</p>
    </div>
    <div className={"learning-page-tabs grid "+tabsClass+" gap-1 rounded-xl border bg-muted/30 p-1"}>
      {!booksHidden&&<button type="button" onClick={()=>setTab("books")} aria-pressed={current==="books"} className={"rounded-lg px-2 py-2 text-sm font-medium transition "+(current==="books"?"bg-background shadow-sm":"text-muted-foreground hover:text-foreground")}>Libros</button>}
      <button type="button" onClick={()=>setTab("languages")} aria-pressed={current==="languages"} className={"rounded-lg px-2 py-2 text-sm font-medium transition "+(current==="languages"?"bg-background shadow-sm":"text-muted-foreground hover:text-foreground")}>Idiomas</button>
      <button type="button" onClick={()=>setTab("other")} aria-pressed={current==="other"} className={"rounded-lg px-2 py-2 text-sm font-medium transition "+(current==="other"?"bg-background shadow-sm":"text-muted-foreground hover:text-foreground")}>Otros</button>
    </div>
    {current==="books"?<Books/>:current==="languages"?<Languages/>:<OtherLearning mode="resources"/>}
  </div>;
}
export function VideoGamesLibrary({steamGames}:{steamGames?:SteamGame[]}={}){return <OtherLearning mode="games" steamGames={steamGames}/>;}

function normalizeGameTitle(value:string){
  const cleanSourceSuffix=String(value||"").replace(/\s*[·•-]\s*mcdowell[_\s-]*kurumi\s*$/i,"");
  const normalized=cleanSourceSuffix.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\b(the|edition|deluxe|definitive|remastered|remaster|game of the year|goty)\b/g," ")
    .replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");

  // Known aliases that refer to the same LEGO Batman releases.
  if (["lego batman", "lego batman videogame", "lego batman video game"].includes(normalized)) {
    return "lego batman";
  }
  if (["lego batman 2 superheroes", "lego batman 2 dc superheroes", "lego batman 2 dc super heroes"].includes(normalized)) {
    return "lego batman 2 dc super heroes";
  }
  return normalized.replace(/\s+demo$/,"").trim();
}

/** Official Steam AppIDs used as cover fallbacks when a library entry is missing. */
function knownSteamAppIdForGame(title:string):number|undefined{
  const key=normalizeGameTitle(title);
  const known:Record<string,number>={
    "lego incredibles":818320,
    "lego marvel super heroes":249130,
    "lego marvel super heroes 2":647830,
    "lego marvel s avengers":405310,
    "lego batman 2 dc super heroes":213330,
    "lego batman 3 beyond gotham":313690,
    "lego dc super villains":829110,
    "lego star wars force awakens":438640,
    "lego star wars skywalker saga":920210,
    "darksiders warmastered":462780,
    "battlefield 1":1238840,
    "battlefield 3":1238820,
    "heavy rain":960910,
    "pragmata":3357650,
    "beyond two souls":960990,
    "beyond two soulsm":960990,
  };
  return known[key];
}

function dedupeGameItems(items:any[],sessions:any[]){
  const groups:any[][]=[];
  for(const item of items){
    const key=normalizeGameTitle(String(item.title||""));
    if(!key){groups.push([item]);continue;}
    const group=groups.find((entries)=>normalizeGameTitle(String(entries[0]?.title||""))===key);
    if(group)group.push(item);else groups.push([item]);
  }
  return groups.map((group)=>{
    const score=(item:any)=>{
      const sessionCount=sessions.filter((entry:any)=>entry.learning_item_id===item.id).length;
      const hasCustomCover=Boolean(item.cover_path&&!String(item.cover_path).includes("steamstatic.com"));
      const manualPlatform=Boolean(item.platform&&String(item.platform).toLowerCase()!=="steam");
      return sessionCount*100+(manualPlatform?30:0)+(item.notes?15:0)+(item.genre?10:0)+(hasCustomCover?8:0)+(Number(item.progress)>0?5:0)+(item.status==="completed"?4:0);
    };
    const ranked=[...group].sort((a,b)=>score(b)-score(a)||String(a.created_at||"").localeCompare(String(b.created_at||"")));
    const winner=ranked[0];
    return {
      ...winner,
      minutes_total:Math.max(0,...group.map((entry:any)=>Number(entry.minutes_total)||0)),
      progress:Math.max(0,...group.map((entry:any)=>Number(entry.progress)||0)),
      status:group.some((entry:any)=>entry.status==="completed")?"completed":winner.status,
      completed_on:group.find((entry:any)=>entry.completed_on)?.completed_on??winner.completed_on,
      cover_path:winner.cover_path||group.find((entry:any)=>entry.cover_path)?.cover_path||null,
      genre:winner.genre||group.find((entry:any)=>entry.genre)?.genre||null,
      notes:winner.notes||group.find((entry:any)=>entry.notes)?.notes||null,
      platform:winner.platform||group.find((entry:any)=>entry.platform)?.platform||null,
    };
  });
}

function isBibleBook(title:string){
  const normalized=title.trim().toLowerCase();
  return normalized==="la biblia"||normalized==="biblia";
}

function Books(){
  const q=useLGList("learning_items");
  const notes=useLGList("learning_notes");
  const sessions=useLGList("learning_sessions","session_date");
  const[sort,setSort]=useState<LearningSort>("oldest");
  const m=useLGMutations("learning_items");
  const nm=useLGMutations("learning_notes");
  const sessionMutation=useLGMutations("learning_sessions");
  const{user}=useAuth();
  const{date}=useGlobalDate();
  const[adding,setAdding]=useState(false);
  const[title,setTitle]=useState("");
  const[author,setAuthor]=useState("");
  const[publicationYear,setPublicationYear]=useState("");
  const[pages,setPages]=useState("");
  const[targetPages,setTargetPages]=useState("");
  const books=sortLearningItems((q.data||[]).filter((x:any)=>x.kind==="book"&&!isBibleBook(String(x.title||""))),sessions.data||[],sort);
  const bibleAlreadyExists=(q.data||[]).some((x:any)=>x.kind==="book"&&isBibleBook(String(x.title||"")));
  const deleteBook=async(book:any)=>{
    if(book.cover_path&&!isRemoteLearningCoverPath(String(book.cover_path)))await privateMediaService.removePhoto(String(book.cover_path)).catch(()=>undefined);
    await m.remove.mutateAsync(book.id);
  };
  const addBook=async()=>{
    if(!title.trim())return;
    const parsedYear=Number(publicationYear);
    if(publicationYear.trim()&&(!Number.isInteger(parsedYear)||parsedYear<0||parsedYear>3000)){toast.error("El año debe ser un número entero válido.");return;}
    const coverPath=resolveLearningCoverUrl(await lookupLearningCover({kind:"book",title:title.trim(),author:author.trim()||undefined}));
    await m.create.mutateAsync({
      user_id:user?.id,
      title:title.trim(),
      author:author.trim()||null,
      publication_year:publicationYear.trim()?parsedYear:null,
      kind:"book",
      total_pages:Number(pages)>0?Number(pages):null,
      target_pages:Number(targetPages)>0?Number(targetPages):null,
      cover_path:coverPath,
      current_page:0,
      progress:0,
    });
    setTitle("");
    setAuthor("");
    setPublicationYear("");
    setPages("");
    setTargetPages("");
    setAdding(false);
    toast.success(coverPath?"Libro agregado con portada sugerida.":"Libro agregado. No encontré portada; puedes subirla desde la ficha.");
  };
  return <section className="space-y-3">
    {(q.isError||notes.isError)&&<ErrorState message={q.error instanceof Error?q.error.message:notes.error instanceof Error?notes.error.message:"No se pudieron cargar libros y notas."}/>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-semibold">Mi biblioteca</h2>
        <p className="text-xs text-muted-foreground">Avance de lectura, resúmenes y apuntes.</p>
      </div>
      <div className="flex items-center gap-2"><LearningSortControl value={sort} onChange={setSort}/><Button size="sm" variant={adding?"outline":"default"} onClick={()=>setAdding(v=>!v)}>{adding?"Cerrar":"Agregar"} {adding?<X className="ml-1 h-4 w-4"/>:<Plus className="ml-1 h-4 w-4"/>}</Button></div>
    </div>
    {adding&&<div className="glass max-w-2xl rounded-2xl p-3">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[1.35fr_1fr_110px_130px_130px_auto]">
        <Input placeholder="Título del libro" value={title} onChange={e=>setTitle(e.target.value)}/>
        <Input placeholder="Autor" value={author} onChange={e=>setAuthor(e.target.value)}/>
        <Input type="number" min="0" max="3000" placeholder="Año" value={publicationYear} onChange={e=>setPublicationYear(e.target.value)}/>
        <Input type="number" min="1" placeholder="Páginas reales" value={pages} onChange={e=>setPages(e.target.value)}/>
        <Input type="number" min="1" placeholder="Meta páginas" value={targetPages} onChange={e=>setTargetPages(e.target.value)}/>
        <Button disabled={!title.trim()||m.create.isPending||(isBibleBook(title)&&bibleAlreadyExists)} onClick={()=>void addBook()}>
          <Plus className="mr-1 h-4 w-4"/>Agregar
        </Button>
      </div>
      {isBibleBook(title)&&bibleAlreadyExists&&<p className="mt-2 text-xs text-muted-foreground">La Biblia ya está en Espiritualidad.</p>}
    </div>}
    {books.length===0&&!q.isError&&<div className="glass max-w-xl rounded-2xl p-4 text-sm text-muted-foreground">Tu biblioteca está vacía. Agrega un libro para registrar tu avance.</div>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {books.map((book:any)=>{
        const bookNotes=(notes.data||[]).filter((entry:any)=>entry.learning_item_id===book.id);
        const bookSessions=(sessions.data||[]).filter((entry:any)=>entry.learning_item_id===book.id);
        const hasCompletionReward=bookSessions.some((entry:any)=>entry.activity_type==="book_completion");
        return <BookCard
          key={book.id}
          book={book}
          notes={bookNotes}
          coverPath={book.cover_path||null}
          hasCompletionReward={hasCompletionReward}
          onSave={(patch:any)=>m.update.mutateAsync({id:book.id,patch})}
          onRecordSession={(minutes:number)=>sessionMutation.create.mutateAsync({user_id:user?.id,learning_item_id:book.id,session_date:date,minutes,activity_type:"reading",notes:"Lectura: "+book.title})}
          onCompleteReward={()=>sessionMutation.create.mutateAsync({user_id:user?.id,learning_item_id:book.id,session_date:date,minutes:0,activity_type:"book_completion",notes:"Libro terminado: "+book.title})}
          onDelete={()=>deleteBook(book)}
          onAddNote={(patch:any)=>nm.create.mutateAsync({...patch,user_id:user?.id})}
          onDeleteNote={(id:string)=>nm.remove.mutateAsync(id)}
        />;
      })}
    </div>
  </section>;
}

function BookCard({book,notes,coverPath,hasCompletionReward,onSave,onRecordSession,onCompleteReward,onDelete,onAddNote,onDeleteNote}:{book:any;notes:any[];coverPath:string|null;hasCompletionReward:boolean;onSave:(p:any)=>Promise<unknown>;onRecordSession:(minutes:number)=>Promise<unknown>;onCompleteReward:()=>Promise<unknown>;onDelete:()=>Promise<unknown>;onAddNote:(p:any)=>Promise<unknown>;onDeleteNote:(id:string)=>Promise<unknown>}){
  const isBible=isBibleBook(String(book.title||""));
  const total=isBible?1189:(Number(book.total_pages)||0);
  const[page,setPage]=useState(String(book.status==="completed"&&Number(book.total_pages)>0?book.total_pages:book.current_page||0));
  const[summary,setSummary]=useState(book.summary||"");
  const[note,setNote]=useState("");
  const[section,setSection]=useState("");
  const[noteTitle,setNoteTitle]=useState("");
  const[range,setRange]=useState("");
  const[newTitle,setNewTitle]=useState(String(book.title||""));
  const[newAuthor,setNewAuthor]=useState(String(book.author||""));
  const[newPublicationYear,setNewPublicationYear]=useState(String(book.publication_year||""));
  const[newTotal,setNewTotal]=useState(String(book.total_pages||""));
  const[newTargetPages,setNewTargetPages]=useState(String(book.target_pages||""));
  const[panel,setPanel]=useState<"progress"|"reading"|"summary"|"notes"|"details"|null>(null);
  const[actionsExpanded,setActionsExpanded]=useState(false);
  const[readingMinutes,setReadingMinutes]=useState("20");
  const[readingSaving,setReadingSaving]=useState(false);
  const[completionSaving,setCompletionSaving]=useState(false);
  const[rewardClaimed,setRewardClaimed]=useState(hasCompletionReward);
  useEffect(()=>{if(hasCompletionReward)setRewardClaimed(true)},[hasCompletionReward]);
  const[editingSummary,setEditingSummary]=useState(false);
  const[addingNote,setAddingNote]=useState(false);
  const[uploadingCover,setUploadingCover]=useState(false);
  const[findingCover,setFindingCover]=useState(false);
  const[readyRemoteCoverUrl,setReadyRemoteCoverUrl]=useState<string|null>(null);
  const coverInput=useRef<HTMLInputElement>(null);
  const mine=notes;
  const remoteCover=isRemoteLearningCoverPath(coverPath);
  const coverQuery=usePrivatePhotos(coverPath&&!remoteCover?[coverPath]:[],Boolean(coverPath&&!remoteCover));
  const coverUrl=remoteCover?resolveLearningCoverUrl(coverPath):coverQuery.data?.find(item=>item.path===coverPath)?.url;
  useEffect(()=>{
    let cancelled=false;
    setReadyRemoteCoverUrl(null);
    if(!remoteCover||!coverUrl)return ()=>{cancelled=true;};
    void preloadLearningCover(coverUrl).then(ready=>{
      if(!cancelled&&ready)setReadyRemoteCoverUrl(coverUrl);
    });
    return ()=>{cancelled=true;};
  },[remoteCover,coverUrl]);
  const displayCoverUrl=remoteCover?(readyRemoteCoverUrl===coverUrl?coverUrl:undefined):coverUrl;
  const pageValue=Math.max(0,Number(page)||0);
  const progress=total?Math.min(100,Math.max(0,pageValue/total*100)):Number(book.progress)||0;
  const remain=Math.max(0,total-pageValue);
  useEffect(()=>setPage(String(book.status==="completed"&&total>0?total:book.current_page||0)),[book.current_page,book.status,total]);
  useEffect(()=>setSummary(book.summary||""),[book.summary]);
  useEffect(()=>setNewTitle(String(book.title||"")),[book.title]);
  useEffect(()=>setNewAuthor(String(book.author||"")),[book.author]);
  useEffect(()=>setNewPublicationYear(String(book.publication_year||"")),[book.publication_year]);
  useEffect(()=>setNewTotal(String(book.total_pages||"")),[book.total_pages]);
  useEffect(()=>setNewTargetPages(String(book.target_pages||"")),[book.target_pages]);

  const uploadCover=async(event:React.ChangeEvent<HTMLInputElement>)=>{
    const input=event.currentTarget;
    const file=input.files?.[0];
    if(!file)return;
    setUploadingCover(true);    try{
      const nextPath=await privateMediaService.uploadPhoto(file);
      try{
        await onSave({cover_path:nextPath});
      }catch(error){
        await privateMediaService.removePhoto(nextPath).catch(()=>undefined);
        const detail=error&&typeof error==="object"&&"message" in error?String((error as any).message):"No se pudo guardar la referencia de la portada.";
        throw new Error(detail);
      }
      if(coverPath&&!remoteCover&&coverPath!==nextPath)await privateMediaService.removePhoto(coverPath).catch(()=>undefined);
      toast.success("Portada actualizada.");
    }catch(error){
      const detail=error&&typeof error==="object"&&"message" in error?String((error as any).message):"No se pudo subir la portada. Revisa el permiso de almacenamiento e inténtalo de nuevo.";
      toast.error(detail);
    }finally{
      setUploadingCover(false);
      input.value="";
    }
  };

  const claimCompletionReward=async()=>{
    if(isBible||rewardClaimed||hasCompletionReward||completionSaving)return;
    setCompletionSaving(true);
    try{
      await onCompleteReward();
      setRewardClaimed(true);
      toast.success("Bono por terminar el libro: +10 XP.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo registrar el bono del libro.");
    }finally{
      setCompletionSaving(false);
    }
  };
  const recordReadingSession=async()=>{
    const minutes=Number(readingMinutes);
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440){toast.error("La duración debe estar entre 1 y 1440 minutos.");return;}
    setReadingSaving(true);
    try{
      await onRecordSession(minutes);
      setReadingMinutes("20");
      setPanel(null);
      toast.success("Sesión de lectura registrada: +10 XP.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo registrar la lectura.");
    }finally{
      setReadingSaving(false);
    }
  };
  const saveProgress=async()=>{
    const nextPage=total?Math.min(total,pageValue):pageValue;
    const nextProgress=total?Math.min(100,Math.max(0,nextPage/total*100)):Number(book.progress)||0;
    const completesNow=Boolean(total&&nextPage>=total&&book.status!=="completed");
    await onSave({current_page:nextPage,progress:nextProgress,status:total&&nextPage>=total?"completed":"active",completed_on:total&&nextPage>=total?new Date().toISOString().slice(0,10):null});
    setPage(String(nextPage));
    setPanel(null);
    if(completesNow&&!hasCompletionReward)await claimCompletionReward();
    toast.success(isBible?"Avance de capítulos guardado.":"Avance de lectura guardado.");
  };
  const markFinished=async()=>{
    if(!total){toast.error("Indica primero el total de páginas en Editar ficha.");setPanel("details");return;}
    setCompletionSaving(true);
    try{
      const today=new Date().toISOString().slice(0,10);
      await onSave({current_page:total,progress:100,status:"completed",completed_on:today});
      setPage(String(total));
      setPanel(null);
      if(!hasCompletionReward&&!isBible)await onCompleteReward();
      toast.success(!hasCompletionReward&&!isBible?"Libro terminado: +10 XP.":"Libro marcado como terminado.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo terminar el libro.");
    }finally{
      setCompletionSaving(false);
    }
  };
  const findCover=async()=>{
    setFindingCover(true);
    try{
      const cover=resolveLearningCoverUrl(await lookupLearningCover({kind:"book",title:newTitle.trim()||book.title,author:newAuthor.trim()||book.author||undefined}));
      if(!cover){toast.info("No encontré una portada para este libro.");return;}
      await onSave({cover_path:cover});
      toast.success("Portada sugerida actualizada.");
    }catch(error){toast.error(error instanceof Error?error.message:"No se pudo buscar la portada.");}
    finally{setFindingCover(false);}
  };
  const saveDetails=async()=>{
    if(!newTitle.trim()){toast.error("El título no puede quedar vacío.");return;}
    const parsedTotal=Number(newTotal);
    if(newTotal.trim()&&(!Number.isInteger(parsedTotal)||parsedTotal<1)){toast.error("El total de páginas debe ser un número entero mayor que cero.");return;}
    const parsedTarget=Number(newTargetPages);
    if(newTargetPages.trim()&&(!Number.isInteger(parsedTarget)||parsedTarget<1)){toast.error("La meta de páginas debe ser un entero mayor que cero.");return;}
    const parsedYear=Number(newPublicationYear);
    if(newPublicationYear.trim()&&(!Number.isInteger(parsedYear)||parsedYear<0||parsedYear>3000)){toast.error("El año debe ser un número entero válido.");return;}
    const patch:any={title:newTitle.trim(),author:newAuthor.trim()||null,publication_year:newPublicationYear.trim()?parsedYear:null,total_pages:newTotal.trim()?parsedTotal:null,target_pages:newTargetPages.trim()?parsedTarget:null};
    // A completed book remains completed when its bibliographic page count is corrected.
    // Keep the recorded reading and percentage aligned with the new total.
    if(book.status==="completed"&&parsedTotal>0){
      patch.current_page=parsedTotal;
      patch.progress=100;
    }
    await onSave(patch);
    setPanel(null);
    toast.success("Libro actualizado.");
  };
  const saveSummary=async()=>{
    await onSave({summary});
    setEditingSummary(false);
    toast.success("Resumen guardado.");
  };
  const saveNote=async()=>{
    if(!note.trim())return;
    const parts=range.split("-").map((value:string)=>value.trim()?Number(value):NaN);
    await onAddNote({learning_item_id:book.id,section_label:section.trim()||null,title:noteTitle.trim()||null,body:note,page_from:Number.isFinite(parts[0])?parts[0]:null,page_to:Number.isFinite(parts[1])?parts[1]:null});
    setNote("");setSection("");setNoteTitle("");setRange("");setAddingNote(false);
    toast.success("Nota guardada.");
  };

  return <article className="glass overflow-hidden rounded-2xl">
    <div className="flex gap-3 p-3">
      <div className="relative w-[76px] shrink-0">
        <div className="aspect-[2/3] overflow-hidden rounded-xl border bg-gradient-to-br from-stone-800 via-amber-950 to-slate-950 shadow-sm">
          {displayCoverUrl
            ? <CoverLightbox src={displayCoverUrl} alt={"Portada de "+book.title} title={book.title} imageClassName="h-full w-full object-cover"/>
            : <div className={"flex h-full flex-col items-center justify-between p-2 text-center text-white "+(isBible?"bg-gradient-to-br from-indigo-950 via-blue-900 to-slate-950":"")}>
                <BookOpen className="mt-1 h-5 w-5 opacity-80"/>
                <span className="line-clamp-5 break-words text-[10px] font-semibold leading-tight">{book.title}</span>
                <span className="text-[8px] uppercase tracking-[.18em] opacity-65">Mi biblioteca</span>
              </div>}
        </div>
        <button type="button" onClick={()=>coverInput.current?.click()} disabled={uploadingCover} aria-label="Agregar o cambiar portada" title="Agregar o cambiar portada" className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border bg-background text-foreground shadow transition hover:bg-accent disabled:opacity-50"><ImagePlus className="h-3.5 w-3.5"/></button>
        <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif" className="sr-only" onChange={uploadCover}/>
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 font-semibold leading-snug">{book.title}</h3>
            {!isBible&&(book.author||book.publication_year)&&<p className="mt-0.5 text-xs text-muted-foreground">{[book.author,book.publication_year].filter(Boolean).join(" · ")}</p>}
            {isBible?<BibleChapterProgressSummary learningItemId={book.id}/>:<><p className="mt-1 text-xs text-muted-foreground">{total?total+" páginas · "+Math.round(progress)+"% · "+remain+" restantes":"Sin total de páginas"}</p>{Number(book.target_pages)>0&&<p className="mt-1 text-xs text-primary">Meta intermedia: {book.target_pages} páginas · {Math.max(0,Number(book.target_pages)-pageValue)} restantes</p>}</>}
          </div>
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={()=>void onDelete()} aria-label={"Eliminar "+book.title}>
            <Trash2 className="h-4 w-4 text-destructive"/>
          </Button>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{width:progress+"%"}}/></div>{total>0&&progress>=100&&<p className="text-[11px] font-medium text-emerald-600">{isBible?"Capítulos registrados completos":"Lectura completada"}</p>}
        <div className="space-y-2">
          <Button size="sm" variant="outline" className="w-full justify-between" onClick={()=>{setActionsExpanded(v=>!v);if(actionsExpanded)setPanel(null);}} aria-expanded={actionsExpanded}>
            <span>{actionsExpanded?"Ocultar acciones":"Ver acciones de lectura"}</span>{actionsExpanded?<ChevronUp className="h-4 w-4"/>:<ChevronDown className="h-4 w-4"/>}
          </Button>
          {actionsExpanded&&<div className="flex flex-wrap gap-1.5">
{isBible?<><Link to="/biblia" search={(previous: Record<string, unknown>) => previous} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90"><BookOpen className="mr-1 h-3.5 w-3.5"/>Abrir Plan Bíblico</Link></>:<>
              <Button size="sm" variant={panel==="progress"?"default":"outline"} onClick={()=>setPanel(panel==="progress"?null:"progress")}><Save className="mr-1 h-3.5 w-3.5"/>Páginas</Button>
              <Button size="sm" variant={panel==="reading"?"default":"outline"} onClick={()=>setPanel(panel==="reading"?null:"reading")}><Clock className="mr-1 h-3.5 w-3.5"/>Registrar lectura</Button>
              <Button size="sm" variant={book.status==="completed"?"secondary":"outline"} onClick={()=>void markFinished()} disabled={book.status==="completed"||completionSaving}><Check className="mr-1 h-3.5 w-3.5"/> {book.status==="completed"?"Terminado":"Marcar terminado"}</Button>
              {book.status==="completed"&&!rewardClaimed&&!isBible&&<Button size="sm" variant="outline" disabled={completionSaving} onClick={()=>void claimCompletionReward()}>Reclamar +10 XP</Button>}
              <Button size="sm" variant={panel==="summary"?"default":"outline"} onClick={()=>setPanel(panel==="summary"?null:"summary")}><FileText className="mr-1 h-3.5 w-3.5"/>Resumen</Button>
              <Button size="sm" variant={panel==="notes"?"default":"outline"} onClick={()=>setPanel(panel==="notes"?null:"notes")}><NotebookPen className="mr-1 h-3.5 w-3.5"/>Notas ({mine.length})</Button>
              <Button size="sm" variant={panel==="details"?"default":"outline"} onClick={()=>setPanel(panel==="details"?null:"details")}><Pencil className="mr-1 h-3.5 w-3.5"/>Editar ficha</Button>
            </>}
        
          </div>}
        </div>
      </div>
    </div>

    {panel==="details"&&!isBible&&<div className="space-y-2 border-t bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-semibold">Editando la ficha de este libro</p><p className="text-xs text-muted-foreground">Modificas su título, autor, año, páginas, meta de lectura y portada. Esto no cambia las páginas que llevas leídas.</p></div><div className="flex flex-wrap gap-1"><Button size="sm" type="button" variant="outline" onClick={()=>void findCover()} disabled={findingCover}><Search className="mr-1 h-3.5 w-3.5"/>{findingCover?"Buscando…":"Buscar portada"}</Button><Button size="sm" type="button" variant="outline" onClick={()=>coverInput.current?.click()} disabled={uploadingCover}><ImagePlus className="mr-1 h-3.5 w-3.5"/>{uploadingCover?"Subiendo…":coverPath?"Subir / cambiar":"Subir portada"}</Button></div></div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[1.3fr_1fr_110px_130px_130px_auto]">
        <Input aria-label="Título" value={newTitle} onChange={e=>setNewTitle(e.target.value)}/>
        <Input aria-label="Autor" placeholder="Autor" value={newAuthor} onChange={e=>setNewAuthor(e.target.value)}/>
        <Input aria-label="Año de publicación" type="number" min="0" max="3000" placeholder="Año" value={newPublicationYear} onChange={e=>setNewPublicationYear(e.target.value)}/>
        <Input aria-label="Páginas reales" type="number" min="1" placeholder="Páginas reales" value={newTotal} onChange={e=>setNewTotal(e.target.value)}/>
        <Input aria-label="Meta intermedia de páginas" type="number" min="1" placeholder="Meta páginas" value={newTargetPages} onChange={e=>setNewTargetPages(e.target.value)}/>
        <Button size="sm" onClick={()=>void saveDetails()}><Save className="mr-1 h-3.5 w-3.5"/>Guardar</Button>
      </div>
    </div>}

    {panel==="progress"&&<div className="space-y-2 border-t p-3"><p className="text-sm font-medium">{isBible?"Actualizar capítulos leídos":"Actualizar progreso"}</p>{isBible&&<p className="text-xs text-muted-foreground">Escribe el total acumulado de capítulos que has leído en toda la Biblia (de 0 a 1.189). Este dato calcula el porcentaje y los capítulos que te faltan; no modifica los días del plan anual.</p>}<div className="flex flex-wrap items-end gap-2"><label className="w-40 text-xs text-muted-foreground">{isBible?"Total de capítulos leídos":"Página actual"}<Input className="mt-1" type="number" min="0" max={total||undefined} value={page} onChange={e=>setPage(e.target.value)}/></label><Button size="sm" onClick={()=>void saveProgress()}><Save className="mr-1 h-3.5 w-3.5"/>{isBible?"Guardar capítulos":"Guardar página"}</Button>{total>0&&<span className="pb-2 text-xs text-muted-foreground">{remain.toLocaleString("es-CO")} {isBible?"capítulos":"páginas"} restantes</span>}</div></div>}
    {panel==="reading"&&!isBible&&<div className="space-y-2 border-t bg-muted/20 p-3">
      <p className="text-sm font-medium">Registrar sesión de lectura</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-40 text-xs text-muted-foreground">Minutos leídos<Input className="mt-1" type="number" min="1" max="1440" step="1" value={readingMinutes} onChange={event=>setReadingMinutes(event.target.value)}/></label>
        <Button size="sm" disabled={readingSaving||!readingMinutes.trim()} onClick={()=>void recordReadingSession()}><Clock className="mr-1 h-3.5 w-3.5"/>{readingSaving?"Guardando…":"Guardar lectura · +10 XP"}</Button>
      </div>
      <p className="text-[11px] text-muted-foreground">Cada sesión de lectura registrada suma 10 XP. Actualizar las páginas solo modifica tu avance.</p>
    </div>}


    {panel==="summary"&&!isBible&&<div className="space-y-2 border-t p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Resumen general</p>
        <Button size="sm" variant="outline" onClick={()=>setEditingSummary(v=>!v)}>{editingSummary?"Cancelar":summary?"Editar resumen":"Añadir resumen"}</Button>
      </div>
      {editingSummary
        ? <><RichTextEditor value={summary} onChange={setSummary} placeholder="Escribe las ideas principales del libro…" minHeight={100}/><div className="flex justify-end"><Button size="sm" onClick={()=>void saveSummary()}><Save className="mr-1 h-3.5 w-3.5"/>Guardar resumen</Button></div></>
        : summary
          ? <SafeRichText html={summary} className="prose prose-sm dark:prose-invert line-clamp-4 max-w-none"/>
          : <p className="text-sm text-muted-foreground">Todavía no hay un resumen. Puedes escribirlo cuando quieras.</p>}
    </div>}

    {panel==="notes"&&!isBible&&<div className="space-y-3 border-t p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Notas por sección <span className="text-xs font-normal text-muted-foreground">· {mine.length}</span></p>
        <Button size="sm" variant="outline" onClick={()=>setAddingNote(v=>!v)}><Plus className="mr-1 h-3.5 w-3.5"/>{addingNote?"Cerrar":"Añadir nota"}</Button>
      </div>
      {mine.length>0
        ? <div className="space-y-2">{mine.map((entry:any)=><div key={entry.id} className="rounded-xl border bg-background/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{entry.title||entry.section_label||"Nota"}</p>
                {entry.section_label&&entry.title&&<span className="text-xs text-muted-foreground">{entry.section_label}</span>}
                {(entry.page_from||entry.page_to)&&<span className="ml-2 text-[11px] text-muted-foreground">Págs. {entry.page_from||"—"}{entry.page_to?"–"+entry.page_to:""}</span>}
              </div>
              <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label="Eliminar nota" onClick={()=>void onDeleteNote(entry.id)}><Trash2 className="h-3.5 w-3.5 text-destructive"/></Button>
            </div>
            <SafeRichText html={entry.body} className="prose prose-sm dark:prose-invert mt-1 max-w-none"/>
          </div>)}</div>
        : <p className="text-sm text-muted-foreground">Todavía no hay notas para este libro.</p>}
      {addingNote&&<div className="space-y-2 rounded-xl border bg-background/50 p-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Input placeholder="Sección / capítulo" value={section} onChange={e=>setSection(e.target.value)}/>
          <Input placeholder="Título (opcional)" value={noteTitle} onChange={e=>setNoteTitle(e.target.value)}/>
          <Input placeholder="Páginas 10-24" value={range} onChange={e=>setRange(e.target.value)}/>
        </div>
        <RichTextEditor value={note} onChange={setNote} placeholder="Escribe una idea, cita o reflexión…" minHeight={100}/>
        <div className="flex justify-end"><Button size="sm" disabled={!note.trim()} onClick={()=>void saveNote()}>Guardar nota</Button></div>
      </div>}
    </div>}
  </article>;
}

function kindLabel(kind:string){
  const labels:Record<string,string>={
    course:"Curso",podcast:"Podcast",video:"Video",video_game:"Videojuego",
    game:"Videojuego",chess:"Ajedrez",certification:"Certificación",other:"Otro",
  };
  return labels[kind]||"Otro";
}
function kindIcon(kind:string){
  if(kind==="video_game"||kind==="game")return "🎮";
  if(kind==="podcast")return "🎧";
  if(kind==="video")return "▶️";
  if(kind==="chess")return "♟️";
  if(kind==="certification")return "🏅";
  return "📚";
}

function plainTextFromRichValue(value: unknown): string {
  return String(value ?? "")
    .replace(/<br[^>]*>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6])[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/ {2,}/g, " ")
    .trim();
}

function OtherLearningCard({item,onEdit,onDelete,onSaveCover,onRecordSession,onUpdateSession,onUpdateLegacyTotal,onCompleteGame,hasCompletionReward,minutesPlayed=0,sessionCount=0,recentSessions=[],sessionHistory=[],steamGame,secondarySteamGame,steamAchievementState,secondarySteamAchievementState,onLoadSteamAchievements}:{item:any;onEdit:()=>void;onDelete:()=>Promise<unknown>;onSaveCover:(path:string)=>Promise<unknown>;onRecordSession:(minutes:number,sessionDate?:string,source?:string,progress?:number)=>Promise<unknown>;onUpdateSession:(id:string,patch:Record<string,unknown>)=>Promise<unknown>;onUpdateLegacyTotal:(minutes:number)=>Promise<unknown>;onCompleteGame:()=>Promise<unknown>;hasCompletionReward:boolean;minutesPlayed?:number;sessionCount?:number;recentSessions?:any[];sessionHistory?:any[];steamGame?:SteamGame;secondarySteamGame?:SteamGame;steamAchievementState?:SteamAchievementState;secondarySteamAchievementState?:SteamAchievementState;onLoadSteamAchievements?:(appid:number,force?:boolean,steamid?:string)=>void}){
  const[uploading,setUploading]=useState(false);
  const[findingCover,setFindingCover]=useState(false);
  const[readyRemoteGameCoverUrl,setReadyRemoteGameCoverUrl]=useState<string|null>(null);
  const[recording,setRecording]=useState(false);
  const[sessionDurationHours,setSessionDurationHours]=useState("0:30");
  const[sessionMinutePart,setSessionMinutePart]=useState("30");
  const[sessionDate,setSessionDate]=useState(todayISO());
  const[sessionSource,setSessionSource]=useState("chess.com");
  const[sessionProgress,setSessionProgress]=useState(String(item.progress??0));
  const[savingSession,setSavingSession]=useState(false);
  const[savingGameCompletion,setSavingGameCompletion]=useState(false);
  const[historyOpen,setHistoryOpen]=useState(false);
  const[editingSessionId,setEditingSessionId]=useState<string|null>(null);
  const[editSessionHours,setEditSessionHours]=useState("0,5");
  const[editSessionDate,setEditSessionDate]=useState(todayISO());
  const[savingEditId,setSavingEditId]=useState<string|null>(null);
  const[editingLegacyTotal,setEditingLegacyTotal]=useState(false);
  const[legacyTotalInput,setLegacyTotalInput]=useState(minutesToHoursInput(minutesPlayed));
  const[savingLegacyTotal,setSavingLegacyTotal]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const cardRef=useRef<HTMLElement>(null);
  const totalPlayedMinutes=Math.round(minutesPlayed);
  useEffect(()=>setLegacyTotalInput(minutesToHoursInput(totalPlayedMinutes)),[totalPlayedMinutes]);

  const isChess=item.kind==="chess";
  const isGame=item.kind==="video_game"||item.kind==="game";
  const isFinished=isGame&&(hasCompletionReward||item.status==="completed"||Number(item.progress)>=100);
  const steamProgressSource=steamGame?steamAchievementState:secondarySteamGame?secondarySteamAchievementState:undefined;
  const steamProgressTotal=Math.max(0,Number(steamProgressSource?.data?.total)||0);
  const steamProgressUnlocked=Math.max(0,Number(steamProgressSource?.data?.unlocked)||0);
  const hasSteamProgress=Boolean(steamProgressSource?.data?.supported&&steamProgressTotal>0);
  const steamProgressPercent=hasSteamProgress?Math.round(steamProgressUnlocked/steamProgressTotal*1000)/10:0;
  const manualStoryProgress=Math.min(100,Math.max(0,Number(item.progress)||0));
  useEffect(()=>{
    if(!isGame||(steamGame?.isDemo||/\bdemo$/i.test(String(steamGame?.name||"")) )||!onLoadSteamAchievements||(!steamGame&&!secondarySteamGame))return;
    const node=cardRef.current;
    if(!node)return;
    const loadVisibleAchievements=()=>{
      if(steamGame&&!steamAchievementState?.loading&&!steamAchievementState?.data&&!steamAchievementState?.error){
        onLoadSteamAchievements(steamGame.appid,false,steamGame.steamid);
      }
      if(secondarySteamGame&&!secondarySteamAchievementState?.loading&&!secondarySteamAchievementState?.data&&!secondarySteamAchievementState?.error){
        onLoadSteamAchievements(secondarySteamGame.appid,false,SECONDARY_STEAM_PROFILE_ID);
      }
    };
    if(typeof IntersectionObserver==="undefined"){loadVisibleAchievements();return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){loadVisibleAchievements();observer.disconnect();}
    },{rootMargin:"140px 0px"});
    observer.observe(node);
    return()=>observer.disconnect();
  },[isGame,steamGame?.appid,steamGame?.steamid,secondarySteamGame?.appid,steamAchievementState?.loading,steamAchievementState?.data,steamAchievementState?.error,secondarySteamAchievementState?.loading,secondarySteamAchievementState?.data,secondarySteamAchievementState?.error,onLoadSteamAchievements]);
  const completeGame=async()=>{
    if(!isGame||isFinished||!window.confirm("¿Confirmas que terminaste \""+item.title+"\"?"))return;
    setSavingGameCompletion(true);
    try{await onCompleteGame();toast.success("¡Videojuego terminado! +20 XP y trofeo desbloqueado.");}
    catch(error){toast.error(error instanceof Error?error.message:"No se pudo registrar el final del juego.");}
    finally{setSavingGameCompletion(false);}
  };
  const saveLegacyTotal=async()=>{
    const value=hoursInputToMinutes(legacyTotalInput);
    if(value===null||value>1000000){toast.error("Escribe un tiempo válido en horas (por ejemplo, 10,1).");return;}
    setSavingLegacyTotal(true);
    try{
      await onUpdateLegacyTotal(value);
      setEditingLegacyTotal(false);
      toast.success("Tiempo acumulado histórico actualizado.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo actualizar el tiempo acumulado.");
    }finally{setSavingLegacyTotal(false);}
  };
  const saveEditedSession=async(entry:any)=>{
    const value=hoursInputToMinutes(editSessionHours);
    if(value===null||value<1||value>1440){toast.error("La duración debe estar entre 0,02 y 24 horas.");return;}
    if(!editSessionDate||editSessionDate>todayISO()){toast.error("Selecciona una fecha válida que no sea futura.");return;}
    setSavingEditId(entry.id);
    try{
      await onUpdateSession(entry.id,{minutes:value,session_date:editSessionDate});
      setEditingSessionId(null);
      toast.success(steamGame?"Sesión corregida en el historial; el total sigue a Steam.":"Sesión actualizada; el tiempo acumulado se recalculó.");
    }catch(error){
      toast.error(error instanceof Error?error.message:"No se pudo actualizar la sesión.");
    }finally{setSavingEditId(null);}
  };
  const saveRecordedSession=async()=>{
    const value=hoursInputToMinutes(sessionDurationHours);
    if(value===null||value<1||value>1440){toast.error("La duración debe ser válida (máximo 24 horas).");return;}
    const selectedDate=(isChess||isGame)?sessionDate:todayISO();
    const nextProgress=Number(sessionProgress);
    if((isChess||isGame)&&(!selectedDate||selectedDate>todayISO())){toast.error("Selecciona una fecha válida que no sea futura.");return;}
    if(isGame&&(!Number.isFinite(nextProgress)||nextProgress<0||nextProgress>100)){toast.error("El avance debe estar entre 0 y 100 %.");return;}
    setSavingSession(true);
    try{
      await onRecordSession(value,selectedDate,isChess?sessionSource:undefined,isGame?nextProgress:undefined);
      toast.success(isChess?"Tiempo de ajedrez registrado.":isGame?(steamGame?"Sesión guardada en el historial; el total sigue a Steam.":"Sesión de videojuego registrada y avance actualizado."):"Tiempo jugado guardado.");
      setRecording(false);
      setSessionDurationHours("0:30");
      setSessionDate(todayISO());
      setSessionSource("chess.com");
      setSessionProgress(String(item.progress??0));
    }catch{/* El hook informa el error de guardado. */}
    finally{setSavingSession(false);}
  };
  const path=item.cover_path?String(item.cover_path):null;
  const remoteCover=isRemoteLearningCoverPath(path);
  const photoQuery=usePrivatePhotos(path&&!remoteCover?[path]:[],Boolean(path&&!remoteCover));
  const photoUrl=remoteCover?resolveLearningCoverUrl(path):photoQuery.data?.find(photo=>photo.path===path)?.url;
  useEffect(()=>{
    let cancelled=false;
    setReadyRemoteGameCoverUrl(null);
    if(!remoteCover||!photoUrl)return ()=>{cancelled=true;};
    void preloadLearningCover(photoUrl).then(ready=>{
      if(!cancelled&&ready)setReadyRemoteGameCoverUrl(photoUrl);
    });
    return ()=>{cancelled=true;};
  },[remoteCover,photoUrl]);
  const displayPhotoUrl=remoteCover?(readyRemoteGameCoverUrl===photoUrl?photoUrl:undefined):photoUrl;
  const hasCustomCover=Boolean(path&&!String(path).includes("steamstatic.com"));
  const knownSteamAppId=knownSteamAppIdForGame(String(item.title||""));
  const coverAppId=hasCustomCover?undefined:(knownSteamAppId||Number(steamGame?.appid)||undefined);
  const steamHeaderUrl=coverAppId?"https://cdn.akamai.steamstatic.com/steam/apps/"+coverAppId+"/header.jpg":undefined;
  const steamPosterUrl=coverAppId?"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/"+coverAppId+"/library_600x900_2x.jpg":undefined;
  const steamPosterFallbacks=coverAppId?[
    "https://steamcdn-a.akamaihd.net/steam/apps/"+coverAppId+"/library_600x900_2x.jpg",
    "https://cdn.akamai.steamstatic.com/steam/apps/"+coverAppId+"/library_600x900.jpg",
    "https://steamcdn-a.akamaihd.net/steam/apps/"+coverAppId+"/library_600x900.jpg",
    ...(normalizeGameTitle(String(item.title||""))==="pragmata"?["https://cdn2.steamgriddb.com/grid/4f94c380d29234b267d2d58d6d37ed34.png"]:[]),
  ]:[];
  const cardCoverUrl=hasCustomCover?displayPhotoUrl:steamPosterUrl||displayPhotoUrl;
  const fallbackCoverUrl=hasCustomCover?undefined:displayPhotoUrl||steamHeaderUrl;
  const findGameCover=async()=>{
    setFindingCover(true);
    try{
      const cover=resolveLearningCoverUrl(await lookupLearningCover({kind:"game",title:item.title}));
      if(!cover){toast.info("No encontré una carátula fiable para este videojuego.");return;}
      await onSaveCover(cover);
      toast.success("Carátula sugerida actualizada.");
    }catch(error){toast.error(error instanceof Error?error.message:"No se pudo buscar la carátula.");}
    finally{setFindingCover(false);}
  };
  const upload=async(event:React.ChangeEvent<HTMLInputElement>)=>{
    const element=event.currentTarget;
    const file=element.files?.[0];
    if(!file)return;
    setUploading(true);
    try{
      const nextPath=await privateMediaService.uploadPhoto(file);
      try{await onSaveCover(nextPath);}catch(error){await privateMediaService.removePhoto(nextPath).catch(()=>undefined);throw error;}
      if(path&&!remoteCover&&path!==nextPath)await privateMediaService.removePhoto(path).catch(()=>undefined);
      toast.success("Portada actualizada.");
    }catch(error){
      const detail=error&&typeof error==="object"&&"message" in error?String((error as any).message):"No se pudo guardar la portada.";
      toast.error(detail);
    }finally{setUploading(false);element.value="";}
  };
  return <article ref={cardRef} className="glass flex min-w-0 items-start gap-4 overflow-hidden rounded-2xl p-3 sm:p-4">
    <div className="relative h-[168px] w-[112px] shrink-0">
      <div className="h-full w-full overflow-hidden rounded-xl border bg-muted shadow-sm">
        {cardCoverUrl?<CoverLightbox src={cardCoverUrl} fallbackSrc={fallbackCoverUrl} fallbackSrcs={steamPosterFallbacks} alt={"Portada de "+item.title} title={item.title} triggerClassName="block h-full w-full max-h-full max-w-full cursor-zoom-in" imageClassName="block h-full w-full max-h-full max-w-full object-cover"/>:
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 overflow-hidden bg-gradient-to-br from-stone-800 via-slate-800 to-slate-950 p-2 text-center text-white">
            <span className="text-2xl">{kindIcon(item.kind)}</span><span className="line-clamp-4 break-words text-[10px] font-semibold leading-tight">{item.title}</span>
          </div>}
      </div>
      <button type="button" onClick={()=>input.current?.click()} disabled={uploading} aria-label="Agregar o cambiar portada" title="Agregar o cambiar portada" className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full border bg-background text-foreground shadow hover:bg-accent disabled:opacity-50"><ImagePlus className="h-3.5 w-3.5"/></button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif" className="sr-only" onChange={upload}/>
    </div>
    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
      <div className="min-w-0"><h3 className="line-clamp-2 text-sm font-semibold">{item.title}</h3><p className="text-xs text-muted-foreground">{kindLabel(item.kind)}</p>{(item.kind==="video_game"||item.kind==="game")&&(item.platform||item.genre)&&<p className="mt-1 text-[11px] font-medium text-primary">{[item.platform,item.genre].filter(Boolean).join(" · ")}</p>}{isFinished&&<p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">🏆 Juego terminado{hasCompletionReward?" · +20 XP registrados":""}</p>}{!isGame&&item.goal_description&&<p className="mt-1 text-xs text-primary">Meta: {item.goal_description}{item.goal_date?" · "+item.goal_date:""}</p>}{(item.kind==="video_game"||item.kind==="game"||isChess)&&<div className="mt-2 space-y-2">
        {isGame&&hasSteamProgress&&<div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]"><span className="font-medium text-muted-foreground">Logros completados en Steam</span><span className="font-semibold tabular-nums">{steamProgressPercent.toLocaleString("es-CO",{maximumFractionDigits:1})}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{width:steamProgressPercent+"%"}}/></div>
          <p className="text-[10px] text-muted-foreground">{steamProgressUnlocked} de {steamProgressTotal} logros · porcentaje calculado a partir de los logros desbloqueados.</p>
        </div>}
        {isGame&&!hasSteamProgress&&manualStoryProgress>0&&<div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]"><span className="font-medium text-muted-foreground">Progreso manual de la historia</span><span className="font-semibold tabular-nums">{manualStoryProgress.toLocaleString("es-CO",{maximumFractionDigits:1})}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{width:manualStoryProgress+"%"}}/></div>
        </div>}
        {isGame&&steamGame&&!hasSteamProgress&&steamAchievementState?.loading&&<p className="text-[11px] text-muted-foreground">Consultando los logros de Steam…</p>}
        {isGame&&!hasSteamProgress&&manualStoryProgress===0&&!steamAchievementState?.loading&&<p className="text-[11px] text-muted-foreground">Avance de historia sin registrar</p>}

        <div className="rounded-xl border border-border/60 bg-muted/25 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">            <span className="font-medium text-muted-foreground">{isChess?"Tiempo de ajedrez":isGame?(steamGame?"Tiempo según Steam":"Tiempo acumulado en POS"):"Tiempo jugado"}</span>
            <span className="font-semibold tabular-nums">{totalPlayedMinutes>0?(totalPlayedMinutes>=60?Math.floor(totalPlayedMinutes/60)+" h"+(totalPlayedMinutes%60?" "+(totalPlayedMinutes%60)+" min":""):totalPlayedMinutes+" min"):"Sin sesiones"}</span>
          </div>

        </div>
        {(isGame||isChess)&&<details className="rounded-lg border border-border/50 p-2">
          <summary className="cursor-pointer text-xs font-medium">{isGame?"Registrar o editar sesiones":"Ver sesiones de práctica"}</summary>
          <div className="mt-2 space-y-2">
        {isGame&&sessionCount===0&&!steamGame&&<div className="space-y-2 rounded-lg border border-border/50 p-2">
          {editingLegacyTotal
            ? <div className="space-y-2">
                <label className="block text-[11px] text-muted-foreground">Tiempo acumulado anterior (HH:MM)
                  <Input className="mt-1 h-9" type="text" inputMode="text" placeholder="Ej. 10:15" value={legacyTotalInput} onChange={event=>setLegacyTotalInput(event.target.value)}/>
                </label>
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" onClick={()=>{setLegacyTotalInput(minutesToHoursInput(totalPlayedMinutes));setEditingLegacyTotal(false);}}>Cancelar</Button>
                  <Button size="sm" disabled={savingLegacyTotal} onClick={()=>void saveLegacyTotal()}>{savingLegacyTotal?"Guardando…":"Guardar"}</Button>
                </div>
              </div>
            : <Button size="sm" variant="outline" className="w-full" onClick={()=>setEditingLegacyTotal(true)}>
                <Pencil className="mr-1 h-3.5 w-3.5"/>Editar tiempo acumulado histórico
              </Button>}
          <p className="text-[10px] text-muted-foreground">Para el tiempo anterior a las sesiones detalladas. Cuando existan sesiones, podrás corregir cada una por separado.</p>
        </div>}
        {isGame&&sessionCount>0&&<div className="space-y-2 rounded-lg border border-border/50 p-2">
          <Button size="sm" type="button" variant="ghost" className="h-8 w-full justify-between px-1" onClick={()=>setHistoryOpen(value=>!value)}>
            <span>{historyOpen?"Ocultar sesiones":"Ver / editar sesiones"} · {sessionCount}</span>
            {historyOpen?<ChevronUp className="h-3.5 w-3.5"/>:<ChevronDown className="h-3.5 w-3.5"/>}
          </Button>
          {historyOpen&&(sessionHistory.length===0
            ? <p className="text-xs text-muted-foreground">Todavía no hay sesiones individuales de este videojuego. Registra una sesión para que aparezca aquí.</p>
            : <div className="space-y-2">
              {sessionHistory.map((entry:any)=><div key={entry.id} className="rounded-lg bg-muted/30 p-2">
                {editingSessionId===entry.id
                  ? <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[11px] text-muted-foreground">Fecha
                          <Input className="mt-1 h-9" type="date" max={todayISO()} value={editSessionDate} onChange={event=>setEditSessionDate(event.target.value)}/>
                        </label>
                        <label className="text-[11px] text-muted-foreground">Duración (HH:MM)
                          <Input className="mt-1 h-9" type="text" inputMode="text" placeholder="Ej. 2:30" value={editSessionHours} onChange={event=>setEditSessionHours(event.target.value)}/>
                        </label>
                      </div>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={()=>setEditingSessionId(null)}>Cancelar</Button>
                        <Button size="sm" disabled={savingEditId===entry.id} onClick={()=>void saveEditedSession(entry)}>{savingEditId===entry.id?"Guardando…":"Guardar"}</Button>
                      </div>
                    </div>
                  : <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium">{entry.session_date}</p>
                        <p className="text-[11px] text-muted-foreground">{Number(entry.minutes)>0?entry.minutes+" min":"Duración sin registrar"}</p>
                      </div>
                      <Button size="sm" variant="outline" onClick={()=>{setEditingSessionId(entry.id);setEditSessionHours(minutesToHoursInput(entry.minutes||30).replace(".",","));setEditSessionDate(String(entry.session_date||todayISO()));}}>
                        <Pencil className="mr-1 h-3 w-3"/>Editar
                      </Button>
                    </div>}
              </div>)}
            </div>)}
        </div>}
        {isChess&&recentSessions.length>0&&<div className="space-y-1.5 rounded-lg border border-border/50 p-2">
          <p className="text-[11px] font-medium text-muted-foreground">Últimos registros</p>
          {recentSessions.slice(0,4).map((entry:any)=><div key={entry.id} className="flex items-center justify-between gap-2 text-[11px]"><span className="text-muted-foreground">{entry.session_date} · {String(entry.notes||"").includes("Duolingo")?"Duolingo · práctica":String(entry.notes||"").includes("chess.com")?"chess.com · online":"Presencial"}</span><span className="font-medium tabular-nums">{entry.minutes} min</span></div>)}
        </div>}
        {recording?<div className="flex flex-wrap items-end gap-2 rounded-xl border border-border/60 bg-background/60 p-2">
          {(isChess||isGame)&&<label className="min-w-[130px] flex-1 text-[11px] text-muted-foreground">Fecha de juego
            <Input className="mt-1 h-9" type="date" max={todayISO()} value={sessionDate} onChange={event=>setSessionDate(event.target.value)}/>
          </label>}
          {(isChess||isGame)?<label className="min-w-[130px] flex-1 text-[11px] text-muted-foreground">Duración (HH:MM)
            <Input className="mt-1 h-9" type="text" inputMode="text" placeholder="Ej. 2:30" value={sessionDurationHours} onChange={event=>setSessionDurationHours(event.target.value)}/>
          </label>:<label className="min-w-[110px] flex-1 text-[11px] text-muted-foreground">Duración
            <select className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground" value={sessionMinutePart} onChange={event=>setSessionMinutePart(event.target.value)}><option value="15">15 minutos</option><option value="30">30 minutos</option><option value="45">45 minutos</option><option value="60">1 hora</option><option value="90">1 h 30 min</option><option value="120">2 horas</option><option value="180">3 horas</option><option value="240">4 horas</option></select>
          </label>}
          {isGame&&<label className="min-w-[120px] flex-1 text-[11px] text-muted-foreground">Avance actual (%)
            <Input className="mt-1 h-9" type="number" min="0" max="100" step="1" value={sessionProgress} onChange={event=>setSessionProgress(event.target.value)}/>
          </label>}
          {isChess&&<label className="min-w-[120px] flex-1 text-[11px] text-muted-foreground">Modalidad
            <select className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm text-foreground" value={sessionSource} onChange={event=>setSessionSource(event.target.value)}><option value="chess.com">chess.com · online</option><option value="duolingo">Duolingo · práctica</option><option value="presencial">Presencial</option></select>
          </label>}
          <Button size="sm" disabled={savingSession} onClick={()=>void saveRecordedSession()}>{savingSession?"Guardando…":"Guardar"}</Button>
          <Button size="sm" variant="ghost" disabled={savingSession} onClick={()=>setRecording(false)}>Cancelar</Button>
        </div>:<Button size="sm" variant="outline" className="w-full" onClick={()=>{setSessionDate(todayISO());setSessionSource("chess.com");setSessionProgress(String(item.progress??0));setRecording(true)}}><Clock className="mr-1 h-3.5 w-3.5"/>{isChess?"Registrar tiempo de ajedrez":isGame?"Registrar sesión y avance":"Registrar tiempo jugado"}</Button>}
      </div></details>}</div>}{item.notes&&<p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{plainTextFromRichValue(item.notes)}</p>}
      {isGame&&!isFinished&&<Button size="sm" variant="outline" className="w-full border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300" disabled={savingGameCompletion} onClick={()=>void completeGame()}>{savingGameCompletion?"Guardando…":"🏆 Marcar juego terminado"}</Button>}
      {steamGame&&<div className="rounded-xl border border-[#66c0f4]/20 bg-[#66c0f4]/5 px-2.5 py-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[#4b9bc8] dark:text-[#8bd0fa]">Steam{steamGame.accountLabel?" · "+steamGame.accountLabel:""}</span>
          <span className="text-muted-foreground">{steamGame.rtime_last_played? "Última partida: "+new Date(steamGame.rtime_last_played*1000).toLocaleDateString("es-CO",{day:"2-digit",month:"short",year:"numeric"}):"Sin última partida registrada"}</span>
        </div>
        <p className="mt-1 text-muted-foreground">Tiempo acumulado según Steam: {Math.floor(steamPlaytimeMinutes(steamGame)/60)} h {steamPlaytimeMinutes(steamGame)%60} min</p>
        {Number(steamGame.playtime_disconnected)>0&&<p className="mt-1 text-muted-foreground">Incluye {Math.floor(Number(steamGame.playtime_disconnected)/60)} h {Math.round(Number(steamGame.playtime_disconnected)%60)} min registrados sin conexión.</p>}
        {Number(steamGame.playtime_2weeks)>0&&<p className="mt-1 text-muted-foreground">Últimas 2 semanas: {(Number(steamGame.playtime_2weeks)/60).toLocaleString("es-CO",{maximumFractionDigits:1})} h</p>}
        {steamAchievementState?.loading&&<p className="mt-1 text-muted-foreground">Consultando logros…</p>}
        {steamAchievementState?.error&&<div className="mt-1 space-y-1"><p className="text-destructive">{steamAchievementState.error}</p><Button size="sm" type="button" variant="ghost" className="h-7 px-1 text-xs" onClick={()=>onLoadSteamAchievements?.(steamGame.appid,true,steamGame.steamid)}>Reintentar logros</Button></div>}
        {steamAchievementState?.data&&!steamAchievementState.data.supported&&Number(steamAchievementState.data.total)>0&&<p className="mt-1 text-muted-foreground">{steamAchievementState.data.message||"No se pudo consultar el progreso de este juego."}</p>}
        {steamAchievementState?.data?.supported&&(()=>{
          const achievements=steamAchievementState.data.achievements||[];
          const total=Math.max(0,Number(steamAchievementState.data.total)||achievements.length);
          const unlocked=Math.max(0,Number(steamAchievementState.data.unlocked)||0);
          const pending=Math.max(0,total-unlocked);
          return total>0?<div className="mt-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{unlocked} de {total} logros desbloqueados</span>
              <span className={pending>0?"font-medium text-amber-600 dark:text-amber-300":"font-medium text-emerald-600 dark:text-emerald-300"}>{pending>0?pending+" pendientes":"Completados"}</span>
            </div>
          </div>:null;
        })()}
      </div>}
      {secondarySteamGame&&<div className="rounded-xl border border-[#66c0f4]/20 bg-[#66c0f4]/5 px-2.5 py-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[#4b9bc8] dark:text-[#8bd0fa]">Steam · mcdowell_kurumi</span>
          <span className="text-muted-foreground">{secondarySteamGame.rtime_last_played?"Última partida: "+new Date(secondarySteamGame.rtime_last_played*1000).toLocaleDateString("es-CO",{day:"2-digit",month:"short",year:"numeric"}):"Sin última partida registrada"}</span>
        </div>
        <p className="mt-1 text-muted-foreground">Tiempo acumulado según esta cuenta: {Math.floor(steamPlaytimeMinutes(secondarySteamGame)/60)} h {steamPlaytimeMinutes(secondarySteamGame)%60} min</p>
        {Number(secondarySteamGame.playtime_disconnected)>0&&<p className="mt-1 text-muted-foreground">Incluye {Math.floor(Number(secondarySteamGame.playtime_disconnected)/60)} h {Math.round(Number(secondarySteamGame.playtime_disconnected)%60)} min sin conexión.</p>}
        {secondarySteamAchievementState?.loading&&<p className="mt-1 text-muted-foreground">Consultando logros…</p>}
        {secondarySteamAchievementState?.error&&<div className="mt-1 space-y-1"><p className="text-destructive">{secondarySteamAchievementState.error}</p><Button size="sm" type="button" variant="ghost" className="h-7 px-1 text-xs" onClick={()=>onLoadSteamAchievements?.(secondarySteamGame.appid,true,SECONDARY_STEAM_PROFILE_ID)}>Reintentar logros</Button></div>}
        {secondarySteamAchievementState?.data?.supported&&<p className="mt-1 font-medium">{Number(secondarySteamAchievementState.data.unlocked)||0} de {Number(secondarySteamAchievementState.data.total)||0} logros desbloqueados.</p>}
      </div>}
    </div>
    </div>
  </article>;
}
function OtherLearning({mode="resources",steamGames:providedSteamGames}:{mode?:"resources"|"games";steamGames?:SteamGame[]}){
  const q=useLGList("learning_items");
  const sessions=useLGList("learning_sessions","session_date");
  const m=useLGMutations("learning_items");
  const sessionMutation=useLGMutations("learning_sessions");
  const queryClient=useQueryClient();
  const[sort,setSort]=useState<LearningSort>("used_desc");
  const{user}=useAuth();
  const isGames=mode==="games";
  const[showSecondaryLibrary,setShowSecondaryLibrary]=useState(false);
  const steamLibraryQuery=useQuery({
    queryKey:["steam","library",user?.id],
    queryFn:()=>requestSteamApi<SteamLibraryResponse>("/api/steam/library"),
    enabled:isGames&&!providedSteamGames&&Boolean(user?.id),
    staleTime:30_000,
    refetchOnWindowFocus:true,
    retry:false,
  });
  const apiSteamGames=providedSteamGames??steamLibraryQuery.data?.games??[];
  // Steam's owned-games endpoint can omit demos that are already in the user's account.
  // Keep this explicitly confirmed demo visible until Steam exposes it through that endpoint.
  const steamGames=(()=>{
    const withoutDuplicateDemos=apiSteamGames.filter(game=>{
      const isDemo=Boolean(game.isDemo||/\bdemo$/i.test(String(game.name||"")));
      if(!isDemo)return true;
      return !apiSteamGames.some(other=>other.appid!==game.appid&&
        !Boolean(other.isDemo||/\bdemo$/i.test(String(other.name||"")))&&
        normalizeGameTitle(String(other.name||""))===normalizeGameTitle(String(game.name||"")));
    });
    if(!isGames||providedSteamGames||!steamLibraryQuery.isSuccess||!user?.id)return withoutDuplicateDemos;
    const demoKey=normalizeGameTitle("Sonic Racing: CrossWorlds");
    if(withoutDuplicateDemos.some(game=>normalizeGameTitle(String(game.name||""))===demoKey))return withoutDuplicateDemos;
    return [...withoutDuplicateDemos,{
      appid:3601140,name:"Sonic Racing: CrossWorlds Demo",playtime_forever:0,
      playtime_disconnected:0,playtime_2weeks:0,rtime_last_played:0,
      img_icon_url:"",steamid:PRIMARY_STEAM_PROFILE_ID,
      source:"own" as const,isDemo:true
    }];
  })();
  const secondarySteamMarkers=(sessions.data||[])
    .filter((entry:any)=>entry.activity_type==="game_steam_snapshot"&&parseSteamSnapshotNote(entry.notes)?.steamid===SECONDARY_STEAM_PROFILE_ID);
  const secondarySteamAppIds=[...new Set(secondarySteamMarkers.map((entry:any)=>parseSteamSnapshotNote(entry.notes)?.appid).filter((id:any)=>Number.isSafeInteger(id)&&id>0))] as number[];
  const secondarySteamLibraryQuery=useQuery({
    queryKey:["steam","secondary-library",user?.id,SECONDARY_STEAM_PROFILE_ID],
    queryFn:()=>requestSteamApi<SteamLibraryResponse>("/api/steam/library?source=brother"),
    enabled:isGames&&secondarySteamAppIds.length>0&&Boolean(user?.id),
    staleTime:120_000,
    retry:false,
  });
  const secondarySteamGames:Array<SteamGame & {learningItemId:string}>=secondarySteamMarkers.map((marker:any)=>{
    const snapshot=parseSteamSnapshotNote(marker.notes);
    if(!snapshot)return null;
    const libraryGame=secondarySteamLibraryQuery.data?.games.find((game:any)=>Number(game.appid)===snapshot.appid);
    const linkedItem=(q.data||[]).find((item:any)=>item.id===marker.learning_item_id);
    if(!libraryGame&&snapshot.source!=="family")return null;
    return {
      ...(libraryGame||{appid:snapshot.appid,name:String(linkedItem?.title||"Juego Steam"),playtime_forever:snapshot.minutes,playtime_disconnected:0,playtime_2weeks:0,rtime_last_played:0,img_icon_url:""}),
      name:String(linkedItem?.title||libraryGame?.name||"Juego Steam"),
      steamid:SECONDARY_STEAM_PROFILE_ID,accountLabel:"mcdowell_kurumi",learningItemId:String(marker.learning_item_id),
      source:snapshot.source||"own",playable:snapshot.playable!==false
    };
  }).filter(Boolean) as Array<SteamGame & {learningItemId:string}>;
  const importedSecondaryAppIds=secondarySteamAppIds;
  const[adding,setAdding]=useState(false);
  const[editingId,setEditingId]=useState<string|null>(null);
  const editFormRef=useRef<HTMLDivElement|null>(null);
  useEffect(()=>{
    if(adding&&editingId)editFormRef.current?.scrollIntoView({behavior:"smooth",block:"center"});
  },[adding,editingId]);
  const[title,setTitle]=useState("");
  const[kind,setKind]=useState(isGames?"video_game":"course");
  const[notes,setNotes]=useState("");
  const[goalDescription,setGoalDescription]=useState("");
  const[goalDate,setGoalDate]=useState("");
  const[gameProgress,setGameProgress]=useState("0");
  const[gameMinutes,setGameMinutes]=useState("0");
  const[platform,setPlatform]=useState("");
  const[genre,setGenre]=useState("");
  const[filter,setFilter]=useState("all");
  const[steamAchievementStates,setSteamAchievementStates]=useState<Record<string,SteamAchievementState>>({});
  const steamAchievementInFlightRef=useRef<Set<string>>(new Set());
  const steamAchievementAttemptedRef=useRef<Set<string>>(new Set());
  const steamImportInFlightRef=useRef<string|null>(null);
  const steamImportCompletedRef=useRef<string|null>(null);
  const isGameItem=(item:any)=>item.kind==="video_game"||item.kind==="game";
  const allItems=(q.data||[]).filter((item:any)=>!["book","language","movie","series"].includes(item.kind));
  const items=allItems.filter((item:any)=>isGames?isGameItem(item):!isGameItem(item)&&item.kind!=="chess"&&!/ajedrez/i.test(String(item.title||"")));
  const uniqueGameItems=isGames?dedupeGameItems(items,sessions.data||[]):items;
  const primarySteamByTitle=new Map(steamGames.map(game=>[normalizeGameTitle(game.name),game]));
  const primarySteamGameForTitle=(title:string)=>primarySteamByTitle.get(normalizeGameTitle(title));
  const steamLastPlayedByItemId=new Map<string,string>();
  if(isGames){
    for(const item of uniqueGameItems){
      const steamGame=primarySteamGameForTitle(String(item.title||""));
      const lastPlayed=Number(steamGame?.rtime_last_played)||0;
      if(lastPlayed>0)steamLastPlayedByItemId.set(String(item.id),new Date(lastPlayed*1000).toISOString());
    }
  }
  const visibleItems=sortLearningItems(isGames?uniqueGameItems:items.filter((item:any)=>filter==="all"||item.kind===filter),sessions.data||[],sort,steamLastPlayedByItemId);

  const steamImportSignature=steamGames.map(game=>String(game.appid)+":"+steamPlaytimeMinutes(game)).sort().join("|");
  useEffect(()=>{
    if(!isGames||!user?.id||steamGames.length===0||!q.data||q.isLoading||sessions.isLoading)return;
    if(steamImportCompletedRef.current===steamImportSignature||steamImportInFlightRef.current===steamImportSignature)return;
    steamImportInFlightRef.current=steamImportSignature;
    void (async()=>{
      let detectedMinutes=0,detectedGames=0;
      const newItems:Record<string,unknown>[]=[];
      const pendingUpdates:Array<{id:string;patch:Record<string,unknown>}>=[];
      const byTitle=new Map<string,any>();
      for(const item of (q.data||[]).filter((entry:any)=>entry.kind==="video_game"||entry.kind==="game")){
        const key=normalizeGameTitle(String(item.title||""));
        if(key&&!byTitle.has(key))byTitle.set(key,item);
      }
      try{
        const candidates:Array<{game:SteamGame;item:any;steamMinutes:number;snapshotId:string}>=[];
        for(const game of steamGames){
          const key=normalizeGameTitle(String(game.name||""));
          if(!key)continue;
          const steamMinutes=steamPlaytimeMinutes(game);
          const existing=byTitle.get(key)??[...byTitle.values()].find((candidate:any)=>normalizeGameTitle(String(candidate.title||""))===key);
          const cover="https://cdn.akamai.steamstatic.com/steam/apps/"+game.appid+"/library_600x900_2x.jpg";
          if(existing){
            const isDemo=Boolean(game.isDemo||/\bdemo$/i.test(String(game.name||"")));
            const snapshotId=await stableSteamRowId("steam-snapshot:"+user.id+":"+existing.id+":"+game.appid);
            candidates.push({game,item:existing,steamMinutes,snapshotId});
            const storedTotal=Math.max(0,Number(existing.minutes_total)||0);
            const patch:Record<string,unknown>={};
            // Steam is authoritative for the linked full game. A demo must not overwrite
            // the full game's manual time or progress while it is a separate app.
            if((!isDemo||existing.platform==="Steam · Demo")&&storedTotal!==steamMinutes)patch.minutes_total=steamMinutes;
            if(!existing.cover_path)patch.cover_path=cover;
            if(existing.platform==="Steam · Demo"&&!isDemo){patch.title=String(game.name);patch.platform="Steam";if(String(existing.notes||"").startsWith("Demo de Steam · AppID "))patch.notes=null;}
            else if(!existing.platform)patch.platform=isDemo?"Steam · Demo":"Steam";
            if(Object.keys(patch).length)pendingUpdates.push({id:existing.id,patch});
          }else{
            const isDemo=Boolean(game.isDemo||/\bdemo$/i.test(String(game.name||"")));
            const inserted={title:String(game.name),kind:"video_game",minutes_total:steamMinutes,platform:isDemo?"Steam · Demo":"Steam",cover_path:cover};
            newItems.push({user_id:user.id,...inserted,status:"active",notes:isDemo?"Demo de Steam · AppID "+game.appid:null,progress:0,genre:null});
            byTitle.set(key,inserted);
          }
        }

        // A zero-minute marker remembers the exact Steam counter and observation time.
        // Deterministic delta IDs plus marker compare-and-set prevent repeated counting.
        const markersById=new Map<string,any>();
        for(let offset=0;offset<candidates.length;offset+=250){
          const batch=candidates.slice(offset,offset+250);
          const {data,error}=await (supabase as any).from("learning_sessions").select("id,notes")
            .eq("user_id",user.id).in("id",batch.map(candidate=>candidate.snapshotId));
          if(error)throw error;
          for(const marker of data||[])markersById.set(String(marker.id),marker);
        }

        const seeds:Array<Record<string,unknown>>=[];
        const resets:Array<{snapshotId:string;oldNote:string;newNote:string}>=[];
        const deltas:Array<{id:string;row:Record<string,unknown>;snapshotId:string;oldNote:string;newNote:string;newMinutes:number;delta:number;appid:number}>=[];
        for(const candidate of candidates){
          const {game,item,steamMinutes,snapshotId}=candidate;
          const marker=markersById.get(snapshotId);
          const previous=parseSteamSnapshotNote(marker?.notes);
          const nextNote=steamSnapshotNote(Number(game.appid),steamMinutes);
          if(!marker||!previous||previous.appid!==Number(game.appid)){
            seeds.push({id:snapshotId,user_id:user.id,learning_item_id:item.id,session_date:todayISO(),minutes:0,activity_type:"game_steam_snapshot",notes:nextNote});
            continue;
          }
          if(steamMinutes<=previous.minutes){
            if(steamMinutes<previous.minutes)resets.push({snapshotId,oldNote:String(marker.notes),newNote:nextNote});
            continue;
          }
          const rawDelta=steamMinutes-previous.minutes;
          // Subtract manual sessions already recorded since the previous Steam snapshot.
          const manualSinceSnapshot=(sessions.data||[]).filter((entry:any)=>
            entry.learning_item_id===item.id&&entry.activity_type==="game"&&Number(entry.minutes)>0&&
            (Date.parse(String(entry.created_at||""))||0)>previous.capturedAt
          ).reduce((sum:number,entry:any)=>sum+Math.max(0,Number(entry.minutes)||0),0);
          const delta=Math.max(0,rawDelta-manualSinceSnapshot);
          if(delta>0){
            const deltaId=await stableSteamRowId("steam-delta:"+user.id+":"+item.id+":"+game.appid+":"+previous.minutes+":"+steamMinutes);
            deltas.push({
              id:deltaId,
              row:{id:deltaId,user_id:user.id,learning_item_id:item.id,session_date:todayISO(),minutes:delta,activity_type:"game_steam",notes:"Tiempo detectado por Steam desde la última sincronización."},
              snapshotId,oldNote:String(marker.notes),newNote:nextNote,newMinutes:steamMinutes,delta,appid:Number(game.appid)
            });
          }else resets.push({snapshotId,oldNote:String(marker.notes),newNote:nextNote});
        }

        if(seeds.length){
          const {error}=await (supabase as any).from("learning_sessions").upsert(seeds,{onConflict:"id"});
          if(error)throw error;
        }
        if(deltas.length){
          const {error}=await (supabase as any).from("learning_sessions").upsert(deltas.map(entry=>entry.row),{onConflict:"id",ignoreDuplicates:true});
          if(error)throw error;
        }
        for(const change of [...resets,...deltas.map(entry=>({snapshotId:entry.snapshotId,oldNote:entry.oldNote,newNote:entry.newNote}))]){
          const {data,error}=await (supabase as any).from("learning_sessions").update({notes:change.newNote,session_date:todayISO()})
            .eq("id",change.snapshotId).eq("user_id",user.id).eq("notes",change.oldNote).select("id");
          if(error)throw error;
          const pending=deltas.find(entry=>entry.snapshotId===change.snapshotId&&entry.oldNote===change.oldNote);
          if(data?.length){
            if(pending){detectedMinutes+=pending.delta;detectedGames++;}
          }else if(pending){
            const {data:latest,error:readError}=await (supabase as any).from("learning_sessions").select("notes")
              .eq("id",change.snapshotId).eq("user_id",user.id).maybeSingle();
            if(readError)throw readError;
            const latestSnapshot=parseSteamSnapshotNote(latest?.notes);
            if(latestSnapshot?.appid!==pending.appid||latestSnapshot?.minutes!==pending.newMinutes){
              await (supabase as any).from("learning_sessions").delete().eq("id",pending.id).eq("user_id",user.id);
            }
          }
        }

        const createdItems=newItems.length?await m.createMany.mutateAsync(newItems):[];
        if(createdItems.length){
          const newMarkers=await Promise.all(createdItems.map(async(created:any)=>{
            const game=steamGames.find(candidate=>normalizeGameTitle(String(candidate.name||""))===normalizeGameTitle(String(created.title||"")));
            if(!game)return null;
            const id=await stableSteamRowId("steam-snapshot:"+user.id+":"+created.id+":"+game.appid);
            return {id,user_id:user.id,learning_item_id:created.id,session_date:todayISO(),minutes:0,activity_type:"game_steam_snapshot",notes:steamSnapshotNote(Number(game.appid),steamPlaytimeMinutes(game))};
          }));
          const valid=newMarkers.filter(Boolean);
          if(valid.length){
            const {error}=await (supabase as any).from("learning_sessions").upsert(valid,{onConflict:"id"});
            if(error)throw error;
          }
        }
        await Promise.all(pendingUpdates.map(({id,patch})=>m.update.mutateAsync({id,patch})));
        steamImportCompletedRef.current=steamImportSignature;
        if(detectedMinutes>0)toast.success("Steam detectó "+detectedMinutes+" minutos nuevos en "+detectedGames+" juego(s); quedaron en tu historial.");


      }catch(error){
        toast.error(error instanceof Error?"No se pudo completar la sincronización Steam: "+error.message:"No se pudo completar la sincronización Steam.");
      }finally{
        steamImportInFlightRef.current=null;
        void queryClient.invalidateQueries({queryKey:["lg","learning_items"]});
        void queryClient.invalidateQueries({queryKey:["lg","learning_sessions"]});
      }
    })();
  },[isGames,user?.id,steamGames,steamImportSignature,q.data,q.isLoading,sessions.data,sessions.isLoading,queryClient]);
  const loadSteamAchievements=useCallback(async(appid:number,force=false,steamid=PRIMARY_STEAM_PROFILE_ID)=>{
    const key=steamid+":"+appid;
    if(!force&&steamAchievementAttemptedRef.current.has(key))return;
    if(steamAchievementInFlightRef.current.has(key))return;
    steamAchievementInFlightRef.current.add(key);
    steamAchievementAttemptedRef.current.add(key);
    setSteamAchievementStates(current=>({...current,[key]:{...current[key],loading:true,error:undefined}}));
    try{
      const source=steamid===SECONDARY_STEAM_PROFILE_ID?"&source=brother":"";
      const data=await requestSteamApi<import("@/components/learning/SteamLibraryPanel").SteamAchievementsResponse>("/api/steam/achievements?appid="+encodeURIComponent(String(appid))+source);
      setSteamAchievementStates(current=>({...current,[key]:{data}}));
    }catch(error){
      setSteamAchievementStates(current=>({...current,[key]:{error:error instanceof Error?error.message:"No se pudieron consultar los logros."}}));
    }finally{
      steamAchievementInFlightRef.current.delete(key);
    }
  },[]);
  const secondarySteamByItemId=new Map<string,SteamGame>();
  for(const game of secondarySteamGames){
    const linkedItem=uniqueGameItems.find((item:any)=>String(item.id)===game.learningItemId)
      ||uniqueGameItems.find((item:any)=>normalizeGameTitle(String(item.title||""))===normalizeGameTitle(game.name));
    if(linkedItem)secondarySteamByItemId.set(String(linkedItem.id),game);
  }
  const secondarySteamGameForItem=(item:any)=>secondarySteamByItemId.get(String(item?.id||""));
  const steamAchievementKey=(game:SteamGame)=>String(game.steamid||PRIMARY_STEAM_PROFILE_ID)+":"+game.appid;

  const importSecondarySteamGames=useCallback(async(selectedGames:SteamGame[])=>{
    if(!user?.id||!selectedGames.length)return;
    try{
      const alreadyImported=new Set((sessions.data||[])
        .filter((entry:any)=>entry.activity_type==="game_steam_snapshot")
        .map((entry:any)=>parseSteamSnapshotNote(entry.notes))
        .filter((snapshot:any)=>snapshot?.steamid===SECONDARY_STEAM_PROFILE_ID)
        .map((snapshot:any)=>snapshot.appid));
      const freshGames=selectedGames.filter(game=>!alreadyImported.has(Number(game.appid)));
      if(!freshGames.length){toast.success("Los juegos seleccionados ya están vinculados.");return;}

      const existingByTitle=new Map<string,any>();
      for(const item of uniqueGameItems){
        const key=normalizeGameTitle(String(item.title||""));
        if(key&&!existingByTitle.has(key))existingByTitle.set(key,item);
      }
      const gamesToCreate=new Map<string,SteamGame>();
      const links=freshGames.map(game=>{
        const key=normalizeGameTitle(String(game.name||""));
        if(!key)throw new Error("Uno de los juegos seleccionados no tiene un título válido.");
        const existing=existingByTitle.get(key);
        if(!existing&&!gamesToCreate.has(key))gamesToCreate.set(key,game);
        return {game,key,existing};
      });
      const createdItems=gamesToCreate.size?await m.createMany.mutateAsync([...gamesToCreate.values()].map(game=>({
        user_id:user.id,title:String(game.name),kind:"video_game",minutes_total:0,
        platform:"Steam · mcdowell_kurumi",
        cover_path:"https://cdn.akamai.steamstatic.com/steam/apps/"+game.appid+"/library_600x900_2x.jpg",
        status:"active",notes:null,progress:0,genre:null
      }))):[];
      const createdByTitle=new Map<string,any>();
      for(const item of createdItems||[]){
        const key=normalizeGameTitle(String(item.title||""));
        if(key&&!createdByTitle.has(key))createdByTitle.set(key,item);
      }
      const linkedRows=await Promise.all(links.map(async({game,key,existing})=>{
        const item=existing||createdByTitle.get(key);
        if(!item)throw new Error("No se pudo asociar "+game.name+" con su ficha en POS.");
        const markerId=await stableSteamRowId("steam-snapshot:"+user.id+":"+item.id+":"+SECONDARY_STEAM_PROFILE_ID+":"+game.appid);
        return {id:markerId,user_id:user.id,learning_item_id:item.id,session_date:todayISO(),minutes:0,activity_type:"game_steam_snapshot",notes:steamSnapshotNote(Number(game.appid),steamPlaytimeMinutes(game),Date.now(),SECONDARY_STEAM_PROFILE_ID,game.source==="family"?"family":"own",game.playable!==false)};
      }));
      const {error}=await (supabase as any).from("learning_sessions").upsert(linkedRows,{onConflict:"id"});
      if(error)throw error;
      await Promise.all([
        queryClient.invalidateQueries({queryKey:["lg","learning_items"]}),
        queryClient.invalidateQueries({queryKey:["lg","learning_sessions"]}),
        queryClient.invalidateQueries({queryKey:["steam","secondary-library",user.id,SECONDARY_STEAM_PROFILE_ID]})
      ]);
      const reused=links.filter(entry=>Boolean(entry.existing)).length;
      toast.success("Vinculación completada: "+reused+" fichas existentes conservadas y "+(createdItems||[]).length+" fichas nuevas. Los tiempos manuales de POS no se modificaron.");
      setShowSecondaryLibrary(false);
    }catch(error){
      toast.error(error instanceof Error?"No se pudieron vincular los juegos seleccionados: "+error.message:"No se pudieron vincular los juegos seleccionados.");
    }
  },[user?.id,sessions.data,uniqueGameItems,m.createMany,queryClient]);
  const resetForm=()=>{setTitle("");setKind(isGames?"video_game":"course");setNotes("");setGoalDescription("");setGoalDate("");setGameProgress("0");setGameMinutes("0");setPlatform("");setGenre("");setEditingId(null);setAdding(false);};
  const startEdit=(item:any)=>{const sessionTotal=(sessions.data||[]).filter((entry:any)=>entry.learning_item_id===item.id).reduce((sum:number,entry:any)=>sum+Math.max(0,Number(entry.minutes)||0),0);const steamTotal=steamPlaytimeMinutes(primarySteamGameForTitle(String(item.title||"")));setTitle(item.title||"");setKind(item.kind==="game"?"video_game":item.kind||"other");setNotes(item.notes||"");setGoalDescription(item.goal_description||"");setGoalDate(item.goal_date||"");setGameProgress(String(item.progress??0));setGameMinutes(minutesToHoursInput(primarySteamGameForTitle(String(item.title||""))?steamTotal:Math.max(sessionTotal,Math.max(0,Number(item.minutes_total)||0))));setPlatform(item.platform||"");setGenre(item.genre||"");setEditingId(item.id);setAdding(true);};
  const saveItem=async()=>{
    const isGame=kind==="video_game"||kind==="game";
    if(!title.trim()){toast.error("Escribe el nombre del elemento.");return;}
    const progress=Math.min(100,Math.max(0,Number(gameProgress)||0));
    const cleanNotes=plainTextFromRichValue(notes);
    const parsedMinutes=hoursInputToMinutes(gameMinutes);
    if(isGame&&(parsedMinutes===null||parsedMinutes>1000000)){toast.error("Escribe un tiempo válido en horas (por ejemplo, 10,1).");return;}
    const existingItem=editingId?(q.data||[]).find((item:any)=>item.id===editingId):null;
    const matchedSteamGame=isGame?primarySteamGameForTitle(title.trim()):undefined;
    const savedMinutes=matchedSteamGame?steamPlaytimeMinutes(matchedSteamGame):parsedMinutes;
    let coverPath=existingItem?.cover_path??null;
    if(isGame&&!coverPath)coverPath=resolveLearningCoverUrl(await lookupLearningCover({kind:"game",title:title.trim()}));
    const coverPatch=isGame&&!existingItem?.cover_path?{cover_path:coverPath}:{};
    if(editingId){
      await m.update.mutateAsync({id:editingId,patch:{title:title.trim(),kind,notes:cleanNotes||null,goal_description:isGame?(goalDescription.trim()||null):null,goal_date:isGame?(goalDate||null):null,progress:isGame?progress:undefined,minutes_total:isGame?savedMinutes!:undefined,platform:isGame?(platform.trim()||null):null,genre:isGame?(genre.trim()||null):null,...coverPatch}});
      toast.success("Elemento actualizado.");
    }else{
      await m.create.mutateAsync({user_id:user?.id,title:title.trim(),kind,notes:cleanNotes||null,status:"active",goal_description:isGame?(goalDescription.trim()||null):null,goal_date:isGame?(goalDate||null):null,progress:isGame?progress:0,minutes_total:isGame?savedMinutes!:0,platform:isGame?(platform.trim()||null):null,genre:isGame?(genre.trim()||null):null,...coverPatch});
      toast.success(isGame&&coverPath?"Videojuego agregado con carátula sugerida.":"Elemento agregado.");
    }
    resetForm();
  };
  return <section className="space-y-3">
    {isGames&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1b2838]/20 bg-gradient-to-r from-[#171a21] to-[#26384b] p-3 text-white shadow-sm">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#66c0f4]/15 text-2xl" aria-hidden="true">🎮</div>
        <div className="min-w-0">
          <p className="font-semibold">Steam</p>
          {steamLibraryQuery.isLoading&&<p className="text-xs text-slate-300">Cargando los juegos de tu biblioteca…</p>}
          {steamLibraryQuery.isError&&<p className="text-xs text-rose-200">No se pudo actualizar la biblioteca. Revisa el estado de Steam en Integraciones.</p>}
          {steamLibraryQuery.isSuccess&&<p className="text-xs text-slate-300">{steamGames.length.toLocaleString("es-CO")} juegos recibidos · {((Number(steamLibraryQuery.data?.total_playtime_minutes)||0)/60).toLocaleString("es-CO",{maximumFractionDigits:1})} h registradas en Steam</p>}
          <p className="text-[10px] text-slate-400">La conexión y la actualización se administran desde Integraciones.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/integraciones" className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-white/25 px-3 text-sm font-medium text-white transition hover:bg-white/10">
          Administrar conexión <ExternalLink className="h-3.5 w-3.5"/>
        </Link>
        <a href="https://steamcommunity.com/profiles/76561199548249989/" target="_blank" rel="noreferrer" className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-white/25 px-3 text-sm font-medium text-white transition hover:bg-white/10">
          Mi perfil <ExternalLink className="h-3.5 w-3.5"/>
        </a>
      </div>
    </div>}
    {isGames&&<div className="flex justify-end">
      <Button type="button" size="sm" variant="outline" onClick={()=>setShowSecondaryLibrary(value=>!value)}>
        <Plus className="mr-1.5 h-4 w-4"/>{showSecondaryLibrary?"Cerrar importación":"Agregar juegos de Akari"}
      </Button>
    </div>}
    {isGames&&showSecondaryLibrary&&<SteamSecondaryLibraryPanel alreadyImportedAppIds={importedSecondaryAppIds} onImportSelected={importSecondarySteamGames} onClose={()=>setShowSecondaryLibrary(false)}/>}

    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">{isGames?"Mi biblioteca de videojuegos":"Otros aprendizajes"}</h2><p className="text-xs text-muted-foreground">{isGames?"Tus juegos activos, tiempo jugado y progreso de cada historia.":"Cursos, podcasts, videos y certificaciones."}</p></div><div className="flex flex-wrap items-center gap-2">
      <LearningSortControl value={sort} onChange={setSort} includeGenre={isGames}/>
      <Button size="sm" onClick={()=>{if(adding)resetForm();else{setEditingId(null);setTitle("");setKind(isGames?"video_game":"course");setNotes("");setGoalDescription("");setGoalDate("");setGameProgress("0");setGameMinutes("0");setPlatform("");setGenre("");setAdding(true)}}}>{adding?"Cerrar":"Agregar"} {adding?<X className="ml-1 h-4 w-4"/>:<Plus className="ml-1 h-4 w-4"/>}</Button>
    </div>
    </div>
    {adding&&<div ref={editFormRef} id="learning-item-editor" className="glass max-w-2xl space-y-2 rounded-2xl border border-primary/30 p-3">
      {editingId&&<div className="flex items-center gap-2 rounded-xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary"><Pencil className="h-4 w-4 shrink-0"/><span className="min-w-0">Editando videojuego: <span className="break-words">{title}</span></span></div>}
      <div className="grid gap-2 sm:grid-cols-[1fr_190px_auto]">
        <Input placeholder={isGames?"Nombre del videojuego":"Nombre del curso o recurso"} value={title} onChange={e=>setTitle(e.target.value)}/>
        {!isGames&&<select className="h-10 rounded-md border bg-background px-3 text-sm" value={kind} onChange={e=>setKind(e.target.value)}>
          <option value="course">Curso</option><option value="podcast">Podcast</option><option value="video">Video</option><option value="certification">Certificación</option><option value="other">Otro</option>
        </select>}
        <Button size="sm" disabled={!title.trim()||m.create.isPending||m.update.isPending} onClick={()=>void saveItem()}><Save className="mr-1 h-3.5 w-3.5"/>{editingId?"Guardar":"Agregar"}</Button>
      </div>
      {(isGames||editingId)&&<textarea className="min-h-16 w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm" rows={2} placeholder={isGames?"Notas, edición, plataforma o detalles del juego (opcional)":"Notas o descripción (opcional)"} value={notes} onChange={e=>setNotes(e.target.value)}/>}
      {isGames&&<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-xs text-muted-foreground">Plataforma
          <select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={platform} onChange={e=>setPlatform(e.target.value)}>
            <option value="">Elegir plataforma</option>
            {platform&&!GAME_PLATFORMS.includes(platform)&&<option value={platform}>{platform}</option>}            {GAME_PLATFORMS.map(value=><option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Género
          <select className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={genre} onChange={e=>setGenre(e.target.value)}>
            <option value="">Elegir género</option>
            {genre&&!GAME_GENRES.includes(genre)&&<option value={genre}>{genre}</option>}
            {GAME_GENRES.map(value=><option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Objetivo<Input className="mt-1" placeholder="Ej. Terminar la historia" value={goalDescription} onChange={e=>setGoalDescription(e.target.value)}/></label>
        <label className="text-xs text-muted-foreground">Fecha objetivo<Input className="mt-1" type="date" value={goalDate} onChange={e=>setGoalDate(e.target.value)}/></label>
        <label className="text-xs text-muted-foreground">Avance (%)<Input className="mt-1" type="number" min="0" max="100" value={gameProgress} onChange={e=>setGameProgress(e.target.value)}/></label>
        <label className="text-xs text-muted-foreground">Tiempo acumulado (HH:MM)<Input className="mt-1" type="text" inputMode="text" placeholder="Ej. 10:15" value={gameMinutes} disabled={Boolean(primarySteamGameForTitle(title.trim()))} onChange={e=>setGameMinutes(e.target.value)}/>{primarySteamGameForTitle(title.trim())&&<span className="mt-1 block text-[10px] text-[#4b9bc8]">Este tiempo lo actualiza Steam.</span>}</label>
      </div>}
      {editingId&&<p className="text-xs text-muted-foreground">{isGames?"Puedes actualizar la ficha y el tiempo acumulado. Las sesiones detalladas se corrigen desde la tarjeta del videojuego.":"Puedes actualizar el nombre, la categoría y la descripción."}</p>}
    </div>}
    {!isGames&&<div className="flex flex-wrap gap-1.5">
      {[["all","Todos"],["course","Cursos"],["podcast","Podcasts"],["video","Videos"],["certification","Certificaciones"]].map(([value,label])=><button key={value} type="button" onClick={()=>setFilter(value)} className={"rounded-full border px-3 py-1.5 text-xs "+(filter===value?"border-primary bg-primary/10 font-semibold text-primary":"text-muted-foreground hover:bg-accent")}>{label}</button>)}
    </div>}
    {q.isError&&<ErrorState message={q.error instanceof Error?q.error.message:"No se pudieron cargar los recursos de aprendizaje."}/>}
    {visibleItems.length===0&&!q.isError&&<div className="glass rounded-2xl p-4 text-sm text-muted-foreground">{isGames?"Todavía no has agregado videojuegos. Pulsa Agregar para registrar el que estás jugando.":"Todavía no hay elementos en esta categoría. Pulsa Agregar para crear uno."}</div>}
    <div className={isGames?"grid grid-cols-1 gap-3 md:grid-cols-3":"grid grid-cols-1 gap-3 sm:grid-cols-2"}>
      {visibleItems.map((item:any)=>{
        const duplicateItems=isGameItem(item)?items.filter((candidate:any)=>isGameItem(candidate)&&normalizeGameTitle(String(candidate.title||""))===normalizeGameTitle(String(item.title||""))):[item];
        const duplicateIds=new Set(duplicateItems.map((entry:any)=>entry.id));
        const itemSessions=(sessions.data||[]).filter((entry:any)=>duplicateIds.has(entry.learning_item_id)).sort((a:any,b:any)=>String(b.session_date||"").localeCompare(String(a.session_date||""))||String(b.created_at||"").localeCompare(String(a.created_at||"")));
        const playedSessions=itemSessions.filter((entry:any)=>Number(entry.minutes)>0);
        const previousSessionSum=playedSessions.reduce((sum:number,entry:any)=>sum+Math.max(0,Number(entry.minutes)||0),0);
        const storedMinutes=isGameItem(item)?Math.max(0,...duplicateItems.map((entry:any)=>Number(entry.minutes_total)||0)):0;
        const steamGame=isGameItem(item)?primarySteamGameForTitle(String(item.title||"")):undefined;
        const secondarySteamGame=isGameItem(item)?secondarySteamGameForItem(item):undefined;
        const steamCurrentMinutes=isGameItem(item)?steamPlaytimeMinutes(steamGame):0;
        const minutesPlayed=steamGame?steamCurrentMinutes:Math.max(previousSessionSum,storedMinutes);
        const hasCompletionReward=itemSessions.some((entry:any)=>entry.activity_type==="game_completion");
        return <OtherLearningCard
          key={item.id} item={item} minutesPlayed={minutesPlayed} sessionCount={playedSessions.length}
          recentSessions={item.kind==="chess"?playedSessions:[]} sessionHistory={isGameItem(item)?playedSessions:[]}
          hasCompletionReward={hasCompletionReward}
          steamGame={steamGame}
          secondarySteamGame={secondarySteamGame}
          steamAchievementState={steamGame?steamAchievementStates[steamAchievementKey(steamGame)]:undefined}
          secondarySteamAchievementState={secondarySteamGame?steamAchievementStates[steamAchievementKey(secondarySteamGame)]:undefined}
          onLoadSteamAchievements={loadSteamAchievements}
          onUpdateSession={async(id:string,patch:Record<string,unknown>)=>{
            const oldEntry=playedSessions.find((entry:any)=>entry.id===id);
            const owner=duplicateItems.find((entry:any)=>entry.id===oldEntry?.learning_item_id)??item;
            const ownerSessions=playedSessions.filter((entry:any)=>entry.learning_item_id===owner.id);
            const oldSum=ownerSessions.reduce((sum:number,entry:any)=>sum+Math.max(0,Number(entry.minutes)||0),0);
            const nextSum=Math.max(0,oldSum+(Number(patch.minutes??oldEntry?.minutes??0)-Number(oldEntry?.minutes??0)));
            const currentTotal=Math.max(oldSum,Math.max(0,Number(owner.minutes_total)||0));
            await sessionMutation.update.mutateAsync({id,patch});
            if(primarySteamGameForTitle(String(owner.title||"")))return;
            await m.update.mutateAsync({id:owner.id,patch:{minutes_total:Math.max(0,currentTotal+(nextSum-oldSum))}});
          }}
          onUpdateLegacyTotal={(minutes:number)=>m.update.mutateAsync({id:item.id,patch:{minutes_total:minutes}})}
          onEdit={()=>startEdit(item)}
          onRecordSession={async(minutes:number,sessionDate?:string,source?:string,progress?:number)=>{
            const currentTotal=Math.max(previousSessionSum,storedMinutes);
            await sessionMutation.create.mutateAsync({
              user_id:user?.id,learning_item_id:item.id,
              session_date:(item.kind==="chess"||isGameItem(item))&&sessionDate?sessionDate:todayISO(),minutes,
              activity_type:item.kind==="chess"?"chess":isGameItem(item)?"game":"study",
              notes:item.kind==="chess"?"Ajedrez · "+(source==="chess.com"?"chess.com (online)":source==="duolingo"?"Duolingo (práctica)":"Presencial"):"Videojuego: "+item.title
            });
            if(isGameItem(item)&&!primarySteamGameForTitle(String(item.title||"")))await m.update.mutateAsync({id:item.id,patch:{minutes_total:currentTotal+minutes}});
            if(isGameItem(item)&&typeof progress==="number"&&progress!==Number(item.progress??0))await m.update.mutateAsync({id:item.id,patch:{progress}});
          }}
          onCompleteGame={async()=>{
            await m.update.mutateAsync({id:item.id,patch:{progress:100,status:"completed",completed_on:todayISO()}});
            await sessionMutation.create.mutateAsync({user_id:user?.id,learning_item_id:item.id,session_date:todayISO(),minutes:0,activity_type:"game_completion",notes:"Videojuego terminado: "+item.title});
          }}
          onDelete={async()=>{if(item.cover_path&&!/^https?:\/\//i.test(String(item.cover_path)))await privateMediaService.removePhoto(String(item.cover_path)).catch(()=>undefined);await m.remove.mutateAsync(item.id);}}
          onSaveCover={(cover_path:string)=>m.update.mutateAsync({id:item.id,patch:{cover_path}})}
        />;
      })}
    </div>
  </section>;
}

function FlagIcon({locale}:{locale:string}){
  const country=locale.split("-")[1]||"";
  const common={viewBox:"0 0 30 20",className:"inline-block h-5 w-7 shrink-0 overflow-hidden rounded-[3px] border border-black/10 shadow-sm",role:"img","aria-label":"Bandera "+country};
  if(country==="FR")return <svg {...common}><rect width="10" height="20" fill="#1b3f8b"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ed2939"/></svg>;
  if(country==="IT")return <svg {...common}><rect width="10" height="20" fill="#009246"/><rect x="10" width="10" height="20" fill="#fff"/><rect x="20" width="10" height="20" fill="#ce2b37"/></svg>;
  if(country==="BR")return <svg {...common}><rect width="30" height="20" fill="#009b3a"/><path d="M15 2 L27 10 15 18 3 10Z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.4" fill="#002776"/></svg>;
  if(country==="PT")return <svg {...common}><rect width="12" height="20" fill="#006600"/><rect x="12" width="18" height="20" fill="#ff0000"/><circle cx="12" cy="10" r="3" fill="#ffdf00"/></svg>;
  if(country==="CA")return <svg {...common}><rect width="7" height="20" fill="#d80621"/><rect x="7" width="16" height="20" fill="#fff"/><rect x="23" width="7" height="20" fill="#d80621"/><path d="M15 4l1.2 3 2-.8-1 2.4 2 1.2-2.5.3.3 2.5-2-1.4-2 1.4.3-2.5-2.5-.3 2-1.2-1-2.4 2 .8Z" fill="#d80621"/></svg>;
  if(country==="GB")return <svg {...common}><rect width="30" height="20" fill="#012169"/><path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="5"/><path d="M0 0L30 20M30 0L0 20" stroke="#c8102e" strokeWidth="2"/><path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="7"/><path d="M15 0V20M0 10H30" stroke="#c8102e" strokeWidth="3"/></svg>;
  if(country==="US")return <svg {...common}><rect width="30" height="20" fill="#fff"/>{Array.from({length:7},(_,i)=><rect key={i} y={i*3} width="30" height="1.5" fill="#b22234"/>)}<rect width="13" height="11" fill="#3c3b6e"/>{Array.from({length:3},(_,i)=>Array.from({length:4},(_,j)=><circle key={i+"-"+j} cx={1.5+j*3} cy={1.5+i*3.2} r=".55" fill="#fff"/>))}</svg>;
  return <span className="inline-grid h-5 w-7 shrink-0 place-items-center rounded border text-[9px] font-bold">{country||"?"}</span>;
}
function Languages(){
  const q=useLGList("language_profiles");
  const s=useLGList("learning_sessions","session_date");
  const m=useLGMutations("language_profiles");
  const sm=useLGMutations("learning_sessions");
  const{user}=useAuth();
  const{date}=useGlobalDate();
  const[code,setCode]=useState("en"),[locale,setLocale]=useState("en-US"),[level,setLevel]=useState("A1"),[target,setTarget]=useState("B1"),[focus,setFocus]=useState(""),[minutes,setMinutes]=useState(""),[skill,setSkill]=useState("speaking");
  const selectedProfile=(q.data||[]).find((x:any)=>x.language_code===code&&(x.locale_code===locale||(!x.locale_code&&((LANGS.find((l:any)=>l.code===code)||LANGS[0]).variants[0][0]===locale))))||null;
  useEffect(()=>{if(selectedProfile){setLevel(selectedProfile.level||"A1");setTarget(selectedProfile.target_level||"B1");setFocus((selectedProfile.focus_areas||[]).join(", "))}else{setLevel("A1");setTarget("B1");setFocus("")}},[code,locale,q.data]);
  const saveLanguage=async()=>{
    const lang=(LANGS.find((x:any)=>x.code===code)||LANGS[0]);
    const patch={language_code:code,language_name:lang.name,locale_code:locale,country_name:(lang.variants.find((x:any)=>x[0]===locale)||["",""])[1],level,target_level:target,focus_areas:focus.split(",").map(x=>x.trim()).filter(Boolean)};
    if(selectedProfile)await m.update.mutateAsync({id:selectedProfile.id,patch});
    else await m.create.mutateAsync({user_id:user?.id,...patch});
    toast.success(selectedProfile?"Perfil de idioma actualizado.":"Idioma agregado a tu plan.");
  };
  const saveSession=async()=>{
    const value=Number(minutes);
    if(!Number.isFinite(value)||value<1||value>1440){toast.error("La duración debe estar entre 1 y 1440 minutos.");return;}
    if(!selectedProfile){toast.error("Primero agrega este idioma a tu plan.");return;}
    const session=await sm.create.mutateAsync({user_id:user?.id,session_date:date,minutes:value,activity_type:"language",resource_url:locale});
    await lifeGraphService.link("learning_session",session.id,"language_profile",selectedProfile.id,"practiced_language",{locale_code:locale,skill});
    setMinutes("");toast.success("Sesión registrada en tu historial.");
  };
  const skills:Record<string,string>={speaking:"Conversación",listening:"Escucha",reading:"Lectura",writing:"Escritura",vocabulary:"Vocabulario",grammar:"Gramática"};
  const[sort,setSort]=useState<LearningSort>("used_desc");
  const[showAllSessions,setShowAllSessions]=useState(true);
  useEffect(()=>setShowAllSessions(true),[locale]);
  const localeSessions=(s.data||[]).filter((entry:any)=>entry.resource_url===locale).sort((a:any,b:any)=>String(b.session_date||"").localeCompare(String(a.session_date||""))||String(b.created_at||"").localeCompare(String(a.created_at||"")));
  const visibleLocaleSessions=showAllSessions?localeSessions:localeSessions.slice(0,12);
  const sortedLanguages=[...(q.data||[])].sort((a:any,b:any)=>{const aCount=(s.data||[]).filter((entry:any)=>entry.resource_url===a.locale_code).length,bCount=(s.data||[]).filter((entry:any)=>entry.resource_url===b.locale_code).length;const names=String(a.language_name||"").localeCompare(String(b.language_name||""),"es",{sensitivity:"base"});if(sort==="title_asc")return names;if(sort==="title_desc")return -names;if(sort==="used_asc")return aCount-bCount||names;if(sort==="recent")return String(b.updated_at||b.created_at||"").localeCompare(String(a.updated_at||a.created_at||""))||names;if(sort==="oldest")return String(a.created_at||"").localeCompare(String(b.created_at||""))||names;return bCount-aCount||names;});
  return <section className="space-y-4">
    {(q.isError||s.isError)&&<ErrorState message={q.error instanceof Error?q.error.message:s.error instanceof Error?s.error.message:"No se pudieron cargar idiomas o sesiones."}/>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-stretch">
      <div className="glass order-2 flex h-full flex-col space-y-3 rounded-2xl p-4">
        <div><h2 className="font-semibold">Agregar o configurar un idioma</h2><p className="text-xs text-muted-foreground">Elige el idioma y su variante regional, define tu nivel actual y tu meta.</p></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-muted-foreground">Idioma<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={code} onChange={e=>{const v=e.target.value;setCode(v);setLocale((LANGS.find((x:any)=>x.code===v)||LANGS[0]).variants[0][0]);}}>{LANGS.map((x:any)=><option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">País / variante<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={locale} onChange={e=>setLocale(e.target.value)}>{(LANGS.find((x:any)=>x.code===code)||LANGS[0]).variants.map((x:any)=><option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">Nivel actual<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={level} onChange={e=>setLevel(e.target.value)}>{["A1","A2","B1","B2","C1","C2"].map(x=><option key={x}>{x}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">Meta<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={target} onChange={e=>setTarget(e.target.value)}>{["A2","B1","B2","C1","C2"].map(x=><option key={x}>{x}</option>)}</select></label>
        </div>
        <Input placeholder="Enfoques: hablar, escuchar, vocabulario…" value={focus} onChange={e=>setFocus(e.target.value)}/>
        <Button className="w-full sm:w-auto" onClick={()=>void saveLanguage()} disabled={m.create.isPending||m.update.isPending}><Plus className="mr-1 h-4 w-4"/>{selectedProfile?"Guardar cambios":"Agregar idioma"}</Button>
      </div>

      <div className="glass order-1 flex h-full flex-col space-y-3 rounded-2xl p-4">
        <div><h2 className="font-semibold">Registrar práctica</h2><p className="text-xs text-muted-foreground">Guarda cada sesión para medir tu constancia y tiempo de estudio.</p></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-muted-foreground">Idioma<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={code} onChange={e=>{const v=e.target.value;setCode(v);setLocale((LANGS.find((x:any)=>x.code===v)||LANGS[0]).variants[0][0]);}}>{LANGS.map((x:any)=><option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">Variante<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={locale} onChange={e=>setLocale(e.target.value)}>{(LANGS.find((x:any)=>x.code===code)||LANGS[0]).variants.map((x:any)=><option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">Actividad<select className="h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground" value={skill} onChange={e=>setSkill(e.target.value)}>{Object.entries(skills).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <label className="space-y-1 text-xs text-muted-foreground">Duración (minutos)<Input type="number" min="1" max="1440" placeholder="Ej. 25" value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
        </div>
        <Button className="w-full sm:w-auto" disabled={!minutes||!selectedProfile||sm.create.isPending} onClick={()=>void saveSession()}><Save className="mr-1 h-4 w-4"/>{sm.create.isPending?"Guardando…":"Registrar sesión"}</Button>
        {!selectedProfile&&<p className="text-xs text-amber-600">Agrega primero el idioma y la variante para habilitar el registro.</p>}
      </div>
    </div>

    <div className="glass space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Mis idiomas</h2><p className="text-xs text-muted-foreground">Selecciona una tarjeta para editar el nivel y la meta.</p></div><LearningSortControl value={sort} onChange={setSort}/></div>
      {(q.data||[]).length===0?<p className="rounded-xl bg-muted/40 p-3 text-sm text-muted-foreground">Todavía no has agregado idiomas. Usa el formulario de arriba para comenzar.</p>:<div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{sortedLanguages.map((x:any)=><button type="button" key={x.id} onClick={()=>{setCode(x.language_code);setLocale(x.locale_code||((LANGS.find((l:any)=>l.code===x.language_code)||LANGS[0]).variants[0][0]));}} className={"flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition hover:border-primary "+(selectedProfile?.id===x.id?"border-primary bg-primary/5":"bg-background/50")}>
        <FlagIcon locale={x.locale_code||((LANGS.find((l:any)=>l.code===x.language_code)||LANGS[0]).variants[0][0])}/>
        <span className="min-w-0 flex-1"><b className="block text-sm">{x.language_name} · {x.country_name||x.locale_code}</b><span className="text-xs text-muted-foreground">Nivel {x.level} → meta {x.target_level||"—"}</span><span className="block text-[11px] text-muted-foreground">{(x.focus_areas||[]).join(" · ")||"Sin enfoque definido"}</span></span>
        <span className="text-right text-xs text-muted-foreground">{(s.data||[]).filter((z:any)=>z.resource_url===x.locale_code).length}<span className="block">sesiones</span></span>
      </button>)}</div>}
    </div>
    <div className="glass space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Historial de práctica · {localeSessions.length} sesiones</h2><p className="text-xs text-muted-foreground">Sesiones registradas para {localeInfo(locale).language} · {localeInfo(locale).country}.</p></div>{localeSessions.length>12&&<Button size="sm" variant="outline" onClick={()=>setShowAllSessions(value=>!value)}>{showAllSessions?"Mostrar menos":`Ver las ${localeSessions.length} sesiones`}</Button>}</div>
      {localeSessions.length===0?<p className="text-sm text-muted-foreground">Aún no hay sesiones para esta variante. Registra la primera arriba.</p>:<div className="space-y-2">{visibleLocaleSessions.map((entry:any)=><div key={entry.id} className="flex items-center gap-3 rounded-xl border p-3"><FlagIcon locale={entry.resource_url||locale}/><div className="min-w-0 flex-1"><p className="text-sm font-medium">Práctica de idioma{entry.skill==="Duolingo"?" · Duolingo":""} · {Number(entry.minutes)>0?entry.minutes+" min":"Duración no registrada"}</p><p className="text-xs text-muted-foreground">{entry.session_date}</p></div><Button size="icon" variant="ghost" aria-label="Eliminar sesión" onClick={()=>void sm.remove.mutateAsync(entry.id)}><Trash2 className="h-4 w-4 text-destructive"/></Button></div>)}</div>}
    </div>
  </section>;
}