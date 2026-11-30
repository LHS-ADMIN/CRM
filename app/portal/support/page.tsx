import { CircleDot, ExternalLink, LifeBuoy, MessageSquareText } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { SupportThread } from "@/components/support-thread";
import { SupportCreateForm } from "@/components/support-create-form";
import { AttachmentDisplay, type AttachmentRecord } from "@/components/attachment-display";

function handle(username:string|null){
  if(!username)return null;
  return username.startsWith("@")?username:`@${username}`;
}

export default async function SupportPage({
  searchParams
}:{
  searchParams:Promise<{ticket?:string}>;
}){
  const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return null;
  const {ticket:focusedTicket}=await searchParams;

  const [{data:creator},{data:teams}]=await Promise.all([
    supabase.from("creators").select("id,team_id").eq("auth_user_id",user.id).maybeSingle(),
    supabase.from("teams").select("id,name").eq("active",true).limit(1)
  ]);

  const {data}=await supabase.from("support_tickets")
    .select("id,subject,description,external_url,category,priority,status,updated_at,created_at,opened_by_username,opened_by_display_name")
    .order("updated_at",{ascending:false}).limit(100);

  const {data:profile}=await supabase.from("profiles").select("active_role").eq("id",user.id).single();
  const ids=(data||[]).map(t=>t.id);
  const {data:messages}=ids.length
    ?await supabase.from("support_messages")
      .select("id,ticket_id,body,internal,created_at,author_display_name,author_username,author_role")
      .in("ticket_id",ids).order("created_at")
    :{data:[]};
  const {data:attachments}=ids.length
    ?await supabase.from("attachments").select("id,parent_id,file_name,mime_type,file_size").eq("parent_type","support_ticket").in("parent_id",ids)
    :{data:[] as (AttachmentRecord&{parent_id:string})[]};

  const byTicket=new Map<string,AttachmentRecord[]>();
  for(const item of attachments||[]){
    const rows=byTicket.get(item.parent_id)||[];
    rows.push(item);
    byTicket.set(item.parent_id,rows);
  }
  const open=(data||[]).filter(t=>!["resolved","closed"].includes(t.status)).length;

  return <>
    <div className="page-head elevated-head">
      <div>
        <span className="section-kicker">Support Center</span>
        <h1>Get help without losing context</h1>
        <p>Open a ticket with details, screenshots, files, or reference links. Your ticket history stays attached to your account.</p>
      </div>
      <div className="head-actions">
        <span className="chip accent"><LifeBuoy size={15}/>{open} open</span>
        <SupportCreateForm userId={user.id} creatorId={creator?.id||null} teamId={creator?.team_id||teams?.[0]?.id||null}/>
      </div>
    </div>

    {(data||[]).length?<div className="ticket-grid">{(data||[]).map(t=>
      <article className="ticket-card" key={t.id} id={`ticket-${t.id}`}>
        <div className="ticket-top">
          <div className="ticket-icon"><MessageSquareText size={20}/></div>
          <div><span className="section-kicker">{t.category||"General"}</span><h2>{t.subject}</h2></div>
          <span className={`status-badge ${t.status==="open"||t.status==="in_progress"?"success":""}`}>
            <CircleDot size={12}/>{t.status.replace("_"," ")}
          </span>
        </div>
        <p className="ticket-owner">
          <strong>Opened by:</strong> {t.opened_by_display_name||"LHS member"}
          {t.opened_by_username&&<span> ({handle(t.opened_by_username)})</span>}
        </p>
        {t.description&&<p className="ticket-description">{t.description}</p>}
        <div className="ticket-meta">
          <span className={`priority ${t.priority}`}>{t.priority} priority</span>
          <span>Updated {new Date(t.updated_at).toLocaleString("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"})} ET</span>
        </div>
        {t.external_url&&<a className="resource-link" href={t.external_url} target="_blank" rel="noreferrer">
          <ExternalLink size={16}/> Open reference link
        </a>}
        <AttachmentDisplay items={byTicket.get(t.id)||[]}/>
        <SupportThread ticketId={t.id} userId={user.id} status={t.status}
          initialOpen={t.id===focusedTicket}
          canManage={["admin","manager"].includes(profile?.active_role||"")}
          messages={(messages||[]).filter(m=>m.ticket_id===t.id)}/>
      </article>
    )}</div>:<section className="empty-feature">
      <div className="empty-feature-icon"><LifeBuoy size={30}/></div>
      <div>
        <span className="section-kicker">Support queue</span>
        <h2>No tickets yet</h2>
        <p>When you need assistance, open a ticket and include a screenshot, document, or link so the team has the full picture.</p>
      </div>
      <SupportCreateForm userId={user.id} creatorId={creator?.id||null} teamId={creator?.team_id||teams?.[0]?.id||null}/>
    </section>}
  </>;
}
