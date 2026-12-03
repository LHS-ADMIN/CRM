import Link from "next/link";
import { ArrowRight, BellRing, CalendarClock, HeartPulse, Megaphone, Radio, Sparkles, Swords, Trophy, UsersRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

export default async function Dashboard(){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return null;
  const now=new Date();
  // Battle dates are stored in Eastern Time; UTC dates can differ after 7 PM ET.
  const easternParts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const easternPart=(type:string)=>easternParts.find(p=>p.type===type)?.value||"";
  const today=`${easternPart("year")}-${easternPart("month")}-${easternPart("day")}`;
  const easternDatePlus=(days:number)=>{
    const date=new Date(today+"T12:00:00Z");
    date.setUTCDate(date.getUTCDate()+days);
    return date.toISOString().slice(0,10);
  };
  const tomorrow=easternDatePlus(1);
  const in30=easternDatePlus(30);
  const easternBattleTime=(value:string)=>{
    const [hour,minute]=value.split(":").map(Number);
    return `${hour%12||12}:${String(minute).padStart(2,"0")} ${hour>=12?"PM":"AM"} ET`;
  };
  const isoNow=now.toISOString();

  const [{count:creators},{count:battles},{count:campaigns},{count:announcementCount},{data:upcoming},{data:campaignList},{data:announcements},{data:profile}]=await Promise.all([
    supabase.from("creators").select("*",{count:"exact",head:true}).eq("active",true),
    supabase.from("unified_battles").select("*",{count:"exact",head:true}).gte("battle_date",today).lte("battle_date",in30),
    supabase.from("campaigns").select("*",{count:"exact",head:true}).eq("active",true).lte("start_at",isoNow).gte("end_at",isoNow),
    supabase.from("announcements").select("*",{count:"exact",head:true}),
    supabase.from("unified_battles").select("record_key,creator_handle,battle_date,time_et,opponent_handle,confirmation_state").gte("battle_date",today).lte("battle_date",tomorrow).order("battle_date").order("time_et").limit(50),
    supabase.from("campaigns").select("id,title,start_at,end_at,status,audience_type").eq("active",true).order("start_at",{ascending:true}).limit(4),
    supabase.from("announcements").select("id,title,body,starts_at,audience_type").order("starts_at",{ascending:false}).limit(4),
    supabase.from("profiles").select("display_name,active_role").eq("id",user.id).single()
  ]);

  const firstName=(profile?.display_name||"LHS").split(/\s+/)[0];

  return <>
    <section className="hero-panel brand-dashboard-hero social-template-hero">
      <div className="hero-copy social-hero-copy">
        <span className="eyebrow light">Life · Health · Strength Creator Network</span>
        <h1>Welcome back, {firstName}.</h1>
        <p>This is the LHS creator command center—built for connection, competition, development, and a network that feels as alive as the creators inside it.</p>
        <div className="hero-brand-tags"><span><HeartPulse size={15}/> Community first</span><span><Sparkles size={15}/> Creator growth</span><span><Trophy size={15}/> Win together</span></div>
        <div className="hero-actions inline-actions"><Link className="btn light" href="/portal/battles"><CalendarClock size={18}/> Battle Central</Link><Link className="btn gold" href="/portal/community"><Sparkles size={18}/> Enter Community</Link></div>
      </div>

      <div className="social-showcase" aria-hidden="true">
        <div className="showcase-card showcase-main"><img src="/lhs-logo.webp" alt=""/><span>THE CREATOR NETWORK</span><strong>CREATE.<br/>CONNECT.<br/>GROW.</strong></div>
        <div className="showcase-float float-live"><Radio size={18}/><span>LIVE</span><strong>SHOW UP</strong></div>
        <div className="showcase-float float-battle"><Swords size={18}/><span>BATTLE</span><strong>COMPETE</strong></div>
        <div className="showcase-float float-campaign"><Megaphone size={18}/><span>COMMUNITY</span><strong>CONNECT</strong></div>
        <div className="showcase-dots"/>
      </div>
      <div className="hero-color-streak streak-one"/><div className="hero-color-streak streak-two"/><div className="hero-color-streak streak-three"/>
    </section>

    <div className="brand-manifesto"><span>CONNECT</span><i/> <span>CREATE</span><i/> <span>COMPETE</span><i/> <span>GROW</span></div>

    <section className="kpi-grid branded-kpis">
      <article className="kpi-card tone-cyan"><div className="kpi-icon"><UsersRound size={21}/></div><div><span>Creators in scope</span><strong>{creators??0}</strong><small>Based on your active role</small></div></article>
      <article className="kpi-card tone-magenta"><div className="kpi-icon"><Radio size={21}/></div><div><span>Next 30-day battles</span><strong>{battles??0}</strong><small>Read-only battle calendar</small></div></article>
      <article className="kpi-card tone-gold"><div className="kpi-icon"><Trophy size={21}/></div><div><span>Active campaigns</span><strong>{campaigns??0}</strong><small>Current campaign visibility</small></div></article>
      <article className="kpi-card tone-blue"><div className="kpi-icon"><BellRing size={21}/></div><div><span>Network updates</span><strong>{announcementCount??0}</strong><small>Announcements visible to you</small></div></article>
    </section>

    <section className="dashboard-grid">
      <article className="panel span-7 dashboard-panel branded-panel-cyan"><div className="panel-head"><div><span className="section-kicker">Battle Central</span><h2>Today &amp; tomorrow's battles</h2></div><Link href="/portal/battles" className="text-link">Full calendar <ArrowRight size={16}/></Link></div><div className="battle-list">{(upcoming||[]).length?(upcoming||[]).map(b=><div className="battle-row" key={b.record_key}><div className="date-tile"><strong>{new Date(b.battle_date+"T12:00:00").toLocaleDateString("en-US",{day:"2-digit"})}</strong><span>{new Date(b.battle_date+"T12:00:00").toLocaleDateString("en-US",{month:"short"})}</span></div><div className="battle-main"><strong>{b.creator_handle||"LHS Creator"}</strong><span>vs. {b.opponent_handle||"Opponent TBD"}</span></div><div className="battle-time"><strong>{easternBattleTime(b.time_et)}</strong><span className="chip">{b.confirmation_state==="open"||!b.opponent_handle?"Open":b.confirmation_state==="confirmed"?"Confirmed":"Filled"}</span></div></div>):<div className="empty-state compact">No battles scheduled for today or tomorrow.</div>}</div></article>

      <article className="panel span-5 dashboard-panel branded-panel-magenta"><div className="panel-head"><div><span className="section-kicker">Communications</span><h2>Latest announcements</h2></div><Link href="/portal/announcements" className="text-link">All updates <ArrowRight size={16}/></Link></div><div className="announcement-stack">{(announcements||[]).length?(announcements||[]).map(a=><div className="announcement-item" key={a.id}><div className="announcement-dot"/><div><div className="split-line"><strong>{a.title}</strong><span>{a.audience_type}</span></div><p>{a.body}</p><small>{new Date(a.starts_at).toLocaleDateString()}</small></div></div>):<div className="dashboard-empty"><div className="dashboard-empty-icon"><Sparkles size={22}/></div><div><strong>No announcements yet</strong><span>Leadership updates will appear here.</span></div><Link href="/portal/announcements">Open announcements <ArrowRight size={15}/></Link></div>}</div></article>

      <article className="panel span-12 dashboard-panel branded-panel-gold"><div className="panel-head"><div><span className="section-kicker">Campaign Hub</span><h2>Current and upcoming campaigns</h2></div><Link href="/portal/campaigns" className="text-link">Open campaigns <ArrowRight size={16}/></Link></div><div className="campaign-strip">{(campaignList||[]).length?(campaignList||[]).map(c=>{const start=new Date(c.start_at),end=new Date(c.end_at);const pct=Math.max(0,Math.min(100,Math.round(((Date.now()-start.valueOf())/Math.max(1,end.valueOf()-start.valueOf()))*100)));return <div className="campaign-mini" key={c.id}><div className="split-line"><span className="chip accent">{c.audience_type}</span><small>{c.status}</small></div><h3>{c.title}</h3><div className="progress"><span style={{width:`${pct}%`}}/></div><div className="split-line"><small>{start.toLocaleDateString()}</small><strong>{pct}%</strong><small>{end.toLocaleDateString()}</small></div></div>}):<div className="dashboard-empty wide"><div className="dashboard-empty-icon gold"><Trophy size={22}/></div><div><strong>No active campaigns</strong><span>Campaigns, prizes, and leaderboards will populate this area.</span></div><Link href="/portal/campaigns">Go to Campaign Hub <ArrowRight size={15}/></Link></div>}</div></article>
    </section>
  </>;
}
