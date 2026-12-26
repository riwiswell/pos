import { supabase } from "@/integrations/supabase/client";
import { addDaysISO, todayISO } from "@/lib/date";
const db=supabase as any;
export type LGTable =
 "life_goals"|"routines"|"routine_logs"|"checklists"|"checklist_items"|"bucket_list"|
 "menstrual_profiles"|"menstrual_records"|"menstrual_daily_logs"|"medical_appointments"|"nutrition_logs"|
 "learning_items"|"learning_notes"|"learning_sessions"|"language_profiles"|
 "relationships"|"relationship_interactions"|"life_goal_private_history_days"|"life_links"|"work_items"|"work_sessions"|"journal_entries"|
 "spiritual_entries"|"spiritual_goals"|"finance_settings"|"finance_budgets"|"finance_debts"|"finance_savings_goals"|"finance_investments"|
 "finance_external_sources"|"finance_external_snapshots"|"life_events"|"notification_jobs"|
 "ai_runs"|"gamification_profiles"|"gamification_xp_events"|"gamification_achievements"|"gamification_challenges";
async function uid(){const{data,error}=await supabase.auth.getUser();if(error||!data.user)throw error??new Error("No hay sesión activa");return data.user.id}
export const lifeGraphService={
 async recentEvents(limit=8):Promise<any[]>{
  const safeLimit=Math.min(20,Math.max(1,Math.floor(limit)));
  const{data,error}=await db.from("life_events")
   .select("id,event_type,entity_type,entity_id,event_at,payload")
   .order("event_at",{ascending:false})
   .limit(safeLimit);
  if(error)throw error;
  return (data??[]) as any[];
 },
 async eventsForDate(date:string,limit?:number):Promise<any[]>{
  const startAt=new Date(`${date}T00:00:00-05:00`);
  const endAt=new Date(`${addDaysISO(date,1)}T00:00:00-05:00`);
  if(Number.isNaN(startAt.getTime())||Number.isNaN(endAt.getTime()))throw new Error("La fecha de actividad no es válida.");
  let query=db.from("life_events")
   .select("id,event_type,entity_type,entity_id,event_at,payload")
   .gte("event_at",startAt.toISOString())
   .lt("event_at",endAt.toISOString())
   .order("event_at",{ascending:false});
  if(limit!==undefined){
   const safeLimit=Math.max(1,Math.min(100,Math.floor(limit)||1));
   const{data,error}=await query.limit(safeLimit);
   if(error)throw error;
   return (data??[]) as any[];
  }
  const rows:any[]=[];
  const pageSize=500;
  for(let from=0;;from+=pageSize){
   const{data,error}=await query.range(from,from+pageSize-1);
   if(error)throw error;
   const page=(data??[]) as any[];
   rows.push(...page);
   if(page.length<pageSize)break;
  }
  return rows;
 },
 async list(table:LGTable,order="created_at",ascending=false):Promise<any[]>{
  // PostgREST caps response size; paginate so searches, histories and backups don't silently omit rows.
  // These per-user singleton tables deliberately have user_id as their primary key, not id.
  const singleton=table==="gamification_profiles"||table==="finance_settings";
  const orderColumn=singleton&&order==="created_at"?"updated_at":order;
  const pageSize=1000;
  const rows:any[]=[];
  for(let from=0;;from+=pageSize){
   let query=db.from(table).select("*").order(orderColumn,{ascending});
   if(!singleton)query=query.order("id",{ascending:true});
   const{data,error}=await query.range(from,from+pageSize-1);
   if(error)throw error;
   const page=(data??[]) as any[];
   rows.push(...page);
   if(page.length<pageSize)break;
  }
  return rows
 },
 async createMany(table:LGTable,inputs:Record<string,unknown>[]){
  if(inputs.length===0)return [];
  const user_id=await uid();
  const rows=inputs.map(input=>({...input,user_id}));
  const{data,error}=await db.from(table).insert(rows).select("*");
  if(error)throw error;
  return (data??[]) as any[];
 },
 async create(table:LGTable,input:Record<string,unknown>){
  const user_id=await uid();
  const{data,error}=await db.from(table).insert({...input,user_id}).select("*").single();
  if(error)throw error;
  const id=String(data.id);
  const links:Array<{user_id:string;from_type:string;from_id:string;to_type:string;to_id:string;relation:string}>=[];
  const add=(from_type:string,from_id:string,to_type:string,to_id:unknown,relation:string)=>{
   if(typeof to_id==="string"&&to_id.length>0&&to_id!==from_id)links.push({user_id,from_type,from_id,to_type,to_id,relation});
  };
  if(table==="routine_logs")add("routine_log",id,"routine",input.routine_id,"logs_routine");
  if(table==="work_sessions")add("work_session",id,"work_item",input.work_item_id,"worked_on");
  if(table==="learning_sessions")add("learning_session",id,"learning_item",input.learning_item_id,"studied_item");
  if(table==="learning_notes")add("learning_note",id,"learning_item",input.learning_item_id,"belongs_to");
  if(table==="relationship_interactions")add("relationship_interaction",id,"relationship",input.relationship_id,"interaction_with");
  if(table==="checklist_items")add("checklist_item",id,"checklist",input.checklist_id,"belongs_to");
  if(table==="menstrual_records")add("menstrual_record",id,"menstrual_profile",input.profile_id,"belongs_to");
  if(table==="work_items"){
   add("work_item",id,"work_item",input.parent_work_item_id,"subtask_of");
   add("journal_entry",String(input.source_journal_entry_id??""),"work_item",id,"became_project");
  }
  if(table==="life_goals")add("life_goal",id,"life_goal",input.parent_goal_id,"subgoal_of");
  if(links.length){
   const{error:linkError}=await db.from("life_links").upsert(links,{onConflict:"user_id,from_type,from_id,to_type,to_id,relation",ignoreDuplicates:true});
   if(linkError)console.warn("[life-graph] Record saved but an automatic connection could not be written:",linkError.message);
  }
  return data
 },
 async update(table:LGTable,id:string,input:Record<string,unknown>){const{data,error}=await db.from(table).update(input).eq("id",id).select("*").single();if(error)throw error;return data},
 async remove(table:LGTable,id:string){const{error}=await db.from(table).delete().eq("id",id);if(error)throw error},
 async cancelPendingNotifications(sourceType:string,sourceId:string){const user_id=await uid();const{error}=await db.from("notification_jobs").update({status:"cancelled"}).eq("user_id",user_id).eq("source_type",sourceType).eq("source_id",sourceId).eq("status","pending");if(error)throw error},
 async link(fromType:string,fromId:string,toType:string,toId:string,relation:string,metadata:Record<string,unknown>={}){return this.create("life_links",{from_type:fromType,from_id:fromId,to_type:toType,to_id:toId,relation,metadata})},
 async promoteJournalIdeaToProject(entryId:string){
  const user_id=await uid();
  const {data:entry,error:readError}=await db.from("journal_entries").select("id,title,content,type,entry_date,linked_work_item_id").eq("id",entryId).eq("user_id",user_id).single();
  if(readError)throw readError;
  if(entry.type!=="idea")throw new Error("Solo las ideas pueden convertirse en proyectos.");

  // Idempotency: if a previous attempt created the project but failed to link
  // the journal entry, attach that project instead of creating a duplicate.
  let project:any=null;
  if(entry.linked_work_item_id){
    const linked=await db.from("work_items").select("*").eq("id",entry.linked_work_item_id).eq("user_id",user_id).maybeSingle();
    if(linked.error)throw linked.error;
    project=linked.data;
  }
  if(!project){
    const existing=await db.from("work_items").select("*").eq("user_id",user_id).eq("source_journal_entry_id",entry.id).limit(1).maybeSingle();
    if(existing.error)throw existing.error;
    project=existing.data;
  }
  if(!project){
    const title=(entry.title||"Idea sin título").trim();
    const created=await db.from("work_items").insert({user_id,title,kind:"project",status:"open",source_journal_entry_id:entry.id,notes:entry.content,target_date:null}).select("*").single();
    if(created.error)throw created.error;
    project=created.data;
  }

  if(entry.linked_work_item_id!==project.id){
    const {error:updateError}=await db.from("journal_entries").update({linked_work_item_id:project.id,capture_stage:"promoted"}).eq("id",entry.id).eq("user_id",user_id);
    if(updateError)throw updateError;
  }

  const existingLink=await db.from("life_links").select("id").eq("user_id",user_id).eq("from_type","journal_entry").eq("from_id",entry.id).eq("to_type","work_item").eq("to_id",project.id).eq("relation","became_project").limit(1).maybeSingle();
  if(existingLink.error)throw existingLink.error;
  if(!existingLink.data)await this.link("journal_entry",entry.id,"work_item",project.id,"became_project",{entry_date:entry.entry_date});
  return project;
 },
 async personalSnapshot(){
  const uidValue=await uid();
  // Read only fields needed for the local analysis. Do not pull journal-like notes,
  // relationship names, provider/location details, transaction amounts or notification bodies.
  // Each source below is a bounded sample; the UI must not present it as a complete total.
  const sources:Record<string,{columns:string;limit:number;order?:string}>={
   life_goals:{columns:"id,status,progress,target_date",limit:50},
   health_metrics:{columns:"metric_date,weight_kg,sleep_hours,exercise_minutes,water_liters",limit:30,order:"metric_date"},
   learning_items:{columns:"id,kind,status,total_pages,current_page,progress",limit:50},
   language_profiles:{columns:"id,active,level",limit:50},
   relationships:{columns:"id,next_contact_on",limit:50},
   work_items:{columns:"id,status,target_date",limit:50},
   work_sessions:{columns:"id,status,started_at,minutes,session_date,target_minutes",limit:50},
   finance_transactions:{columns:"id,occurred_on,type",limit:50},
   finance_debts:{columns:"id,balance,status",limit:50},
   medical_appointments:{columns:"id,status,appointment_at",limit:50},
   notification_jobs:{columns:"id,status,fire_at,source_type",limit:50}
  };
  const entries=await Promise.all(Object.entries(sources).map(async([table,spec])=>{
   let query=db.from(table).select(spec.columns);
   if(spec.order)query=query.order(spec.order,{ascending:false});
   const{data,error}=await query.limit(spec.limit);
   return {table,data:data??[],error};
  }));
  const failed=entries.filter(entry=>entry.error);
  if(failed.length){const details=failed.map(entry=>entry.table).join(", ");throw new Error("No se pudo preparar la lectura completa para IA. Fallaron estas fuentes: "+details+". Revisa permisos y migraciones antes de interpretar los datos.");}
  return {user_id:uidValue,date:todayISO(),data:Object.fromEntries(entries.map(entry=>[entry.table,entry.data]))}
 },
 async advancedInsights(){
  const s=await this.personalSnapshot();const d=s.data as Record<string,any[]>,out:string[]=[];
  const weights=d.health_metrics?.filter(x=>x.weight_kg!=null).slice(0,2)??[];
  if(weights.length===2){const delta=Number(weights[0].weight_kg)-Number(weights[1].weight_kg);out.push(`Peso: ${delta===0?"sin cambio reciente":delta<0?`bajó ${Math.abs(delta).toFixed(1)} kg`:`subió ${delta.toFixed(1)} kg`} entre los dos últimos registros.`)}
  const low=d.life_goals?.filter(x=>x.status==="active"&&Number(x.progress)<50)??[]; if(low.length)out.push(`${low.length} objetivo(s) activo(s) están por debajo del 50% de progreso.`);
  const overdue=d.work_items?.filter(x=>x.status!=="done"&&x.target_date&&x.target_date<s.date)??[]; if(overdue.length)out.push(`${overdue.length} elemento(s) de trabajo están vencidos.`);
  const books=d.learning_items?.filter(x=>x.kind==="book")??[]; const booksSlow=books.filter(x=>x.total_pages&&Number(x.current_page)<Number(x.total_pages)*.5); if(booksSlow.length)out.push(`${booksSlow.length} libro(s) están por debajo del 50%; puedes programar una sesión de lectura.`);
  const langs=d.language_profiles?.filter(x=>x.active)??[]; if(langs.length>1)out.push(`Tienes ${langs.length} idiomas activos; conviene repartir las sesiones por habilidad y objetivo.`);
  const rel=d.relationships?.filter(x=>x.next_contact_on&&x.next_contact_on<=s.date)??[]; if(rel.length)out.push(`${rel.length} relación(es) tienen una interacción pendiente de seguimiento.`);
  const debt=d.finance_debts?.filter(x=>Number(x.balance)>0)??[]; if(debt.length)out.push(`Hay ${debt.length} deuda(s) con saldo pendiente; revisa pagos mínimos y fechas.`);
  const med=d.medical_appointments?.filter(x=>x.status==="scheduled"&&x.appointment_at>=new Date().toISOString()).length??0; if(med)out.push(`${med} cita(s) médica(s) próximas están conectadas al sistema de recordatorios.`);
  const activeWork=d.work_sessions?.find(x=>x.status==="active"&&x.started_at); if(activeWork){const mins=Math.max(0,Math.floor((Date.now()-new Date(activeWork.started_at).getTime())/60000));if(mins>=Number(activeWork.target_minutes||50))out.push(`Llevas ${mins} minutos en una sesión de trabajo activa. Tómate un descanso antes de continuar.`);else if(mins>=45)out.push(`Llevas ${mins} minutos trabajando en una sesión activa. Se aproxima una pausa.`);}
  const recentWork=d.work_sessions?.filter(x=>x.session_date===s.date&&x.status!=="active")??[];const totalMinutes=recentWork.reduce((a,x)=>a+Number(x.minutes||0),0);if(totalMinutes>=180)out.push(`Hoy acumulas ${totalMinutes} minutos de trabajo registrado. Revisa si el resto del día necesita recuperación o cambio de actividad.`);
  if(!out.length)out.push("Todavía no hay suficiente información cruzada para una señal prioritaria."); return {insights:out,snapshot:s};
 },
 async saveAiRun(kind:string,prompt:string,response:string,snapshot:unknown){return this.create("ai_runs",{kind,prompt,response,snapshot})},
 async importBackup(data:Record<string,unknown>,tables:string[]):Promise<{restoredRows:number;rebuiltTables:string[]}>{
  const own=await uid();
  // Derived event ledgers and pending jobs are intentionally regenerated by
  // database triggers; direct client writes to those tables are not permitted.
  const rebuilt=new Set(["life_events","gamification_profiles","gamification_xp_events","gamification_achievements","notification_jobs","ai_runs"]);
  const rebuiltTables=tables.filter(table=>rebuilt.has(table)&&Array.isArray(data[table])&&(data[table] as unknown[]).length>0);
  const rowsToRestore=tables.filter(table=>!rebuilt.has(table));
  // Journal/work references and self-parenting goals/tasks are nullable cycles.
  const cyclicLinks:Array<{table:"journal_entries"|"work_items"|"life_goals";id:string;column:"linked_work_item_id"|"source_journal_entry_id"|"parent_work_item_id"|"parent_goal_id";value:string}>=[];
  let restoredRows=0;
  for(const table of rowsToRestore){
   if(!Array.isArray(data[table])||!(data[table] as unknown[]).length)continue;
   const rows=(data[table] as Record<string,unknown>[]).map(source=>{
    const row:Record<string,unknown>=table==="profiles"?{...source}:{...source,user_id:own};
    if(table==="journal_entries"&&typeof row.linked_work_item_id==="string"){
     cyclicLinks.push({table:"journal_entries",id:String(row.id),column:"linked_work_item_id",value:row.linked_work_item_id});
     row.linked_work_item_id=null;
    }
    if(table==="work_items"&&typeof row.source_journal_entry_id==="string"){
     cyclicLinks.push({table:"work_items",id:String(row.id),column:"source_journal_entry_id",value:row.source_journal_entry_id});
     row.source_journal_entry_id=null;
    }
    if(table==="work_items"&&typeof row.parent_work_item_id==="string"){
     cyclicLinks.push({table:"work_items",id:String(row.id),column:"parent_work_item_id",value:row.parent_work_item_id});
     row.parent_work_item_id=null;
    }
    if(table==="life_goals"&&typeof row.parent_goal_id==="string"){
     cyclicLinks.push({table:"life_goals",id:String(row.id),column:"parent_goal_id",value:row.parent_goal_id});
     row.parent_goal_id=null;
    }
    return row;
   });
   const conflictColumn=table==="finance_settings"?"user_id":"id";
   for(let offset=0;offset<rows.length;offset+=500){
    const batch=rows.slice(offset,offset+500);
    const{error}=await db.from(table).upsert(batch,{onConflict:conflictColumn});
    if(error)throw new Error("Importación falló en "+table+": "+error.message);
    restoredRows+=batch.length;
   }
  }
  for(const link of cyclicLinks){
   const{data:existing,error:readError}=await db.from(link.table).select("id").eq("id",link.id).eq("user_id",own).maybeSingle();
   if(readError)throw new Error("No se pudo validar el enlace de respaldo "+link.table+": "+readError.message);
   if(!existing)continue;
   const{error}=await db.from(link.table).update({[link.column]:link.value}).eq("id",link.id).eq("user_id",own);
   if(error)throw new Error("Importación: no se pudo restaurar "+link.column+": "+error.message);
  }
  return {restoredRows,rebuiltTables};
 },
 async calculateNextPeriod(profileId:string,startDate:string,cycleDays:number){return {profile_id:profileId,start_date:startDate,cycle_length_days:cycleDays,next_period_on:addCalendarDays(startDate,cycleDays)}}
};
function addCalendarDays(iso:string,days:number){const d=new Date(iso+"T00:00:00");d.setDate(d.getDate()+days);return d.toISOString().slice(0,10)}
