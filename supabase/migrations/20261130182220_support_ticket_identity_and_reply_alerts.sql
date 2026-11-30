-- Keep support identities tied to authenticated accounts and alert ticket participants.
-- Backfills existing tickets; no user-written name fields are trusted.
alter table public.support_tickets
  add column if not exists opened_by_username text,
  add column if not exists opened_by_display_name text;

alter table public.support_messages
  add column if not exists author_username text,
  add column if not exists author_display_name text,
  add column if not exists author_role text;

create or replace function private.set_support_ticket_identity()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  resolved_username text;
  resolved_name text;
begin
  if TG_OP = 'UPDATE'
     and new.opened_by_user_id is not distinct from old.opened_by_user_id
     and new.creator_id is not distinct from old.creator_id
     and old.opened_by_username is not null
     and old.opened_by_display_name is not null then
    new.opened_by_username := old.opened_by_username;
    new.opened_by_display_name := old.opened_by_display_name;
    return new;
  end if;

  select
    coalesce(nullif(btrim(c.tiktok_handle),''), nullif(btrim(p.login_username),'')),
    coalesce(nullif(btrim(p.display_name),''), nullif(btrim(c.display_name),''),
             nullif(btrim(c.creator_name),''), nullif(btrim(p.login_username),''))
  into resolved_username, resolved_name
  from public.profiles p
  left join public.creators c
    on c.id = new.creator_id and c.auth_user_id = p.id
  where p.id = new.opened_by_user_id;

  new.opened_by_username := coalesce(resolved_username,'unknown');
  new.opened_by_display_name := coalesce(resolved_name,'LHS member');
  return new;
end;
$$;

drop trigger if exists support_ticket_identity on public.support_tickets;
create trigger support_ticket_identity
before insert or update on public.support_tickets
for each row execute function private.set_support_ticket_identity();

create or replace function private.set_support_message_identity()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  resolved_username text;
  resolved_name text;
  resolved_role text;
begin
  select
    coalesce(nullif(btrim(c.tiktok_handle),''), nullif(btrim(p.login_username),'')),
    coalesce(nullif(btrim(p.display_name),''), nullif(btrim(c.display_name),''),
             nullif(btrim(p.login_username),'')),
    case when p.active_role in ('admin','manager') then p.active_role else 'creator' end
  into resolved_username, resolved_name, resolved_role
  from public.profiles p
  left join public.creators c on c.auth_user_id=p.id and c.active=true
  where p.id=new.author_user_id
  order by c.created_at desc nulls last
  limit 1;

  new.author_username := coalesce(resolved_username,'unknown');
  new.author_display_name := coalesce(resolved_name,'LHS member');
  new.author_role := coalesce(resolved_role,'creator');
  return new;
end;
$$;

drop trigger if exists support_message_identity on public.support_messages;
create trigger support_message_identity
before insert on public.support_messages
for each row execute function private.set_support_message_identity();

-- Preserve the original audience and dedupe behavior for new-ticket alerts.
create or replace function private.notify_support_managers()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.notifications(
    user_id, notification_type, title, body, action_url,
    source_type, source_id, dedupe_key
  )
  select distinct p.id,
    'support_ticket',
    'New support ticket: '||new.subject,
    coalesce(new.opened_by_display_name,'LHS member')||
       ' ('||coalesce(new.opened_by_username,'unknown')||') opened a ticket.',
    '/portal/support?ticket='||new.id::text||'#ticket-'||new.id::text,
    'support_ticket',new.id,
    'support_ticket:'||new.id::text||':'||p.id::text
  from public.user_roles ur
  join public.profiles p on p.id=ur.user_id and p.active
  where ur.role in ('manager','admin')
    and (ur.role='admin' or new.team_id is null
      or exists (
        select 1 from public.team_memberships tm
        where tm.user_id=ur.user_id and tm.team_id=new.team_id and tm.active
      ))
  on conflict do nothing;
  return new;
end;
$$;

-- In-app reply alerts: external staff replies notify the creator;
-- creator replies notify eligible managers/admins. Internal notes never reach creators.
create or replace function private.notify_support_reply()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  ticket public.support_tickets%rowtype;
  reply_url text;
begin
  if new.internal then return new; end if;
  select * into ticket from public.support_tickets t where t.id=new.ticket_id;
  if ticket.id is null then return new; end if;

  reply_url := '/portal/support?ticket='||ticket.id::text||'#ticket-'||ticket.id::text;

  if new.author_role in ('admin','manager') then
    insert into public.notifications(
      user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key
    )
    select distinct p.id,
      'support_reply',
      'Support reply from '||coalesce(new.author_display_name,'LHS leadership'),
      'A response was posted to your ticket: '||left(ticket.subject,130),
      reply_url,'support_reply',new.id,
      'support_reply:'||new.id::text||':'||p.id::text
    from (
      select ticket.opened_by_user_id as user_id
      union
      select c.auth_user_id from public.creators c
      where c.id=ticket.creator_id and c.auth_user_id is not null
    ) recipients
    join public.profiles p on p.id=recipients.user_id and p.active
    where p.id<>new.author_user_id
    on conflict do nothing;
  else
    insert into public.notifications(
      user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key
    )
    select distinct p.id,
      'support_reply',
      'Creator replied: '||left(ticket.subject,130),
      coalesce(new.author_display_name,'A creator')||
         ' ('||coalesce(new.author_username,'unknown')||') replied.',
      reply_url,'support_reply',new.id,
      'support_reply:'||new.id::text||':'||p.id::text
    from public.profiles p
    where p.active
      and p.id<>new.author_user_id
      and (
        p.id=ticket.assigned_user_id
        or exists (
          select 1 from public.user_roles ur
          where ur.user_id=p.id and ur.role in ('admin','manager')
            and (ur.role='admin' or ticket.team_id is null or exists (
              select 1 from public.team_memberships tm
              where tm.user_id=p.id and tm.team_id=ticket.team_id and tm.active
            ))
        )
      )
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists support_reply_alert on public.support_messages;
create trigger support_reply_alert
after insert on public.support_messages
for each row execute function private.notify_support_reply();

-- Existing ticket attribution is filled without changing ticket ownership.
update public.support_tickets
set opened_by_username=null, opened_by_display_name=null
where opened_by_username is null or opened_by_display_name is null;

revoke all on function private.set_support_ticket_identity() from public, anon, authenticated;
revoke all on function private.set_support_message_identity() from public, anon, authenticated;
revoke all on function private.notify_support_reply() from public, anon, authenticated;
