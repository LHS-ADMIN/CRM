"use client";

import {FormEvent,useState} from "react";
import {useRouter} from "next/navigation";
import {createClient} from "@/lib/supabase/client";

type SupportMessage={
  id:string;
  body:string;
  created_at:string;
  internal:boolean;
  author_display_name:string|null;
  author_username:string|null;
  author_role:string|null;
};

function usernameLabel(username:string|null){
  if(!username)return "";
  return username.startsWith("@")?username:`@${username}`;
}

export function SupportThread({
  ticketId,userId,status,canManage,messages,initialOpen=false
}:{
  ticketId:string;
  userId:string;
  status:string;
  canManage:boolean;
  messages:SupportMessage[];
  initialOpen?:boolean;
}){
  const router=useRouter();
  const[busy,setBusy]=useState(false);
  const[msg,setMsg]=useState("");
  async function reply(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    const f=new FormData(form);
    setBusy(true);
    setMsg("");
    const{error}=await createClient().from("support_messages").insert({
      ticket_id:ticketId,
      author_user_id:userId,
      body:String(f.get("body")||"").trim(),
      internal:canManage&&f.get("internal")==="on"
    });
    setBusy(false);
    if(error){setMsg("Reply could not be sent.");return;}
    form.reset();
    setMsg("Reply sent. The recipient has been notified.");
    router.refresh();
  }
  return <details open={initialOpen||undefined}>
    <summary>Conversation & ticket actions</summary>
    {messages.map(m=><div className="community-reply" key={m.id}>
      <strong>{m.author_display_name||"LHS member"}</strong>
      {m.author_username&&<span> ({usernameLabel(m.author_username)})</span>}
      <small style={{display:"block"}}>
        {m.author_role==="admin"?"Admin":m.author_role==="manager"?"Manager":"Creator"}
        {" · "}
        {new Date(m.created_at).toLocaleString("en-US",{timeZone:"America/New_York",dateStyle:"medium",timeStyle:"short"})} ET
        {m.internal?" · Leadership-only note":""}
      </small>
      <p>{m.body}</p>
    </div>)}
    {msg&&<p role="status" aria-live="polite">{msg}</p>}
    {canManage&&<label>Ticket status
      <select className="select" value={status} disabled={busy} onChange={async e=>{
        setBusy(true);
        const{error}=await createClient().from("support_tickets").update({status:e.target.value}).eq("id",ticketId);
        setBusy(false);
        setMsg(error?"Status could not be updated.":"Status updated.");
        router.refresh();
      }}>
        {["open","in_progress","waiting","resolved","closed"].map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}
      </select>
    </label>}
    <form onSubmit={reply}>
      <label>Message<textarea className="textarea" name="body" required/></label>
      {canManage&&<label><input name="internal" type="checkbox"/> Leadership-only note (no creator alert)</label>}
      <button className="btn" disabled={busy}>{busy?"Sending…":"Send reply"}</button>
    </form>
  </details>;
}
