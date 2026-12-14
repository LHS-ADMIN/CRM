import Link from "next/link";
import { Archive, CalendarDays, ChevronLeft, ChevronRight, Clock3, Swords } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { BattleCalendarActions } from "./battle-calendar-actions";
import { battleStatusLabel, hasUpcomingBattleAlert, formatBattleHandles } from "@/lib/battle-view-status";

function easternToday(at:Date=new Date()){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(at);
  const get=(type:string)=>parts.find(p=>p.type===type)?.value||"";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function easternClock(now:Date){
  const parts=new Intl.DateTimeFormat("en-US",{
    timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
  }).formatToParts(now);
  const part=(type:string)=>parts.find(p=>p.type===type)?.value||"00";
  return part("hour")+":"+part("minute");
}
function monthValue(raw?:string){
  if(raw&&/^\d{4}-\d{2}$/.test(raw)){
    const [y,m]=raw.split("-").map(Number);
    if(m>=1&&m<=12)return new Date(Date.UTC(y,m-1,1));
  }
  const [y,m]=easternToday().slice(0,7).split("-").map(Number);
  return new Date(Date.UTC(y,m-1,1));
}
function ymd(d:Date){return d.toISOString().slice(0,10)}
function ym(d:Date){return d.toISOString().slice(0,7)}
function prettyDate(key:string){
  return new Date(key+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"});
}
function formatEasternTime(value?:string|null){
  if(!value)return null;
  const [hour,minute]=value.trim().split(":").map(Number);
  if(!Number.isFinite(hour)||!Number.isFinite(minute))return value;
  return `${hour%12||12}:${String(minute).padStart(2,"0")} ${hour>=12?"PM":"AM"} ET`;
}


function knownOpponent(value?:string|null){
 const normalized=String(value||"").trim().replace(/^@/,"").toLowerCase();
 return ["","tbd","unknown","opponent tbd","unassigned","none","null"].includes(normalized)?"":normalized;
}
function conciseBattleChange(change:{
 previous_time_et:string|null;current_time_et:string|null;
 previous_opponent_handle:string|null;current_opponent_handle:string|null;
}){
 const details:string[]=[];
 const oldTime=formatEasternTime(change.previous_time_et),newTime=formatEasternTime(change.current_time_et);
 if(oldTime&&newTime&&oldTime!==newTime)details.push("Time changed: "+oldTime.replace(" ET","")+" → "+newTime);
 const oldOpponent=knownOpponent(change.previous_opponent_handle),newOpponent=knownOpponent(change.current_opponent_handle);
 if(oldOpponent&&newOpponent&&oldOpponent!==newOpponent)details.push("Opponent changed: "+formatBattleHandles(oldOpponent)+" → "+formatBattleHandles(newOpponent));
 return details.join(" · ")||null;
}

export default async function BattlesPage({searchParams}:{searchParams:Promise<{month?:string;day?:string;status?:string}>}){
  const params=await searchParams;
  const month=monthValue(params.month);
  const next=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,1));
  const prev=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()-1,1));
  const monthKey=ym(month);
  const now=new Date();
  const todayKey=easternToday(now);
  const currentETClock=easternClock(now);
  const currentMonthKey=todayKey.slice(0,7);
  const isArchived=monthKey<currentMonthKey;
  const selectedStatus=params.status==="open"||params.status==="filled"||params.status==="confirmed"?params.status:null;

  const selectedDay=!selectedStatus&&params.day&&/^\d{4}-\d{2}-\d{2}$/.test(params.day)&&params.day.startsWith(monthKey+"-")
    ?params.day
    :null;

  const gridStart=new Date(month);
  gridStart.setUTCDate(1-gridStart.getUTCDay());
  const days=Array.from({length:42},(_,i)=>{const d=new Date(gridStart);d.setUTCDate(gridStart.getUTCDate()+i);return d});

  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  let activeRole:string|null=null;
  if(user){
    const {data:profile}=await supabase.from("profiles").select("active_role").eq("id",user.id).maybeSingle();
    activeRole=profile?.active_role||null;
  }

  // Single authorized feed. The old A/B league table remains archival only.
  const {data:unifiedRows,error:unifiedError}=await supabase.from("unified_battles")
    .select("record_key,battle_date,time_et,creator_handle,opponent_handle,opponent_network,diamond_average,power_up,confirmation_raw,confirmation_state,synced_at")
    .gte("battle_date",ymd(month))
    .lt("battle_date",ymd(next))
    .order("battle_date")
    .order("time_et")
    .limit(1500);
  if(unifiedError)throw new Error("The new LHS battle feed is temporarily unavailable");
  // Change events are captured by the native unified feed audit, not the retired battles table.
  const {data:changeRows,error:changeError}=await supabase.from("unified_battle_change_events")
    .select("record_key,battle_date,previous_time_et,current_time_et,previous_opponent_handle,current_opponent_handle,note,changed_at")
    .gte("battle_date",ymd(month))
    .lt("battle_date",ymd(next))
    .order("changed_at",{ascending:false})
    .limit(500);
  if(changeError)throw new Error("The LHS battle change history is temporarily unavailable");
  const mostRecentChange=new Map<string,NonNullable<typeof changeRows>[number]>();
  for(const event of changeRows||[]){
    if(conciseBattleChange(event)&&!mostRecentChange.has(event.record_key))mostRecentChange.set(event.record_key,event);
  }
  const monthBattles=(unifiedRows||[]).map(row=>{
    const change=mostRecentChange.get(row.record_key);
    const [hour,minute]=row.time_et.split(":").map(Number);
    return {
      id:row.record_key,
      creator_id:null as string|null,
      creator_handle:formatBattleHandles(row.creator_handle),
      battle_date:row.battle_date,
      time_est:`${hour%12||12}:${String(minute).padStart(2,"0")} ${hour>=12?"PM":"AM"} ET`,
      time_sort:row.time_et+":00",
      opponent_name:row.opponent_handle?formatBattleHandles(row.opponent_handle):null,
      opponent_agency:row.opponent_network||null,
      diamond_range:row.diamond_average||null,
      lhs_manager:null as string|null,
      status:row.confirmation_state==="open"||!row.opponent_handle?"open":row.confirmation_state==="confirmed"?"confirmed":"filled",
      updated_at:row.synced_at,
      synced_at:row.synced_at,
      alert_reason:change?conciseBattleChange(change):null,
      alert_at:change?.changed_at||null,
      source_confirm:row.confirmation_raw
    };
  });

  // Show change alerts only while the scheduled matchup is still in the future.
  // Past change history remains stored; it is never deleted by this view.
  const isUpcomingBattle=(battle:NonNullable<typeof monthBattles>[number])=>
    battle.battle_date>todayKey||
    (battle.battle_date===todayKey&&battle.time_sort.slice(0,5)>currentETClock);
  const statusOf=(battle:NonNullable<typeof monthBattles>[number])=>battleStatusLabel(battle.status);
  const hasActiveAlert=(battle:NonNullable<typeof monthBattles>[number])=>
    hasUpcomingBattleAlert(battle.alert_reason,isUpcomingBattle(battle));
  const categoryCounts={open:0,filled:0,confirmed:0,alerts:0};
  for(const b of monthBattles||[]){
    if(b.status==="open")categoryCounts.open++;
    if(b.status==="filled")categoryCounts.filled++;
    if(b.status==="confirmed")categoryCounts.confirmed++;
    if(hasActiveAlert(b))categoryCounts.alerts++;
  }
  const alertBattles=(monthBattles||[]).filter(b=>hasActiveAlert(b));
  const lastSynced=(monthBattles||[]).map(b=>b.synced_at).filter((value):value is string=>Boolean(value)).sort().at(-1)||null;
  const byDate=new Map<string,NonNullable<typeof monthBattles>>();
  for(const battle of monthBattles||[]){
    const rows=byDate.get(battle.battle_date)||[];
    rows.push(battle);
    byDate.set(battle.battle_date,rows);
  }

  const detailRows=(monthBattles||[]).filter(b=>
    (!selectedDay||b.battle_date===selectedDay)&&(!selectedStatus||b.status===selectedStatus)
  );
  const monthLabel=month.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"});
  const selectedStatusLabel=selectedStatus?selectedStatus[0].toUpperCase()+selectedStatus.slice(1):null;
  const detailTitle=selectedStatus
    ?`${selectedStatusLabel} battles — ${monthLabel}`
    :selectedDay?`Battles for ${prettyDate(selectedDay)}`:`${monthLabel} battles`;
  const displayStatusOf=(battle:NonNullable<typeof monthBattles>[number])=>
    selectedStatus?(selectedStatusLabel||statusOf(battle)):statusOf(battle);

  type BattleRow=NonNullable<typeof monthBattles>[number];
  // Any signed-in viewer may save a battle they can see; the calendar only copies public matchup details.
  const canSyncBattle=(b:BattleRow)=>Boolean(user&&b.time_sort)&&!["cancelled","canceled"].includes(String(b.status||"").toLowerCase());
  const calendarActions=(b:BattleRow,compact=false)=><BattleCalendarActions compact={compact} battle={{
    id:b.id,creatorHandle:b.creator_handle,battleDate:b.battle_date,
    timeEst:b.time_est,timeSort:b.time_sort,opponentName:b.opponent_name,
    opponentAgency:b.opponent_agency,diamondRange:b.diamond_range,
    updatedAt:b.updated_at
  }}/>;
  return <div className={"battles-page"+(selectedDay?" has-selected-day":"")+(selectedStatus?" has-status-filter":"")}>
    <div className="page-head">
      <div>
        <span className="section-kicker">Battle Central</span>
        <h1>{isArchived?"Archived battle calendar":"Battle calendar"}</h1>

        <div className="calendar-sync-note"><CalendarDays size={17}/><span><strong>Add to calendar:</strong> Tap a date, open a battle card, and choose <strong>Add to calendar</strong>. You can save any scheduled battle you can see. Calendar copies do not update automatically if a matchup changes.</span></div>
      </div>
      <div className="head-actions">
        {isArchived&&<span className="chip archive-chip"><Archive size={15}/> Archived month</span>}
        <span className="chip accent"><Clock3 size={15}/> Eastern Time (ET)</span>
        <span className="chip"><Swords size={15}/> {monthBattles?.length||0} this month</span>
        {lastSynced&&<span className="chip battle-sync-timestamp" title="Google Sheets are checked automatically every five minutes"><Clock3 size={15}/> Last synced: {new Date(lastSynced).toLocaleString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})} ET</span>}
      </div>
    </div>

    <div className="battle-source-links">
      <a href="https://docs.google.com/spreadsheets/d/1d5bYTTt_mLUiGKwXf9cq6Dvsc_AyzdttHumLLMkIBGw/edit" target="_blank" rel="noopener noreferrer" className="btn">Open public LHS Battles ↗</a>
    </div>
    <section className="battle-alert-summary panel" aria-label="Battle status summary">
      <Link href={`/portal/battles?month=${monthKey}&status=open#schedule-detail`} className={"battle-status-filter"+(selectedStatus==="open"?" selected":"")} aria-current={selectedStatus==="open"?"true":undefined} aria-label={`Show ${categoryCounts.open} open battles`}><strong>{categoryCounts.open}</strong> Open</Link>
      <Link href={`/portal/battles?month=${monthKey}&status=filled#schedule-detail`} className={"battle-status-filter"+(selectedStatus==="filled"?" selected":"")} aria-current={selectedStatus==="filled"?"true":undefined} aria-label={`Show ${categoryCounts.filled} filled battles`}><strong>{categoryCounts.filled}</strong> Filled</Link>
      <Link href={`/portal/battles?month=${monthKey}&status=confirmed#schedule-detail`} className={"battle-status-filter battle-confirmed-count"+(selectedStatus==="confirmed"?" selected":"")} aria-current={selectedStatus==="confirmed"?"true":undefined} aria-label={`Show ${categoryCounts.confirmed} confirmed battles`}><strong>{categoryCounts.confirmed}</strong> Confirmed</Link>
      <a href="#battle-alerts" className={categoryCounts.alerts?"battle-alert-count active battle-alert-link":"battle-alert-count battle-alert-link"} aria-label={`Show ${categoryCounts.alerts} battle alerts`}><strong>{categoryCounts.alerts}</strong> Alerts <span aria-hidden="true">↓</span></a>
    </section>
    <div className="battle-status-legend" aria-label="Battle status colors">
      <Link href={`/portal/battles?month=${monthKey}&status=open#schedule-detail`} className={"battle-status open"+(selectedStatus==="open"?" selected":"")}>Open</Link>
      <Link href={`/portal/battles?month=${monthKey}&status=filled#schedule-detail`} className={"battle-status filled"+(selectedStatus==="filled"?" selected":"")}>Filled</Link>
      <Link href={`/portal/battles?month=${monthKey}&status=confirmed#schedule-detail`} className={"battle-status confirmed"+(selectedStatus==="confirmed"?" selected":"")}>Confirmed</Link>
      <a href="#battle-alerts" className="battle-status alert">Alert</a>
    </div>
    <section className="panel battle-alerts-panel" id="battle-alerts" aria-labelledby="battle-alerts-heading">
      <h2 id="battle-alerts-heading">Battle alerts ({alertBattles.length})</h2>
      {alertBattles.length?<div className="battle-alert-items">{alertBattles.map(b=><article className="battle-alert-item" key={b.id}>
        <div className="battle-alert-head"><strong>{b.creator_handle||"LHS Creator"}</strong></div>
        <div className="battle-alert-sub">{prettyDate(b.battle_date)} · {b.time_est}</div>
        <p className="battle-alert-reason">{b.alert_reason}</p>
       </article>)}</div>:<p className="muted">No active battle alerts this month.</p>}
    </section>
    <section className="panel calendar-panel" id="battle-calendar">
      <div className="calendar-toolbar">
        <Link className="icon-button bordered" href={`/portal/battles?month=${ym(prev)}`} aria-label="Previous month"><ChevronLeft size={21}/></Link>
        <div>
          <strong>{month.toLocaleDateString("en-US",{month:"long",year:"numeric",timeZone:"UTC"})}</strong>
          <span>{isArchived?"Archived schedule":"Battle schedule"}</span>
        </div>
        <Link className="icon-button bordered" href={`/portal/battles?month=${ym(next)}`} aria-label="Next month"><ChevronRight size={21}/></Link>
      </div>

      <div className="calendar-weekdays">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day=><span key={day}>{day}</span>)}</div>

      <div className="calendar-grid">{days.map(d=>{
        const key=ymd(d);
        const outside=d.getUTCMonth()!==month.getUTCMonth();
        const rows=outside?[]:(byDate.get(key)||[]);
        const today=key===todayKey;
        const selected=key===selectedDay;

        const inner=<>
          <div className="calendar-date">
            <span>{d.getUTCDate()}</span>
            {rows.length>0&&<span className="calendar-status-dots" aria-hidden="true">
              {(["open","filled","confirmed"] as const).filter(s=>rows.some(b=>b.status===s)).map(s=><i key={s} className={"calendar-dot "+s}/>)}
              {rows.some(b=>hasActiveAlert(b))&&<i className="calendar-dot alert"/>}
            </span>}
            {rows.length>0&&<small title={`${rows.length} scheduled ${rows.length===1?"battle":"battles"}`}>{rows.length} {rows.length===1?"battle":"battles"}</small>}
          </div>
          <div className="calendar-events">
            {rows.slice(0,3).map(b=><div className={"battle-event status-"+b.status+(hasActiveAlert(b)?" has-alert":"")} key={b.id} title={`${b.creator_handle||"LHS"} vs ${b.opponent_name||"TBD"}`}>
              <strong>{b.time_est.replace(" ET","")}</strong>
              <span>{b.creator_handle||"LHS Creator"}</span>
              <small>vs {b.opponent_name||"TBD"}</small><em className={"battle-status "+statusOf(b).toLowerCase()}>{statusOf(b)}</em>
            </div>)}
            {rows.length>3&&<div className="more-events">+{rows.length-3} more — select day</div>}
            {!outside&&rows.length===0&&<div className="no-battles">No battles</div>}
          </div>
        </>;

        return outside
          ?<div className="calendar-day outside" key={key}>{inner}</div>
          :<Link
              className={`calendar-day calendar-day-link ${today?"today":""} ${selected?"selected":""}`}
              key={key}
              href={`/portal/battles?month=${monthKey}&day=${key}#schedule-detail`}
              aria-label={`View ${rows.length} ${rows.length===1?"battle":"battles"} for ${prettyDate(key)}`}
            >{inner}</Link>;
      })}</div>
    </section>

    <section className="panel battle-detail-panel" id="schedule-detail">
      <div className="panel-head">
        <div>
          <span className="section-kicker">{selectedStatus?"Filtered battles":selectedDay?"Selected day":"Schedule detail"}</span>
          <h2>{detailTitle}</h2>
          <p className="battle-detail-copy">{selectedStatus
            ?`${detailRows.length} ${selectedStatusLabel?.toLowerCase()} ${detailRows.length===1?"battle":"battles"} in ${monthLabel}.`
            :selectedDay?`${detailRows.length} ${detailRows.length===1?"battle":"battles"} scheduled for this date.`
            :"Only battles from this month are shown here. Previous months remain available through the calendar archive."
          }</p>
        </div>
        {(selectedDay||selectedStatus)&&<Link className="btn battle-day-close" href={`/portal/battles?month=${monthKey}`}><CalendarDays size={17}/> Back to month</Link>}
      </div>

      {(selectedDay||selectedStatus)&&<div className="mobile-battle-day-list" aria-label={selectedStatus?`${selectedStatusLabel} battles in ${monthLabel}`:"Battles for "+prettyDate(selectedDay!)}>
        {detailRows.length?detailRows.map(b=><article className="mobile-day-battle" key={b.id}>
          <div className="mobile-day-battle-top"><strong>{b.time_est}</strong><span className={"battle-status "+displayStatusOf(b).toLowerCase()}>{displayStatusOf(b)}</span></div>
          {hasActiveAlert(b)&&<p className="battle-alert-reason">{b.alert_reason}</p>}
          <div className="mobile-day-battle-names"><strong>{b.creator_handle||"LHS Creator"}</strong><span>vs.</span><strong>{b.opponent_name||"Opponent not assigned"}</strong></div>
          <div className="mobile-day-battle-meta">
            {b.diamond_range&&<span>Diamond average: {b.diamond_range}</span>}
          </div>
          {canSyncBattle(b)&&<div className="mobile-day-battle-calendar">{calendarActions(b,true)}</div>}
        </article>):<p className="mobile-day-empty">{selectedStatus?`No ${selectedStatus} battles in ${monthLabel}.`:"No battles are scheduled for this day."}</p>}
      </div>}
      <div className="table-wrap">
        <table className="table battle-table">
          <thead><tr><th>Date</th><th>Time</th><th>LHS Creator</th><th>Opponent</th><th>Diamond Average</th><th>Status</th><th>Calendar</th></tr></thead>
          <tbody>{detailRows.length?detailRows.map(b=><tr key={b.id}>
            <td>{new Date(b.battle_date+"T12:00:00").toLocaleDateString()}</td>
            <td><strong>{b.time_est}</strong></td>
            <td>{b.creator_handle||"—"}</td>
            <td>{b.opponent_name||"—"}</td>
            <td>{b.diamond_range||"—"}</td>
            <td><span className={"battle-status "+displayStatusOf(b).toLowerCase()}>{displayStatusOf(b)}</span>{hasActiveAlert(b)&&<a href="#battle-alerts" className="battle-status alert" title={b.alert_reason||undefined} aria-label={`View change alert for ${b.creator_handle||"this creator"}`}>Alert</a>}</td>
            <td>{canSyncBattle(b)?calendarActions(b):<span className="calendar-sync-unavailable">A valid time is required</span>}</td>
          </tr>):<tr><td colSpan={7}><div className="empty-state compact">{selectedStatus?`No ${selectedStatus} battles in ${monthLabel}.`:"No battles are scheduled for this date."}</div></td></tr>}</tbody>
        </table>
      </div>
    </section>
  </div>;
}
