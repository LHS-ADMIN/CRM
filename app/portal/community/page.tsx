import Link from "next/link";
import { MessageCircle, MessagesSquare, Search, UsersRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { CommunityReplyForm } from "@/components/community-reply-form";
import { CommunityComposerShell } from "@/components/community-composer-shell";
import { CommunityModeration } from "@/components/community-moderation";
import { CommunityEventBoard, type CommunityEvent, type CommunityCampaign } from "@/components/community-event-board";
import { RichPost } from "@/components/rich-post";
import { ExpandableRichPost } from "@/components/expandable-rich-post";

export default async function CommunityPage(){
  const supabase=await createClient();
  const sixtyDaysAgo=new Date(Date.now()-60*24*60*60*1000).toISOString();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)return null;
  const [{data:posts},{data:profile},{data:memberships},{count:creatorCount}]=await Promise.all([
    supabase.from("community_posts").select("id,body,channel_type,team_id,active,created_at,author_user_id").gte("created_at",sixtyDaysAgo).order("created_at",{ascending:false}).limit(100),
    supabase.from("profiles").select("active_role").eq("id",user.id).single(),
    supabase.from("team_memberships").select("team_id").eq("user_id",user.id).eq("active",true),
    supabase.from("creator_directory").select("*",{count:"exact",head:true}).eq("active",true)
  ]);
  const nowISOString=new Date().toISOString();
  // Community events and campaigns are separate sources. Include visible ongoing and
  // scheduled campaigns without duplicating them in community_events or adding fake RSVPs.
  const [{data:upcomingEvents,error:eventsError},{data:activeCampaigns,error:campaignsError},{data:ownRsvps}]=await Promise.all([
    (supabase as any).from("community_events").select("*").gte("starts_at",nowISOString).order("starts_at").limit(30),
    supabase.from("campaigns").select("id,title,start_at,end_at,status")
      .eq("active",true).in("status",["active","scheduled"])
      .gte("end_at",nowISOString).order("end_at",{ascending:true}).limit(30),
    (supabase as any).from("event_rsvps").select("event_id").eq("user_id",user.id).eq("status","going")
  ]);
  // Never silently claim that nothing is scheduled when a source could not load.
  const calendarError=Boolean(eventsError||campaignsError);
  const managedTeams=new Set((memberships||[]).map(m=>m.team_id));
  const admin=profile?.active_role==="admin";
  const canModerateTeam=(p:{channel_type:string;team_id:string|null})=>profile?.active_role==="manager"&&p.channel_type==="team"&&p.team_id!==null&&managedTeams.has(p.team_id);
  const {data:replies}=posts?.length?await supabase.from("community_replies").select("id,post_id,body,author_user_id,active,created_at").in("post_id",posts.map(p=>p.id)).order("created_at"):{data:[]};
  const authorIds=[...new Set([...(posts||[]).map(p=>p.author_user_id),...(replies||[]).map(r=>r.author_user_id)])];
  const [{data:directory},{data:socialAuthors}]=authorIds.length?await Promise.all([
    supabase.from("profile_directory").select("user_id,display_name,avatar_url").in("user_id",authorIds),
    supabase.from("creator_directory").select("creator_id,user_id,display_name,avatar_url").in("user_id",authorIds)
  ]):[{data:[] as {user_id:string;display_name:string;avatar_url:string|null}[]},{data:[] as {creator_id:string;user_id:string|null;display_name:string;avatar_url:string|null}[]}];

  const names=new Map((directory||[]).map(p=>[p.user_id,p]));
  for(const a of socialAuthors||[]){if(a.user_id)names.set(a.user_id,{user_id:a.user_id,display_name:a.display_name,avatar_url:a.avatar_url});}
  const socialByUser=new Map((socialAuthors||[]).filter(x=>x.user_id).map(x=>[x.user_id as string,x.creator_id]));
  const replyCount=new Map<string,number>(); for(const r of replies||[])replyCount.set(r.post_id,(replyCount.get(r.post_id)||0)+1);

  return <div className="community-page">
     <div className="page-head"><div><span className="section-kicker">Creator Community</span><h1>Network conversation</h1><p>Share updates and connect with creators across LHS.</p></div><div className="head-actions"><span className="chip accent"><MessagesSquare size={14}/>{posts?.length||0} posts in the last 60 days</span></div></div>

    <section className="community-top-tools" aria-label="Community channel guide">
      <div className="panel card-pad"><span className="section-kicker">Channel guide</span>
        <div className="channel-guide">
          <div><span className="channel-dot network"/><p><strong>LHS</strong><small>Visible throughout the network</small></p></div>
          <div><span className="channel-dot team"/><p><strong>Team</strong><small>Your community</small></p></div>
          <div><span className="channel-dot leadership"/><p><strong>Leadership</strong><small>Managers and Admin</small></p></div>
        </div>
      </div>
    </section>
    <section className="community-directory-search panel" aria-label="Creator directory">
      <div className="community-directory-heading"><UsersRound size={23}/><div>
        <h2>Creator Directory</h2><p>Find creators across LHS · {creatorCount||0} active profiles</p>
      </div></div>
      <form className="community-directory-form" action="/portal/community/creators">
        <Search size={18} aria-hidden="true"/>
        <input name="q" type="search" aria-label="Search LHS creator directory" placeholder="Search name, @username, or niche"/>
        <button className="btn primary" type="submit">Search</button>
      </form>
    </section>

    <CommunityEventBoard events={(upcomingEvents||[]) as CommunityEvent[]} campaigns={(activeCampaigns||[]) as CommunityCampaign[]} loadError={calendarError} userId={user.id} activeRole={profile?.active_role||"creator"} teams={(memberships||[]).map(m=>m.team_id)} initialGoing={(ownRsvps||[]).map((r:{event_id:string})=>r.event_id)}/>
    <CommunityComposerShell/><div className="community-layout">
      <section className="feed">{(posts||[]).length?(posts||[]).map(p=>{const author=names.get(p.author_user_id);const creatorId=socialByUser.get(p.author_user_id);return <article className="post-card" key={p.id}>
        <div className="post-head">{creatorId?<Link href={"/portal/community/creators/"+creatorId} className="post-profile-link"><span className="avatar-fallback">{author?.avatar_url?<img src={author.avatar_url} alt=""/>:(author?.display_name||"L")[0].toUpperCase()}</span><div className="post-author-meta"><strong>{author?.display_name||"LHS Member"}</strong><time dateTime={p.created_at}>{new Date(p.created_at).toLocaleString()}</time></div></Link>:<><span className="avatar-fallback">{author?.avatar_url?<img src={author.avatar_url} alt=""/>:(author?.display_name||"L")[0].toUpperCase()}</span><div className="post-author-meta"><strong>{author?.display_name||"LHS Member"}</strong><time dateTime={p.created_at}>{new Date(p.created_at).toLocaleString()}</time></div></>}{p.channel_type!=="network"&&<span className="chip">{p.channel_type}</span>}</div>
        <ExpandableRichPost text={p.body}/>
        {!p.active&&<p className="chip">Hidden from channel</p>}
        {(admin||(p.active&&(p.author_user_id===user.id||canModerateTeam(p))))&&<CommunityModeration kind="post" id={p.id} hidden={!p.active}/>}
        <div className="post-footer"><span><MessageCircle size={15}/>{replyCount.get(p.id)||0} replies</span>{creatorId&&<Link href={"/portal/community/creators/"+creatorId}>View profile</Link>}{p.channel_type!=="network"&&<span>Visible to {p.channel_type}</span>}</div>
        {(replies||[]).filter(r=>r.post_id===p.id).map(r=><div className="community-reply" key={r.id}><strong>{names.get(r.author_user_id)?.display_name||"LHS Member"}</strong><time>{new Date(r.created_at).toLocaleString()}</time><RichPost text={r.body}/>{!r.active&&<p className="chip">Hidden from channel</p>}{(admin||(r.active&&(r.author_user_id===user.id||canModerateTeam(p))))&&<CommunityModeration kind="reply" id={r.id} hidden={!r.active}/>}</div>)}
        {p.active&&<CommunityReplyForm postId={p.id} userId={user.id}/>}
      </article>}):<div className="panel empty-state">No community posts yet.</div>}</section>
      
    </div>
  </div>;
}
