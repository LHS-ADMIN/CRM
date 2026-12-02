import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SOURCES,PROD_REFS,sha256,validateEnvelope,checkTarget,routeKey,execute} from './core.mjs';
const ref='aaaaaaaaaaaaaaaaaaaa';
const lhsId='1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw';
const data={battle_date:'2026-12-03',time_et:'19:30',time_zone:'America/New_York',creator_handle:'creator',opponent_handle:'opponent',opponent_network:'',diamond_average:'',power_up:'',confirmation_raw:'NO',confirmation_state:'pending'};
async function row(target='G4_HUB'){
 const r={record_key:lhsId+':310799165:LHS-20261203-S01',source_ref:lhsId+':310799165:25',target_system:target,source_domain:'LHS_BATTLE',source_updated_at:null,data:{...data}};
 r.row_hash=await sha256({record_key:r.record_key,target_system:r.target_system,source_domain:r.source_domain,data:r.data});return r;
}
const req=(target,action,rows)=>({environment:'STAGING',target_system:target,action,rows});
test('both approved public sources, feed GIDs, strict destinations',()=>{assert.equal(SOURCES.LHS_BATTLE.feed_gid,'310799165');assert.deepEqual(SOURCES.JT_BATTLE.targets,['G4_HUB']);});
test('known production project references are rejected',()=>{for(const p of PROD_REFS)assert.throws(()=>checkTarget('LHS_CRM',p),/NOT_ISOLATED_STAGING/);});
test('valid row hash matches the router contract',async()=>{const r=await row();assert.equal(r.row_hash,await sha256({record_key:r.record_key,target_system:r.target_system,source_domain:r.source_domain,data:r.data}));await validateEnvelope(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref);});
test('private manager/note and league fields are prohibited',async()=>{for(const k of ['lhs_manager','notes','league']){const r=await row();r.data[k]='secret';await assert.rejects(()=>validateEnvelope(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref));}});
test('unconfirmed source can never be promoted to confirmed',async()=>{const r=await row();r.data.confirmation_state='confirmed';r.row_hash=await sha256({record_key:r.record_key,target_system:r.target_system,source_domain:r.source_domain,data:r.data});await assert.rejects(()=>validateEnvelope(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref),/UNVERIFIED_CONFIRMATION/);});
test('cross-target batch and wrong source GID rejected atomically',async()=>{const g=await row(),l=await row('LHS_CRM');let called=false;const s={upsert:()=>{called=true;return[];}};await assert.rejects(()=>execute(req('G4_HUB','upsert_by_key',[g,l]),'G4_HUB',ref,s),/CROSS_TARGET/);assert.equal(called,false);g.record_key=lhsId+':690203859:INVALID';await assert.rejects(()=>validateEnvelope(req('G4_HUB','upsert_by_key',[g]),'G4_HUB',ref),/UNAPPROVED_SOURCE_GID/);});
test('no delete/replaceSource actions',async()=>{const r=await row();await assert.rejects(()=>validateEnvelope(req('G4_HUB','replaceSource',[r]),'G4_HUB',ref),/BAD_ENVELOPE/);});
test('lookup/upsert idempotent storage contract',async()=>{const r=await row(),m=new Map();const s={lookup:async(t,rows)=>Object.fromEntries(rows.map(q=>[t+'|'+q.source_domain+'|'+q.record_key,m.get(t+'|'+q.source_domain+'|'+q.record_key)]).filter(([,v])=>v)),upsert:async(t,rows)=>rows.map(q=>{m.set(routeKey(q),q.row_hash);return{key:routeKey(q),row_hash:q.row_hash};})};const a=await execute(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref,s);assert.equal(a.committed.length,1);const b=await execute(req('G4_HUB','lookup_hashes',[{record_key:r.record_key,source_domain:r.source_domain}]),'G4_HUB',ref,s);assert.equal(b.hashes[routeKey(r)],r.row_hash);});
test('JT Connected_Status never authorizes confirmed battle status',async()=>{
 const jt='1Oq3Vk0LiBgyPzZ7HItnnB0AYm1t6MaED5d3x82Rtgs4';
 const base=await row();base.source_domain='JT_BATTLE';base.record_key=jt+':1274788510:JT-20261203-S01';base.source_ref=jt+':1274788510:25';base.target_system='G4_HUB';base.data={...data,confirmation_raw:'',confirmation_state:'pending'};
 base.row_hash=await sha256({record_key:base.record_key,target_system:base.target_system,source_domain:base.source_domain,data:base.data});
 await validateEnvelope(req('G4_HUB','upsert_by_key',[base]),'G4_HUB',ref);
 for(const update of [{confirmation_raw:'YES',confirmation_state:'confirmed'},{confirmation_raw:'YES',confirmation_state:'pending'}]){
  const r={...base,data:{...base.data,...update}};
  r.row_hash=await sha256({record_key:r.record_key,target_system:r.target_system,source_domain:r.source_domain,data:r.data});
  await assert.rejects(()=>validateEnvelope(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref),/UNVERIFIED_JT_CONFIRMATION/);
 }
});

test('LHS creator network cannot be mislabeled opponent network',async()=>{
 const r=await row();r.data.opponent_network='not-opponent-network';r.row_hash=await sha256({record_key:r.record_key,target_system:r.target_system,source_domain:r.source_domain,data:r.data});
 await assert.rejects(()=>validateEnvelope(req('G4_HUB','upsert_by_key',[r]),'G4_HUB',ref),/UNVERIFIED_LHS_OPPONENT_NETWORK/);
});
