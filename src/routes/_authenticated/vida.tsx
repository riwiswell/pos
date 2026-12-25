import { useMemo, useState } from "react";
import { toast } from "sonner";
import { createFileRoute } from "@tanstack/react-router";
import { Activity, Bike, CheckSquare, Flag, ListTodo, Plus, Trash2, GitBranch, Sparkles, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { GlobalDateHeader } from "@/components/common/GlobalDateHeader"; import { ErrorState } from "@/components/common/States"; import { HelpTip } from "@/components/common/HelpTip"; import { RichTextEditor } from "@/components/common/RichTextEditor";
import { useGlobalDate } from "@/hooks/use-global-date"; import { useLGList,useLGMutations } from "@/hooks/use-life-graph"; import { useAuth } from "@/hooks/use-auth";
import { useHabits } from "@/hooks/use-habits";
import { usePersonalRecentList } from "@/hooks/use-personal-domains";
import { GoalsPage, DreamMapPage } from "@/components/life/GoalsAndDreams";
import { SportActivitiesPanel } from "@/components/life/SportActivitiesPanel";
import { LifeActivityFeed } from "@/components/dashboard/LifeActivityFeed";
import { HabitsPage } from "@/routes/_authenticated/habitos";
export const Route=createFileRoute("/_authenticated/vida")({component:LifePage});
type Tab="goals"|"dreams"|"routines"|"checklists"|"bucket"|"connections"|"habitos"|"sports";
function LifePage(){const {date}=useGlobalDate();const links=useLGList("life_links");const[tab,setTab]=useState<Tab>(()=>{if(typeof window==="undefined")return "goals";const requested=new URLSearchParams(window.location.search).get("tab");return ["goals","dreams","routines","checklists","bucket","connections","habitos","sports"].includes(requested??"")?(requested as Tab):"goals";});const selectTab=(next:Tab)=>{setTab(next);if(typeof window!=="undefined"){const url=new URL(window.location.href);url.searchParams.set("tab",next);window.history.replaceState(window.history.state,"",url.toString());}};return <div className="space-y-5 pb-24"><GlobalDateHeader/><div><h1 className="flex items-center gap-2 text-xl font-semibold">Vida <HelpTip helpKey="life" /></h1><p className="text-sm text-muted-foreground">Objetivos, Mapa de Sueños, rutinas, experiencias y conexiones entre tus áreas.</p></div><LifeActivityFeed date={date} connections={links.data??[]} connectionsLoading={links.isLoading}/><div className="flex flex-wrap gap-1.5">{([["goals","Metas",Flag],["habitos","Hábitos",Activity],["sports","Deportes",Bike],["dreams","Mapa de Sueños",Sparkles],["routines","Rutinas",ListTodo],["checklists","Checklists",CheckSquare],["bucket","Bucket List",Flag],["connections","Conexiones",GitBranch]] as const).map(([id,label,I])=><button key={id} type="button" onClick={()=>selectTab(id)} className={"rounded-full border px-3 py-1.5 text-xs "+(tab===id?"border-primary bg-primary/10":"border-border") }><I className="mr-1 inline h-3.5 w-3.5"/>{label}</button>)}</div>{tab==="habitos"?<HabitsPage embedded/>:tab==="goals"?<GoalsPage/>:tab==="dreams"?<DreamMapPage/>:tab==="routines"?<Routines/>:tab==="checklists"?<Checklists/>:tab==="connections"?<Connections/>:tab==="sports"?<SportActivitiesPanel/>:<Bucket/>}</div>}

function Connections(){
 const goals=useLGList("life_goals");
 const routines=useLGList("routines");
 const work=useLGList("work_items");
 const learning=useLGList("learning_items");
 const relationships=useLGList("relationships");
 const spiritual=useLGList("spiritual_goals");
 const spiritualEntries=useLGList("spiritual_entries","entry_date");
 const habits=useHabits(false);
 const health=usePersonalRecentList<any>("health_metrics","metric_date",40);
 const diary=usePersonalRecentList<any>("journal_entries","entry_date",40);
 const links=useLGList("life_links");
 const mutations=useLGMutations("life_links");
 const allLinks=links.data??[];
 const isAutomaticLink=(link:any)=>{
  const signature=`${link.from_type}:${link.to_type}:${link.relation}`;
  return [
   "routine_log:routine:logs_routine",
   "work_session:work_item:worked_on",
   "learning_session:learning_item:studied_item",
   "learning_note:learning_item:belongs_to",
   "relationship_interaction:relationship:interaction_with",
   "checklist_item:checklist:belongs_to",
   "menstrual_record:menstrual_profile:belongs_to",
   "work_item:work_item:subtask_of",
   "journal_entry:work_item:became_project",
   "life_goal:life_goal:subgoal_of",
   "learning_session:relationship:watched_movie_with",
   "learning_session:relationship:watched_series_with",
  ].includes(signature);
 };
 // Preserve manual links created before the origin metadata was introduced.
 const manualLinks=allLinks.filter((link:any)=>link.metadata?.origin==="vida.connections"||!isAutomaticLink(link));
 const automaticLinks=allLinks.filter((link:any)=>link.metadata?.origin!=="vida.connections"&&isAutomaticLink(link));
 const [fromType,setFromType]=useState("life_goal");
 const [fromId,setFromId]=useState("");
 const [toType,setToType]=useState("work_item");
 const [toId,setToId]=useState("");
 const [relation,setRelation]=useState("supports_goal");
 const groups=useMemo(()=>[
  {type:"life_goal",label:"Meta",items:(goals.data??[]).map((x:any)=>({id:x.id,title:x.title}))},
  {type:"routine",label:"Rutina",items:(routines.data??[]).map((x:any)=>({id:x.id,title:x.title}))},
  {type:"work_item",label:"Proyecto o tarea",items:(work.data??[]).map((x:any)=>({id:x.id,title:x.title}))},
  {type:"learning_item",label:"Libro o aprendizaje",items:(learning.data??[]).map((x:any)=>({id:x.id,title:x.title}))},
  {type:"relationship",label:"Relación",items:(relationships.data??[]).map((x:any)=>({id:x.id,title:x.name}))},
  {type:"spiritual_goal",label:"Meta espiritual",items:(spiritual.data??[]).map((x:any)=>({id:x.id,title:x.title}))},
  {type:"spiritual_entry",label:"Registro espiritual",items:(spiritualEntries.data??[]).map((x:any)=>({id:x.id,title:x.title||"Reflexión · "+x.entry_date}))},
  {type:"habit",label:"Hábito",items:(habits.data??[]).map((x:any)=>({id:x.id,title:x.name}))},
  {type:"health_metric",label:"Registro de Salud",items:(health.data??[]).map((x:any)=>({id:x.id,title:"Salud · "+x.metric_date}))},
  {type:"journal_entry",label:"Entrada del Diario",items:(diary.data??[]).map((x:any)=>({id:x.id,title:x.title||"Diario · "+x.entry_date}))},
 ],[goals.data,routines.data,work.data,learning.data,relationships.data,spiritual.data,spiritualEntries.data,habits.data,health.data,diary.data]);
 const fromGroup=groups.find(x=>x.type===fromType);
 const toGroup=groups.find(x=>x.type===toType);
 const fromRecords=fromGroup?.items??[];
 const toRecords=toGroup?.items??[];
 const resolve=(type:string,id:string)=>{
  const group=groups.find(x=>x.type===type);
  return group?.items.find(x=>x.id===id)?.title??"Registro vinculado";
 };
 const save=async()=>{
  if(!fromId||!toId||fromId===toId&&fromType===toType){toast.error("Selecciona dos registros diferentes.");return;}
  await mutations.create.mutateAsync({
   from_type: fromType,
   from_id: fromId,
   to_type: toType,
   to_id: toId,
   relation: relation,
   metadata: { origin: "vida.connections" },
  });
  toast.success("Conexión guardada en el Life Graph.");
  setFromId("");setToId("");
 };
 const loading=goals.isLoading||routines.isLoading||work.isLoading||learning.isLoading||relationships.isLoading||spiritual.isLoading||spiritualEntries.isLoading||habits.isLoading||health.isLoading||diary.isLoading;
 const failed=goals.isError||routines.isError||work.isError||learning.isError||relationships.isError||spiritual.isError||spiritualEntries.isError||habits.isError||health.isError||diary.isError||links.isError;
 return <div className="space-y-4">
  <section className="glass space-y-3 rounded-2xl p-4">
   <div className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-primary"/><h2 className="font-semibold">Conectar áreas de tu vida</h2></div>
   <p className="text-sm text-muted-foreground">Conecta dos registros que ya existen, por ejemplo una sesión de lectura con una meta. No registra actividades ni actualiza por sí sola el progreso de las metas; solo crea una relación entre esos registros.</p>
   {loading?<p className="text-sm text-muted-foreground">Cargando registros…</p>:failed?<ErrorState message="No se pudieron cargar todos los registros para crear conexiones."/>:
    <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-end">
     <div className="space-y-2">
      <Label>Origen</Label>
      <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={fromType} onChange={e=>{setFromType(e.target.value);setFromId("");}}>
       {groups.map(group=><option key={group.type} value={group.type}>{group.label}</option>)}
      </select>
      <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={fromId} onChange={e=>setFromId(e.target.value)}>
       <option value="">Selecciona un registro…</option>
       {fromRecords.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
     </div>
     <div className="flex justify-center pb-1 text-primary"><GitBranch className="h-5 w-5 rotate-90 md:rotate-0"/></div>
     <div className="space-y-2">
      <Label>Destino</Label>
      <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={toType} onChange={e=>{setToType(e.target.value);setToId("");}}>
       {groups.map(group=><option key={group.type} value={group.type}>{group.label}</option>)}
      </select>
      <select className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={toId} onChange={e=>setToId(e.target.value)}>
       <option value="">Selecciona un registro…</option>
       {toRecords.filter(item=>fromType!==toType||item.id!==fromId).map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
     </div>
     <div className="space-y-2 md:col-span-3 md:flex md:items-end md:gap-3">
      <div className="min-w-0 flex-1"><Label htmlFor="life-connection-relation">Tipo de conexión</Label><select id="life-connection-relation" className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={relation} onChange={e=>setRelation(e.target.value)}><option value="supports_goal">Apoya esta meta</option><option value="depends_on">Depende de</option><option value="related_to">Está relacionado con</option><option value="inspires">Inspira</option><option value="measures_progress">Mide el progreso de</option><option value="belongs_to">Forma parte de</option></select></div>
      <Button disabled={!fromId||!toId||mutations.create.isPending} onClick={()=>void save()}>{mutations.create.isPending?"Conectando…":"Crear conexión"}</Button>
     </div>
    </div>
   }
  </section>
  <section className="glass space-y-3 rounded-2xl p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Tus conexiones manuales</h2><span className="text-xs text-muted-foreground">{manualLinks.length} manuales · {automaticLinks.length} automáticas</span></div>
   {links.isError?<ErrorState message={links.error instanceof Error?links.error.message:"No se pudieron cargar las conexiones."}/>:
    manualLinks.length===0
      ? <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">Todavía no has creado conexiones manuales. Los vínculos automáticos los genera POS para relacionar registros que nacen de una misma actividad; no tienes que crearlos ni administrarlos.</p>
      : <div className="space-y-2">{manualLinks.map((link:any)=><div key={link.id} className="flex items-center gap-3 rounded-xl border p-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><GitBranch className="h-4 w-4"/></span>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{resolve(link.from_type,link.from_id)}</p><p className="text-[11px] text-muted-foreground">{String(link.relation).replaceAll("_"," ")} → {resolve(link.to_type,link.to_id)}</p></div>
        <Button size="icon" variant="ghost" aria-label="Eliminar conexión manual" onClick={()=>void mutations.remove.mutateAsync(link.id)}><Trash2 className="h-4 w-4 text-destructive"/></Button>
      </div>)}</div>
   }
   {automaticLinks.length>0&&<details className="rounded-xl border p-3">
     <summary className="cursor-pointer text-sm font-medium">¿Qué son los {automaticLinks.length} vínculos automáticos?</summary>
     <p className="mt-2 text-xs text-muted-foreground">POS los crea al registrar acciones relacionadas, por ejemplo una sesión de aprendizaje con su libro, o un registro de hábito con el hábito correspondiente. Sirven para construir el historial transversal del sistema. No son conexiones que tengas que crear manualmente y se conservan para que el historial siga unido.</p>
   </details>}
  </section>
 </div>;
}

function Routines(){
 const q=useLGList("routines");
 const logs=useLGList("routine_logs","log_date");
 const m=useLGMutations("routines");
 const lm=useLGMutations("routine_logs");
 const {date}=useGlobalDate();
 const {user}=useAuth();
 const [title,setTitle]=useState("");
 const [freq,setFreq]=useState("daily");
 const [notes,setNotes]=useState("");
 const logByRoutine=useMemo(
  ()=>new Map((logs.data||[]).filter((entry:any)=>entry.log_date===date).map((entry:any)=>[entry.routine_id,entry])),
  [logs.data,date]
 );
 const activeRoutines=(q.data??[]).filter((item:any)=>item.active!==false);
 const archivedRoutines=(q.data??[]).filter((item:any)=>item.active===false);
 return <section className="glass space-y-3 rounded-2xl p-4">
  <div>
   <h2 className="font-semibold">Rutinas</h2>
   <p className="mt-1 text-sm text-muted-foreground">Para acciones que se repiten: una rutina es una secuencia o práctica habitual. Cada día puedes marcar si la cumpliste; el historial conserva las fechas.</p>
   <p className="mt-1 text-xs text-muted-foreground">Fecha que estás registrando: {date}</p>
  </div>
  {(q.isError||logs.isError)&&<ErrorState message={q.error instanceof Error?q.error.message:logs.error instanceof Error?logs.error.message:"No se pudieron cargar las rutinas y su historial."}/>}
  <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
   <Input placeholder="Ej. Rutina de mañana" value={title} onChange={e=>setTitle(e.target.value)}/>
   <select aria-label="Frecuencia de la rutina" className="h-10 rounded-md border bg-background px-3" value={freq} onChange={e=>setFreq(e.target.value)}>
    <option value="daily">Diaria</option><option value="weekly">Semanal</option><option value="custom">Personalizada</option>
   </select>
   <Button disabled={!title.trim()||m.create.isPending} onClick={()=>void m.create.mutateAsync({user_id:user?.id,title:title.trim(),frequency_rule:freq,notes:notes||null}).then(()=>{setTitle("");setNotes("")})}><Plus className="mr-1 h-4 w-4"/>Crear rutina</Button>
  </div>
  <RichTextEditor value={notes} onChange={setNotes} placeholder="Pasos o indicaciones de esta rutina…"/>
  {activeRoutines.length===0&&!q.isError&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No hay rutinas activas. Crea una rutina arriba para empezar.</p>}
  {activeRoutines.map((item:any)=>{
   const log:any=logByRoutine.get(item.id);
   return <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
    <button type="button" className={"rounded-full border px-3 py-1.5 text-xs "+(log?.completed?"border-primary bg-primary/10 text-primary":"")} onClick={()=>{
     if(log){void lm.update.mutate({id:log.id,patch:{completed:!log.completed}});}
     else{void lm.create.mutate({user_id:user?.id,routine_id:item.id,log_date:date,completed:true});}
    }}>{log?.completed?"Cumplida":"Marcar cumplida"}</button>
    <div className="min-w-0 flex-1">
     <p className="font-medium">{item.title}</p>
     <p className="text-xs text-muted-foreground">{item.frequency_rule==="daily"?"Diaria":item.frequency_rule==="weekly"?"Semanal":"Personalizada"}{log?.completed?" · Cumplida en esta fecha":""}</p>
    </div>
    <Button size="sm" variant="outline" onClick={()=>void m.update.mutateAsync({id:item.id,patch:{active:false}})}>Archivar</Button>
   </div>;
  })}
  {archivedRoutines.length>0&&<details className="rounded-xl border p-3">
   <summary className="cursor-pointer text-sm font-medium">Rutinas archivadas ({archivedRoutines.length})</summary>
   <div className="mt-2 space-y-2">{archivedRoutines.map((item:any)=><div key={item.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-2"><span className="text-sm text-muted-foreground">{item.title}</span><Button size="sm" variant="ghost" onClick={()=>void m.update.mutateAsync({id:item.id,patch:{active:true}})}>Restaurar</Button></div>)}</div>
  </details>}
 </section>;
}

function Checklists(){
 const q=useLGList("checklists");
 const itemsQuery=useLGList("checklist_items","position");
 const m=useLGMutations("checklists");
 const im=useLGMutations("checklist_items");
 const {user}=useAuth();
 const [title,setTitle]=useState("");
 const [notes,setNotes]=useState("");
 const [newItems,setNewItems]=useState<Record<string,string>>({});
 const itemsByChecklist=useMemo(()=>{
  const map=new Map<string,any[]>();
  for(const item of itemsQuery.data??[]){
   const rows=map.get(item.checklist_id)??[];
   rows.push(item);map.set(item.checklist_id,rows);
  }
  return map;
 },[itemsQuery.data]);
 return <section className="glass space-y-3 rounded-2xl p-4">
  <div>
   <h2 className="font-semibold">Checklists</h2>
   <p className="mt-1 text-sm text-muted-foreground">Para tareas puntuales con varios pasos: por ejemplo, preparar un viaje, hacer mantenimiento o empacar. Crea una lista y agrega cada paso; marca cada uno al terminarlo.</p>
  </div>
  {(q.isError||itemsQuery.isError)&&<ErrorState message={q.error instanceof Error?q.error.message:itemsQuery.error instanceof Error?itemsQuery.error.message:"No se pudieron cargar las listas y sus pasos."}/>}
  <div className="space-y-2 rounded-xl border p-3">
   <Input placeholder="Nombre de la lista" value={title} onChange={e=>setTitle(e.target.value)}/>
   <RichTextEditor value={notes} onChange={setNotes} placeholder="Contexto o instrucciones (opcional)…"/>
   <div className="flex justify-end"><Button disabled={!title.trim()||m.create.isPending} onClick={()=>void m.create.mutateAsync({user_id:user?.id,title:title.trim(),notes:notes||null}).then(()=>{setTitle("");setNotes("")})}><Plus className="mr-1 h-4 w-4"/>Crear checklist</Button></div>
  </div>
  {(q.data??[]).map((list:any)=>{
   const items=itemsByChecklist.get(list.id)??[];
   const done=items.filter((item:any)=>item.completed).length;
   const draft=newItems[list.id]??"";
   return <article key={list.id} className="space-y-3 rounded-xl border p-3">
    <div className="flex items-start gap-2">
     <div className="min-w-0 flex-1"><h3 className="font-medium">{list.title}</h3>{list.notes&&<p className="text-xs text-muted-foreground">{list.notes}</p>}<p className="text-xs text-muted-foreground">{done}/{items.length} pasos completados</p></div>
     <Button size="icon" variant="ghost" aria-label="Eliminar checklist" onClick={()=>{if(window.confirm("¿Eliminar esta checklist y sus pasos?"))void m.remove.mutateAsync(list.id);}}><Trash2 className="h-4 w-4 text-destructive"/></Button>
    </div>
    {items.length>0&&<div className="space-y-1">{[...items].sort((a:any,b:any)=>a.position-b.position).map((item:any)=><label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-sm">
      <input type="checkbox" checked={Boolean(item.completed)} onChange={e=>void im.update.mutate({id:item.id,patch:{completed:e.target.checked}})}/>
      <span className={"min-w-0 flex-1 "+(item.completed?"text-muted-foreground line-through":"")}>{item.title}</span>
      <button type="button" className="rounded p-1 text-muted-foreground hover:text-destructive" aria-label={"Eliminar paso "+item.title} onClick={()=>void im.remove.mutate(item.id)}><Trash2 className="h-3.5 w-3.5"/></button>
     </label>)}</div>}
    <div className="flex gap-2">
     <Input aria-label={"Nuevo paso para "+list.title} placeholder="Añadir un paso…" value={draft} onChange={e=>setNewItems(current=>({...current,[list.id]:e.target.value}))} onKeyDown={e=>{if(e.key==="Enter"&&draft.trim()){e.preventDefault();void im.create.mutateAsync({user_id:user?.id,checklist_id:list.id,title:draft.trim(),position:items.length}).then(()=>setNewItems(current=>({...current,[list.id]:""})));}}}/>
     <Button size="sm" disabled={!draft.trim()||im.create.isPending} onClick={()=>void im.create.mutateAsync({user_id:user?.id,checklist_id:list.id,title:draft.trim(),position:items.length}).then(()=>setNewItems(current=>({...current,[list.id]:""})))}><Plus className="mr-1 h-4 w-4"/>Paso</Button>
    </div>
   </article>;
  })}
  {(q.data??[]).length===0&&!q.isError&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No tienes checklists todavía. Crea una para dividir una tarea grande en pasos pequeños.</p>}
 </section>;
}

function Bucket(){
 const q=useLGList("bucket_list");
 const m=useLGMutations("bucket_list");
 const {user}=useAuth();
 const {date}=useGlobalDate();
 const [title,setTitle]=useState("");
 const [targetDate,setTargetDate]=useState("");
 const [notes,setNotes]=useState("");
 const pending=(q.data??[]).filter((item:any)=>item.status!=="completed");
 const completed=(q.data??[]).filter((item:any)=>item.status==="completed");
 return <section className="glass space-y-3 rounded-2xl p-4">
  <div>
   <h2 className="font-semibold">Bucket List · Experiencias</h2>
   <p className="mt-1 text-sm text-muted-foreground">Aquí guardas experiencias que te gustaría vivir alguna vez: lugares por conocer, proyectos personales o cosas especiales por hacer. No es una rutina ni una lista de pasos. Puedes conservarlas pendientes y marcarlas cumplidas cuando sucedan.</p>
  </div>
  {q.isError&&<ErrorState message={q.error instanceof Error?q.error.message:"No se pudo cargar la lista de experiencias."}/>}
  <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto]">
   <Input placeholder="Quiero hacer / vivir…" value={title} onChange={e=>setTitle(e.target.value)}/>
   <Input aria-label="Fecha objetivo (opcional)" type="date" value={targetDate} onChange={e=>setTargetDate(e.target.value)}/>
   <Button disabled={!title.trim()||m.create.isPending} onClick={()=>void m.create.mutateAsync({user_id:user?.id,title:title.trim(),target_date:targetDate||null,notes:notes||null}).then(()=>{setTitle("");setTargetDate("");setNotes("");})}><Plus className="mr-1 h-4 w-4"/>Añadir experiencia</Button>
  </div>
  <RichTextEditor value={notes} onChange={setNotes} placeholder="Por qué te importa o cómo te gustaría vivirla…"/>
  <div className="space-y-2">
   <h3 className="text-sm font-medium">Pendientes y en deuda ({pending.length})</h3>
   {pending.map((item:any)=>{
    const overdue=Boolean(item.target_date&&item.target_date<date);
    return <article key={item.id} className="flex items-start gap-3 rounded-xl border p-3">
     <div className="min-w-0 flex-1"><p className="font-medium">{item.title}</p><p className="text-xs text-muted-foreground">{item.target_date?("Fecha objetivo: "+item.target_date):"Sin fecha límite"} · {overdue?"En deuda":"Pendiente"}</p>{item.notes&&<p className="mt-1 text-xs text-muted-foreground">{item.notes}</p>}</div>
     <Button size="sm" variant="outline" onClick={()=>void m.update.mutateAsync({id:item.id,patch:{status:"completed"}})}><CheckCircle2 className="mr-1 h-4 w-4"/>Cumplida</Button>
    </article>;
   })}
   {pending.length===0&&<p className="text-sm text-muted-foreground">No tienes experiencias pendientes.</p>}
  </div>
  {completed.length>0&&<details className="rounded-xl border p-3">
   <summary className="cursor-pointer text-sm font-medium">Experiencias cumplidas ({completed.length})</summary>
   <div className="mt-2 space-y-2">{completed.map((item:any)=><div key={item.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 p-2"><span className="text-sm line-through text-muted-foreground">{item.title}</span><Button size="sm" variant="ghost" onClick={()=>void m.update.mutateAsync({id:item.id,patch:{status:"open"}})}>Reabrir</Button></div>)}</div>
  </details>}
 </section>;
}
