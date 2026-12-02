/* LHS league-free cutover candidate — DO NOT DEPLOY OR ENABLE until separate owner
   production cutover approval. Legacy A/B battles and pg_cron remain untouched. */
import {createClient} from 'npm:@supabase/supabase-js@2';
import {checkIdentity, sha256, routeKey} from '../unified-router-staging/core.mjs';
const env=(key:string)=>Deno.env.get(key)||'';
const projectUrl=env('SUPABASE_URL');
const ref=new URL(projectUrl).hostname.split('.')[0];
const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
const allowedRef='uapqewolovgbbhemmphb';
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function authorized(req:Request){
 const expected=env('UNIFIED_LHS_IMPORT_TOKEN'),token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'')||'';
 if(!token||!expected||token.length!==expected.length)return false;
 const e=new TextEncoder();const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',e.encode(token)),crypto.subtle.digest('SHA-256',e.encode(expected))]);
 let n=0;const x=new Uint8Array(a),y=new Uint8Array(b);for(let i=0;i<x.length;i++)n|=x[i]^y[i];return n===0;
}
Deno.serve(async req=>{
 if(req.method!=='POST')return reply(405,{error:'METHOD_NOT_ALLOWED'});
 try{
  if(ref!==allowedRef||env('UNIFIED_LHS_CUTOVER_ENABLED')!=='true'||env('UNIFIED_LHS_CUTOVER_APPROVED')!=='true')return reply(423,{error:'CUTOVER_NOT_ENABLED'});
  if(!await authorized(req)||!serviceKey)return reply(401,{error:'UNAUTHORIZED'});
  const body=await req.json();
  if(body?.environment!=='PRODUCTION'||body?.target_system!=='LHS_CRM'||!['lookup_hashes','upsert_by_key'].includes(body?.action)||!Array.isArray(body.rows)||body.rows.length>100)return reply(422,{error:'BAD_ENVELOPE'});
  const rows=body.rows,keys=new Set<string>();
  for(const row of rows){checkIdentity(row,'LHS_CRM',{isUpsert:body.action==='upsert_by_key'});const k=routeKey({...row,target_system:'LHS_CRM'});if(keys.has(k))return reply(422,{error:'DUPLICATE_BATCH_KEY'});keys.add(k);
   if(body.action==='upsert_by_key'&&row.row_hash!==await sha256({record_key:row.record_key,target_system:row.target_system,source_domain:row.source_domain,data:row.data}))return reply(422,{error:'ROW_HASH_MISMATCH'});
  }
  const db=createClient(projectUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  if(body.action==='lookup_hashes'){
   if(!rows.length)return reply(200,{environment:'PRODUCTION',target_system:'LHS_CRM',hashes:{}});
   const {data,error}=await db.from('unified_battles').select('record_key,row_hash').in('record_key',rows.map(r=>r.record_key));
   if(error)throw Error('LOOKUP_FAILED');
   return reply(200,{environment:'PRODUCTION',target_system:'LHS_CRM',hashes:Object.fromEntries((data||[]).map(r=>['LHS_CRM|LHS_BATTLE|'+r.record_key,r.row_hash]))});
  }
  if(!rows.length)return reply(200,{environment:'PRODUCTION',target_system:'LHS_CRM',committed:[]});
  const payload=rows.map(r=>({record_key:r.record_key,source_spreadsheet_id:'1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw',source_feed_gid:310799165,source_ref:r.source_ref,battle_date:r.data.battle_date,time_et:r.data.time_et,time_zone:r.data.time_zone,creator_handle:r.data.creator_handle,opponent_handle:r.data.opponent_handle,opponent_network:r.data.opponent_network,diamond_average:r.data.diamond_average,power_up:r.data.power_up,confirmation_raw:r.data.confirmation_raw,confirmation_state:r.data.confirmation_state,row_hash:r.row_hash}));
  const {data,error}=await db.from('unified_battles').upsert(payload,{onConflict:'record_key'}).select('record_key,row_hash');
  if(error)throw Error('UPSERT_FAILED');
  const found=new Map((data||[]).map(r=>[r.record_key,r.row_hash]));if(found.size!==rows.length||rows.some(r=>found.get(r.record_key)!==r.row_hash))throw Error('UNVERIFIED_COMMIT');
  return reply(200,{environment:'PRODUCTION',target_system:'LHS_CRM',committed:rows.map(r=>({key:routeKey(r),row_hash:r.row_hash}))});
 }catch(e){return reply(503,{error:e instanceof Error?e.message:'CUTOVER_FAILED'});}
});