"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import { Bell, HeartPulse, Sparkles } from "lucide-react";
import { LogoutButton } from "@/components/logout-button";
import { RoleSwitcher } from "@/components/role-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import {createClient} from "@/lib/supabase/client";

export function PortalTopbar({
  displayName, avatarUrl, roles, activeRole, unread
}:{displayName:string;avatarUrl:string|null;roles:string[];activeRole:string|null;unread:number}) {
  const initials=displayName.split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]?.toUpperCase()).join("")||"LH";
  const[unreadCount,setUnreadCount]=useState(unread);
  useEffect(()=>setUnreadCount(unread),[unread]);
  useEffect(()=>{
    let mounted=true;
    const supabase=createClient();
    async function refreshUnread(){
      if(document.visibilityState!=="visible")return;
      const{count,error}=await supabase.from("notifications")
        .select("id",{count:"exact",head:true}).is("read_at",null);
      if(mounted&&!error&&count!==null)setUnreadCount(count);
    }
    const timer=window.setInterval(refreshUnread,30000);
    const onFocus=()=>{void refreshUnread();};
    window.addEventListener("focus",onFocus);
    document.addEventListener("visibilitychange",onFocus);
    return()=>{
      mounted=false;
      window.clearInterval(timer);
      window.removeEventListener("focus",onFocus);
      document.removeEventListener("visibilitychange",onFocus);
    };
  },[]);
  return <header className="topbar branded-topbar">
    <div className="workspace-identity">
      <div className="workspace-mini-logo"><img src="/lhs-logo.webp" alt=""/></div>
      <div><strong>LHS Connect</strong><span><HeartPulse size={14}/> Life, Health & Strength Creator Network</span></div>
      <span className="workspace-spark"><Sparkles size={16}/></span>
    </div>
    <div className="topbar-actions">
      <ThemeToggle/>
      <Link href="/portal/notifications" className="icon-button" aria-label={`View notifications (${unreadCount} unread)`}>
        <Bell size={19}/>
        {unreadCount>0&&<span className="notification-count" aria-live="polite">{unreadCount>9?"9+":unreadCount}</span>}
      </Link>
      <RoleSwitcher roles={roles} active={activeRole}/>
      <div className="user-chip"><span className="avatar-fallback topbar-avatar">{avatarUrl?<img src={avatarUrl} alt=""/>:initials}</span><span className="user-chip-copy"><strong>{displayName}</strong><small>{activeRole||"member"}</small></span></div>
      <LogoutButton/>
    </div>
  </header>;
}
