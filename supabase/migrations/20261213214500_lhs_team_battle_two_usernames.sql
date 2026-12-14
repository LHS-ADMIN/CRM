-- Two-username / 2v2 support for LHS Battle Central.
-- Preserves existing one-on-one behavior and sends notifications to both LHS creators.

CREATE OR REPLACE FUNCTION private.sync_unified_lhs_battles(p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private', 'public', 'extensions'
AS $function$
DECLARE
  response extensions.http_response;
  rec record;
  open_row record;
  fields text[];
  date_parts text[];
  time_parts text[];
  day_value date;
  hour_value integer;
  minute_value integer;
  clock_et text;
  source_id text;
  creator text;
  opponent text;
  confirmation text;
  data_row jsonb;
  row_key text;
  row_digest text;
  valid_count integer:=0;
  quarantined integer:=0;
  historical integer:=0;
  changed integer:=0;
  total integer:=0;
  head text[];
  current_et date:=timezone('America/New_York',now())::date;
  base_id constant text:='1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw';
  base_gid constant bigint:=310799165;
  prefix constant text:='1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw:310799165:';
BEGIN
 IF NOT pg_try_advisory_xact_lock(923600201) THEN
  RETURN jsonb_build_object('ok',false,'reason','already_running');
 END IF;
 response := private.lhs_cached_battle_source(false);
 IF response.status IS NULL THEN
  SELECT * INTO response FROM extensions.http_get(
   'https://docs.google.com/spreadsheets/d/1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw/export?format=csv&gid=310799165'::varchar);
 END IF;
 IF response.status<>200 OR coalesce(response.content_type,'') NOT ILIKE '%csv%'
    OR length(response.content) NOT BETWEEN 150 AND 3500000 THEN
  RAISE EXCEPTION 'UNIFIED_LHS_FEED_UNAVAILABLE';
 END IF;
 CREATE TEMP TABLE IF NOT EXISTS unified_lhs_candidates(
   record_key text PRIMARY KEY,source_ref text NOT NULL,battle_date date NOT NULL,
   time_et char(5) NOT NULL,creator_handle text NOT NULL,opponent_handle text NOT NULL,
   opponent_network text NOT NULL,diamond_average text NOT NULL,power_up text NOT NULL,
   confirmation_raw text NOT NULL,confirmation_state text NOT NULL,row_hash text NOT NULL
 ) ON COMMIT DROP;
 TRUNCATE pg_temp.unified_lhs_candidates;
 head:=ARRAY['Battle_ID','Battle_Date','Time_EST','LHS_Username','LHS_Manager','Diamond_Average','PowerUps',
 'Opponent_Username','Creator_Network','Battle_Coordinator','Confirm','Notes','Period_Key','Last_Synced_EST'];
 FOR rec IN SELECT row_number,cells FROM private.parse_google_csv(response.content) LOOP
  fields:=rec.cells;
  IF rec.row_number=1 THEN
   IF fields IS DISTINCT FROM head THEN RAISE EXCEPTION 'UNIFIED_LHS_FEED_HEADER_MISMATCH'; END IF;
   CONTINUE;
  END IF;
  IF cardinality(fields)=0 OR (SELECT bool_and(btrim(coalesce(x,''))='') FROM unnest(fields) x) THEN CONTINUE; END IF;
  total:=total+1;
  IF cardinality(fields)<>14 THEN quarantined:=quarantined+1;CONTINUE;END IF;
  date_parts:=regexp_match(btrim(coalesce(fields[2],'')),'^([0-9]{1,2})[-/]([0-9]{1,2})[-/](20[0-9]{2})$');
  IF date_parts IS NULL THEN quarantined:=quarantined+1;CONTINUE;END IF;
  BEGIN day_value:=make_date(date_parts[3]::integer,date_parts[1]::integer,date_parts[2]::integer);
  EXCEPTION WHEN others THEN quarantined:=quarantined+1;CONTINUE;END;
  IF day_value<date_trunc('month',current_et)::date THEN historical:=historical+1;CONTINUE;END IF;
  IF btrim(coalesce(fields[13],''))<>to_char(day_value,'YYYY-MM') THEN quarantined:=quarantined+1;CONTINUE;END IF;
  time_parts:=regexp_match(upper(btrim(replace(coalesce(fields[3],''),'.',''))),'^([0-9]{1,2}):([0-9]{2})[[:space:]]*(AM|PM)$');
  IF time_parts IS NULL THEN quarantined:=quarantined+1;CONTINUE;END IF;
  hour_value:=time_parts[1]::integer;minute_value:=time_parts[2]::integer;
  IF hour_value NOT BETWEEN 1 AND 12 OR minute_value>59 THEN quarantined:=quarantined+1;CONTINUE;END IF;
  hour_value:=(hour_value%12)+CASE WHEN time_parts[3]='PM' THEN 12 ELSE 0 END;
  clock_et:=lpad(hour_value::text,2,'0')||':'||lpad(minute_value::text,2,'0');
  source_id:=btrim(coalesce(fields[1],''));
     IF source_id='LHS-PUBLIC-74c2abda-796b-476d-8ec9-c8b2f44d7faf' THEN
       CONTINUE;
     END IF;
  creator:=lower(regexp_replace(btrim(coalesce(fields[4],'')),'^@','','g'));
  opponent:=lower(regexp_replace(btrim(coalesce(fields[8],'')),'^@','','g'));
  creator:=regexp_replace(creator,'[[:space:]]*&[[:space:]]*@?',' & ','g');
  opponent:=regexp_replace(opponent,'[[:space:]]*&[[:space:]]*@?',' & ','g');
  IF source_id !~ '^[A-Za-z0-9_.:-]{1,160}$' OR creator !~ '^[a-z0-9_.]{1,64}( & [a-z0-9_.]{1,64})?$' OR (opponent<>'' AND opponent !~ '^[a-z0-9_.]{1,64}( & [a-z0-9_.]{1,64})?$')
  THEN quarantined:=quarantined+1;CONTINUE;END IF;
  row_key:=prefix||source_id;
  confirmation:=btrim(coalesce(fields[11],''));
  data_row:=jsonb_build_object(
   'battle_date',to_char(day_value,'YYYY-MM-DD'),'time_et',clock_et,
   'time_zone','America/New_York','creator_handle',creator,'opponent_handle',opponent,
   'opponent_network',btrim(coalesce(fields[9],'')),'diamond_average',btrim(coalesce(fields[6],'')),
   'power_up',btrim(coalesce(fields[7],'')),
   'confirmation_raw',confirmation,
   'confirmation_state',CASE WHEN opponent='' THEN 'open' WHEN upper(confirmation) = 'YES' THEN 'confirmed' ELSE 'pending' END);
  row_digest:=encode(digest(private.canonical_json_string(jsonb_build_object(
   'record_key',row_key,'target_system','LHS_CRM','source_domain','LHS_BATTLE','data',data_row)),'sha256'),'hex');
  INSERT INTO pg_temp.unified_lhs_candidates
    (record_key,source_ref,battle_date,time_et,creator_handle,opponent_handle,opponent_network,
     diamond_average,power_up,confirmation_raw,confirmation_state,row_hash)
  VALUES (row_key,prefix||rec.row_number,day_value,clock_et,creator,opponent,btrim(coalesce(fields[9],'')),
   btrim(coalesce(fields[6],'')),btrim(coalesce(fields[7],'')),confirmation,
   CASE WHEN opponent='' THEN 'open' WHEN upper(confirmation) = 'YES' THEN 'confirmed' ELSE 'pending' END,row_digest);
  valid_count:=valid_count+1;
 END LOOP;

 FOR open_row IN SELECT * FROM private.read_open_template_battles('lhs') LOOP
  source_id:=open_row.battle_id;
  row_key:=prefix||source_id;
  IF EXISTS (SELECT 1 FROM pg_temp.unified_lhs_candidates x WHERE x.record_key=row_key) THEN
    CONTINUE;
  END IF;
  creator:=open_row.creator_handle;
  opponent:='';
  confirmation:='';
  clock_et:=open_row.clock_et;
  day_value:=open_row.battle_date;
  data_row:=jsonb_build_object(
   'battle_date',to_char(day_value,'YYYY-MM-DD'),'time_et',clock_et,
   'time_zone','America/New_York','creator_handle',creator,'opponent_handle','',
   'opponent_network','','diamond_average',open_row.diamond_average,
   'power_up',open_row.power_up,'confirmation_raw','','confirmation_state','open');
  row_digest:=encode(digest(private.canonical_json_string(jsonb_build_object(
   'record_key',row_key,'target_system','LHS_CRM','source_domain','LHS_BATTLE','data',data_row)),'sha256'),'hex');
  INSERT INTO pg_temp.unified_lhs_candidates(
    record_key,source_ref,battle_date,time_et,creator_handle,opponent_handle,opponent_network,
    diamond_average,power_up,confirmation_raw,confirmation_state,row_hash)
  VALUES(row_key,base_id||':1131519734:'||open_row.source_row::text,day_value,clock_et,creator,'','',
     open_row.diamond_average,open_row.power_up,'','open',row_digest)
  ON CONFLICT(record_key) DO UPDATE SET
    source_ref=excluded.source_ref,battle_date=excluded.battle_date,time_et=excluded.time_et,
    creator_handle=excluded.creator_handle,opponent_handle='',opponent_network='',
    diamond_average=excluded.diamond_average,power_up=excluded.power_up,
    confirmation_raw='',confirmation_state='open',row_hash=excluded.row_hash;
  valid_count:=valid_count+1;
 END LOOP;
 IF total=0 THEN RAISE EXCEPTION 'UNIFIED_LHS_FEED_EMPTY';END IF;
 IF NOT p_dry_run AND valid_count>0 THEN
  INSERT INTO public.unified_battles
    (record_key,source_spreadsheet_id,source_feed_gid,source_ref,battle_date,time_et,time_zone,
     creator_handle,opponent_handle,opponent_network,diamond_average,power_up,confirmation_raw,
     confirmation_state,row_hash,synced_at)
  SELECT c.record_key,base_id,base_gid,c.source_ref,c.battle_date,c.time_et,'America/New_York',
   c.creator_handle,c.opponent_handle,c.opponent_network,c.diamond_average,c.power_up,
   c.confirmation_raw,c.confirmation_state,c.row_hash,now()
  FROM pg_temp.unified_lhs_candidates c
  ON CONFLICT(record_key) DO UPDATE SET
   source_ref=excluded.source_ref,battle_date=excluded.battle_date,time_et=excluded.time_et,
   creator_handle=excluded.creator_handle,opponent_handle=excluded.opponent_handle,
   opponent_network=excluded.opponent_network,diamond_average=excluded.diamond_average,
   power_up=excluded.power_up,confirmation_raw=excluded.confirmation_raw,
   confirmation_state=excluded.confirmation_state,row_hash=excluded.row_hash,synced_at=now()
  WHERE public.unified_battles.row_hash IS DISTINCT FROM excluded.row_hash;
  GET DIAGNOSTICS changed=ROW_COUNT;
 END IF;
 RETURN jsonb_build_object('ok',true,'dry_run',p_dry_run,'feed','CRM_G4_Feed','source_gid',base_gid,
  'rows_seen',total,'eligible',valid_count,'quarantined',quarantined,'historical',historical,
  'upserted',changed,'deleted',0);
END;
$function$;

CREATE OR REPLACE FUNCTION private.create_due_unified_battle_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE inserted_count integer := 0; step_count integer := 0;
BEGIN
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT c.auth_user_id,'battle_tomorrow',
  'Battle tomorrow: @'||replace(b.creator_handle,' & ',' & @')||' vs @'||replace(b.opponent_handle,' & ',' & @'),
  'Your battle is tomorrow at '||b.time_et||' ET. Open Battle Central for the latest schedule.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_day:'||b.record_key||':'||b.battle_date::text||':'||c.auth_user_id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true AND c.auth_user_id IS NOT NULL
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       ANY(string_to_array(b.creator_handle,' & '))
 JOIN public.profiles p ON p.id=c.auth_user_id AND p.active=true
 WHERE NOT private.lhs_is_superseded_open(b.record_key,b.battle_date,b.time_et::text,b.creator_handle,b.opponent_handle,b.confirmation_state) AND b.battle_date = (timezone('America/New_York',now())::date+1)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS step_count = ROW_COUNT; inserted_count := inserted_count+step_count;
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT c.auth_user_id,'battle_hour',
  'Battle in about 1 hour: @'||replace(b.creator_handle,' & ',' & @')||' vs @'||replace(b.opponent_handle,' & ',' & @'),
  'Your battle starts at '||b.time_et||' ET. Open Battle Central to confirm the latest details.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_hour:'||b.record_key||':'||b.battle_date::text||':'||b.time_et||':'||c.auth_user_id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true AND c.auth_user_id IS NOT NULL
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       ANY(string_to_array(b.creator_handle,' & '))
 JOIN public.profiles p ON p.id=c.auth_user_id AND p.active=true
 WHERE NOT private.lhs_is_superseded_open(b.record_key,b.battle_date,b.time_et::text,b.creator_handle,b.opponent_handle,b.confirmation_state) AND ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
          >= now()+interval '50 minutes'
   AND ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
          < now()+interval '70 minutes'
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS step_count = ROW_COUNT; inserted_count := inserted_count+step_count;
 RETURN inserted_count;
END;
$function$;

CREATE OR REPLACE FUNCTION private.notify_unified_battle_change_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
BEGIN
 INSERT INTO public.notifications(user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT p.id,'battle_changed','Battle change: @'||replace(NEW.creator_handle,' & ',' & @'),NEW.note,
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
          ANY(string_to_array(NEW.creator_handle,' & '))
   )
 )
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.create_unconfirmed_unified_battle_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
DECLARE inserted_count integer;
BEGIN
 INSERT INTO public.notifications(
  user_id,notification_type,title,body,action_url,source_type,source_id,dedupe_key)
 SELECT DISTINCT p.id,'battle_unconfirmed',
  'Battle not confirmed: @'||replace(b.creator_handle,' & ',' & @'),
  'Less than 48 hours remain. This battle is not marked confirmed on the current LHS Battle Sheet.',
  '/portal/battles?month='||to_char(b.battle_date,'YYYY-MM')||
    '&day='||to_char(b.battle_date,'YYYY-MM-DD')||'#schedule-detail',
  'battle',md5(b.record_key)::uuid,
  'unified_battle_48h:'||b.record_key||':'||b.battle_date::text||':'||b.time_et||':'||p.id::text
 FROM public.unified_battles b
 JOIN public.creators c ON c.active=true
   AND lower(regexp_replace(coalesce(c.tiktok_handle,''),'^@','')) =
       ANY(string_to_array(b.creator_handle,' & '))
 JOIN public.team_memberships tm ON tm.active=true AND tm.team_id=c.team_id
 JOIN public.profiles p ON p.id=tm.user_id AND p.active=true AND p.active_role='manager'
 JOIN public.user_roles ur ON ur.user_id=p.id AND ur.role='manager'
 WHERE b.confirmation_state='pending'
   AND ((b.battle_date::timestamp+b.time_et::time) AT TIME ZONE 'America/New_York')
        BETWEEN now() AND now()+interval '48 hours'
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted_count = ROW_COUNT; RETURN inserted_count;
END;
$function$;
