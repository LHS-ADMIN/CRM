-- LHS CRM scoped correction: genuine battle changes and automatic campaign completion.
-- Preserve the existing battle source, triggers, CRM feeds, and notification recipients.
CREATE OR REPLACE FUNCTION private.audit_unified_battle_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $audit$
DECLARE
 old_handle text := lower(regexp_replace(btrim(coalesce(OLD.opponent_handle,'')),'^@','','g'));
 new_handle text := lower(regexp_replace(btrim(coalesce(NEW.opponent_handle,'')),'^@','','g'));
 changed_time boolean := OLD.time_et IS DISTINCT FROM NEW.time_et;
 changed_opponent boolean;
 before_time text;
 after_time text;
 explanation text;
BEGIN
 IF old_handle IN ('','tbd','unknown','opponent tbd','unassigned','none','null') THEN old_handle:=''; END IF;
 IF new_handle IN ('','tbd','unknown','opponent tbd','unassigned','none','null') THEN new_handle:=''; END IF;
 changed_opponent := old_handle<>'' AND new_handle<>'' AND old_handle<>new_handle;
 -- Do not alert on confirmation/status changes or when a TBD opponent is first assigned.
 IF NOT (changed_time OR changed_opponent) THEN RETURN NEW; END IF;
 IF changed_time THEN
   before_time:=to_char((OLD.time_et||':00')::time,'FMHH12:MI AM');
   after_time:=to_char((NEW.time_et||':00')::time,'FMHH12:MI AM');
 END IF;
 explanation := concat_ws(' · ',
   CASE WHEN changed_time THEN 'Time changed: '||before_time||' → '||after_time||' ET' END,
   CASE WHEN changed_opponent THEN 'Opponent changed: @'||old_handle||' → @'||new_handle END
 );
 INSERT INTO public.unified_battle_change_events
  (record_key,battle_date,creator_handle,previous_time_et,current_time_et,
   previous_opponent_handle,current_opponent_handle,note,source_kind)
 VALUES
  (NEW.record_key,NEW.battle_date,NEW.creator_handle,
   CASE WHEN changed_time THEN btrim(OLD.time_et::text) END,
   btrim(NEW.time_et::text),
   CASE WHEN changed_opponent THEN old_handle END,
   CASE WHEN changed_opponent THEN new_handle ELSE '' END,
   explanation,'unified_sync');
 RETURN NEW;
END;
$audit$;

CREATE OR REPLACE FUNCTION private.notify_unified_battle_change_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private'
AS $notify$
BEGIN
 INSERT INTO public.notifications(user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT p.id,'battle_changed','Battle change: @'||NEW.creator_handle,NEW.note,
   '/portal/battles?month='||to_char(NEW.battle_date,'YYYY-MM')||'&day='||
       to_char(NEW.battle_date,'YYYY-MM-DD')||'#schedule-detail',
   'unified_battle_change',NEW.id,
   'unified_battle_change:'||NEW.id::text||':'||p.id::text
 FROM public.profiles p
 WHERE p.active AND (
   EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=p.id AND ur.role IN ('admin','manager'))
   OR EXISTS (
     SELECT 1 FROM public.creators c WHERE c.auth_user_id=p.id
      AND lower(regexp_replace(btrim(coalesce(c.tiktok_handle,'')),'^@','','g')) =
          lower(regexp_replace(btrim(coalesce(NEW.creator_handle,'')),'^@','','g'))
   )
 )
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END;
$notify$;

-- The active boolean controls visibility; keep completed campaigns available in Campaign Hub.
-- Do not reactivate completed campaigns or modify drafts/archived campaigns.
CREATE OR REPLACE FUNCTION private.advance_campaign_lifecycle()
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER
SET search_path TO 'pg_catalog', 'public'
AS $campaign$
DECLARE n integer;
BEGIN
 UPDATE public.campaigns
 SET status=CASE WHEN end_at<=statement_timestamp() THEN 'completed'
                 WHEN start_at>statement_timestamp() THEN 'scheduled'
                 ELSE 'active' END
 WHERE active=true AND status IN ('active','scheduled')
   AND status IS DISTINCT FROM
       CASE WHEN end_at<=statement_timestamp() THEN 'completed'
            WHEN start_at>statement_timestamp() THEN 'scheduled'
            ELSE 'active' END;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END;
$campaign$;

-- pg_cron is already installed and scheduled by LHS. This does not require new infrastructure.
SELECT cron.schedule('lhs-campaign-lifecycle-auto-complete','*/5 * * * *',
 'SELECT private.advance_campaign_lifecycle();');

-- Reconcile existing campaigns once, including past-due legacy campaigns.
SELECT private.advance_campaign_lifecycle();
