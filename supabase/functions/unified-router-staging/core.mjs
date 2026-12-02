/* G4/LHS — isolated, fail-closed battle staging contract.
   Pure functions shared by both independently deployed staging adapters.
   No credentials, project writes or imported production libraries here. */
export const SOURCES = Object.freeze({
  LHS_BATTLE: { spreadsheet_id:'1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw',feed_gid:'310799165',targets:['G4_HUB','LHS_CRM'] },
  JT_BATTLE: { spreadsheet_id:'1Oq3Vk0LiBgyPzZ7HItnnB0AYm1t6MaED5d3x82Rtgs4',feed_gid:'1274788510',targets:['G4_HUB'] }
});
export const PROD_REFS = Object.freeze(['emotjrrpoktufxnenmjy','uapqewolovgbbhemmphb','btmccipybfkpzzajndhp','kppljoxmxicvwxjbqfbz']);
const DATA_FIELDS = Object.freeze(['battle_date','time_et','time_zone','creator_handle','opponent_handle','opponent_network','diamond_average','power_up','confirmation_raw','confirmation_state']);
const RESERVED = ['league','lhs_manager','notes','payroll','credential','secret','service_role_key'];
const clean = x => String(x??'').trim();
export const routeKey = r => `${r.target_system}|${r.source_domain}|${r.record_key}`;
export function canonicalize(v) {
  if(Array.isArray(v))return v.map(canonicalize);
  if(v !== null && typeof v === 'object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonicalize(v[k])]));
  return v;
}
export async function sha256(v) {
  const raw = new TextEncoder().encode(JSON.stringify(canonicalize(v)));
  const digest = await crypto.subtle.digest('SHA-256',raw);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
function calendarDate(s) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s;
}
export function checkTarget(target, environmentRef) {
  if(!['G4_HUB','LHS_CRM'].includes(target))throw Error('BAD_TARGET');
  if(!/^[a-z]{20}$/.test(environmentRef)||PROD_REFS.includes(environmentRef))throw Error('NOT_ISOLATED_STAGING');
  return true;
}
export function checkIdentity(row,target,{isUpsert=false}={}) {
  if(!row||typeof row!=='object'||Array.isArray(row))throw Error('INVALID_ROW');
  if(row.target_system && row.target_system!==target)throw Error('CROSS_TARGET');
  const f=SOURCES[row.source_domain];if(!f||!f.targets.includes(target))throw Error('SOURCE_NOT_ALLOWED');
  const prefix=`${f.spreadsheet_id}:${f.feed_gid}:`;
  if(typeof row.record_key!=='string'||!row.record_key.startsWith(prefix))throw Error('UNAPPROVED_SOURCE_GID');
  const id=row.record_key.slice(prefix.length);
  if(!/^[A-Za-z0-9_.:-]{1,160}$/.test(id))throw Error('BAD_BATTLE_ID');
  if(!isUpsert)return true;
  const allowed=['record_key','target_system','source_domain','source_ref','source_updated_at','data','row_hash'];
  if(Object.keys(row).some(k=>!allowed.includes(k)))throw Error('UNEXPECTED_PAYLOAD_FIELD');
  if(row.target_system!==target||typeof row.data!=='object'||row.data===null||Array.isArray(row.data))throw Error('BAD_UPSERT');
  if(typeof row.source_ref!=='string'||!row.source_ref.startsWith(prefix)||!new RegExp('^'+prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[1-9][0-9]*$').test(row.source_ref))throw Error('BAD_SOURCE_ROW');
  if(!/^[0-9a-f]{64}$/.test(row.row_hash||''))throw Error('BAD_HASH');
  if(Object.keys(row.data).some(k=>!DATA_FIELDS.includes(k)||RESERVED.includes(k)))throw Error('PRIVATE_OR_UNKNOWN_FIELD');
  if(Object.keys(row.data).length!==DATA_FIELDS.length||DATA_FIELDS.some(k=>!Object.hasOwn(row.data,k)))throw Error('MISSING_PUBLIC_FIELD');
  const d=row.data;
  if(!calendarDate(d.battle_date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time_et)||d.time_zone!=='America/New_York')throw Error('BAD_DATE_TIME');
  if(!/^[a-z0-9_.]{1,64}$/.test(d.creator_handle)||!/^[a-z0-9_.]{1,64}$/.test(d.opponent_handle))throw Error('BAD_CREATOR_OPPONENT');
  if(!['pending','confirmed'].includes(d.confirmation_state)|| !['string','number'].includes(typeof d.confirmation_raw))throw Error('BAD_CONFIRMATION');
  if(row.source_domain==='LHS_BATTLE' && clean(d.opponent_network)!=='')throw Error('UNVERIFIED_LHS_OPPONENT_NETWORK');
  if(row.source_domain==='JT_BATTLE' && (d.confirmation_state!=='pending' || clean(d.confirmation_raw)!==''))throw Error('UNVERIFIED_JT_CONFIRMATION');
  if(d.confirmation_state==='confirmed'&&!/^(YES|CONFIRMED)$/i.test(clean(d.confirmation_raw)))throw Error('UNVERIFIED_CONFIRMATION');
  if(typeof d.diamond_average!=='string'||typeof d.power_up!=='string'||typeof d.opponent_network!=='string')throw Error('INVALID_PUBLIC_FIELDS');
  if(d.battle_date<'2026-12-01')throw Error('HISTORICAL_REPLAY_BLOCKED');
  return true;
}
export async function validateEnvelope(body,target,ref) {
  checkTarget(target,ref);
  if(!body||body.environment!=='STAGING'||body.target_system!==target||!['lookup_hashes','upsert_by_key'].includes(body.action)||!Array.isArray(body.rows)||body.rows.length>100)throw Error('BAD_ENVELOPE');
  const seen=new Set();
  for(const row of body.rows){checkIdentity(row,target,{isUpsert:body.action==='upsert_by_key'});const k=routeKey({...row,target_system:target});if(seen.has(k))throw Error('DUPLICATE_BATCH_KEY');seen.add(k);
    if(body.action==='upsert_by_key'){
      const computed=await sha256({record_key:row.record_key,target_system:row.target_system,source_domain:row.source_domain,data:row.data});
      if(row.row_hash!==computed)throw Error('ROW_HASH_MISMATCH');
    }
  }
  return true;
}
/* Atomicity is delegated to one SQL upsert statement with a composite primary key.
   Validation runs on the entire request before storage is invoked. */
export async function execute(body,target,ref,storage) {
  await validateEnvelope(body,target,ref);
  if(body.action==='lookup_hashes'){
    const hashes=await storage.lookup(target,body.rows);
    return {environment:'STAGING',target_system:target,project_ref:ref,hashes};
  }
  const committed=await storage.upsert(target,body.rows);
  if(!Array.isArray(committed)||committed.length!==body.rows.length)throw Error('UNVERIFIED_STORAGE_ACK');
  const byKey=new Map(committed.map(x=>[x.key,x.row_hash]));
  for(const row of body.rows)if(byKey.get(routeKey(row))!==row.row_hash)throw Error('PARTIAL_STORAGE_ACK');
  return {environment:'STAGING',target_system:target,project_ref:ref,committed};
}