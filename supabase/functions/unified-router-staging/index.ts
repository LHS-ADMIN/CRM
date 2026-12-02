/* Deploy ONLY to a separately verified FREE isolated Supabase staging project,
   never to G4, LHS, or J One production. No pg_cron or Vercel cron entries. */
import { createClient } from 'npm:@supabase/supabase-js@2';
import { execute, checkTarget } from './core.mjs';
const env = (k:string) => Deno.env.get(k) || '';
const target = env('UNIFIED_STAGING_TARGET');
const projectUrl = env('SUPABASE_URL');
const ref = new URL(projectUrl).hostname.split('.')[0];
const secret = env('UNIFIED_STAGING_TOKEN');
const adminKey = env('SUPABASE_SERVICE_ROLE_KEY');
const reply = (status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
const service = adminKey ? createClient(projectUrl,adminKey,{auth:{persistSession:false,autoRefreshToken:false}}) : null;
async function authorized(req:Request){
 const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i,'') || '';
 if(!token||!secret||token.length!==secret.length) return false;
 const encoder=new TextEncoder();
 const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(token)),crypto.subtle.digest('SHA-256',encoder.encode(secret))]);
 const x=new Uint8Array(a),y=new Uint8Array(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;
}
Deno.serve(async req=>{
 if(req.method!=='POST')return reply(405,{error:'METHOD_NOT_ALLOWED'});
 try{
  checkTarget(target,ref);
  if(!service||!await authorized(req))return reply(401,{error:'UNAUTHORIZED'});
  const body=await req.json();
  const storage={
   async lookup(t:string,rows:any[]){
    if(!rows.length)return {};
    const keys=rows.map(r=>r.record_key);
    const {data,error}=await service!.from('unified_router_staging_rows').select('source_domain,record_key,row_hash').eq('target_system',t).in('record_key',keys);
    if(error)throw Error('STAGING_DB_LOOKUP_FAILED');
    const valid=new Set(rows.map(r=>r.source_domain+'|'+r.record_key));
    return Object.fromEntries((data||[]).filter(r=>valid.has(r.source_domain+'|'+r.record_key)).map(r=>[t+'|'+r.source_domain+'|'+r.record_key,r.row_hash]));
   },
   async upsert(t:string,rows:any[]){
    if(!rows.length)return [];
    const prepared=rows.map(r=>({target_system:t,source_domain:r.source_domain,record_key:r.record_key,source_ref:r.source_ref,row_hash:r.row_hash,payload:r.data}));
    const {data,error}=await service!.from('unified_router_staging_rows').upsert(prepared,{onConflict:'target_system,source_domain,record_key'}).select('target_system,source_domain,record_key,row_hash');
    if(error)throw Error('STAGING_DB_WRITE_FAILED');
    return (data||[]).map(r=>({key:r.target_system+'|'+r.source_domain+'|'+r.record_key,row_hash:r.row_hash}));
   }
  };
  const out=await execute(body,target,ref,storage);return reply(200,out);
 }catch(e){
   const msg=e instanceof Error?e.message:'STAGING_FAILURE';
   const code=/^(NOT_ISOLATED_STAGING|BAD_|UNAPPROVED_|SOURCE_NOT_ALLOWED|CROSS_TARGET|PRIVATE_|MISSING_|HISTORICAL_|DUPLICATE_|ROW_HASH_|UNEXPECTED_|UNVERIFIED_CONFIRMATION)/.test(msg)?422:503;
   return reply(code,{error:msg});
 }
});