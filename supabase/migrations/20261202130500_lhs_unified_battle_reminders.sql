-- LHS battle notification cutover to canonical league-free source.
-- Existing notifications preserved; only new source records considered.
CREATE OR REPLACE FUNCTION private.create_due_unified_battle_notifications()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $body$
DECLARE inserted_count integer := 0; step_count integer := 0;
BEGIN
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT c.auth_user_id,'battle_tomorrow',
  'Battle tomorrow: @'||b.creator_handle||' vs @'||b.opponent_handle,
  'Your battle is tomorrow at '||b.time_et||' ET. Open Battle Central for the latest schedule.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_day:'||b.record_key||':'||b.battle_date::text||':'||c.auth_user_id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true AND c.auth_user_id IS NOT NULL
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       lower(regexp_replace(b.creator_handle,'^@',''))
 JOIN public.profiles p ON p.id=c.auth_user_id AND p.active=true
 WHERE b.battle_date = (timezone('America/New_York',now())::date+1)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS step_count = ROW_COUNT; inserted_count := inserted_count+step_count;
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT c.auth_user_id,'battle_hour',
  'Battle in about 1 hour: @'||b.creator_handle||' vs @'||b.opponent_handle,
  'Your battle starts at '||b.time_et||' ET. Open Battle Central to confirm the latest details.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_hour:'||b.record_key||':'||b.battle_date::text||':'||b.time_et||':'||c.auth_user_id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true AND c.auth_user_id IS NOT NULL
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       lower(regexp_replace(b.creator_handle,'^@',''))
 JOIN public.profiles p ON p.id=c.auth_user_id AND p.active=true
 WHERE ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
          >= now()+interval '50 minutes'
   AND ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
          < now()+interval '70 minutes'
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS step_count = ROW_COUNT; inserted_count := inserted_count+step_count;
 RETURN inserted_count;
END;
$body$;
CREATE OR REPLACE FUNCTION private.create_unconfirmed_unified_battle_alerts()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','private'
AS $body$
DECLARE inserted_count integer;
BEGIN
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT DISTINCT p.id,'battle_unconfirmed',
  'Battle not confirmed: @'||b.creator_handle,
  'Less than 48 hours remain. This battle is not marked confirmed on the current LHS Battle Sheet.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_48h:'||b.record_key||':'||b.battle_date::text||':'||b.time_et||':'||p.id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       lower(regexp_replace(b.creator_handle,'^@',''))
 JOIN public.team_memberships tm ON tm.active=true AND tm.team_id=c.team_id
 JOIN public.profiles p ON p.id=tm.user_id AND p.active=true AND p.active_role='manager'
 JOIN public.user_roles ur ON ur.user_id=p.id AND ur.role='manager'
 WHERE b.confirmation_state='pending'
   AND ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
        BETWEEN now() AND now()+interval '48 hours'
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted_count = ROW_COUNT; RETURN inserted_count;
END;
$body$;
REVOKE ALL ON FUNCTION private.create_due_unified_battle_notifications() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.create_unconfirmed_unified_battle_alerts() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION private.create_due_unified_battle_notifications() TO service_role;
GRANT EXECUTE ON FUNCTION private.create_unconfirmed_unified_battle_alerts() TO service_role;