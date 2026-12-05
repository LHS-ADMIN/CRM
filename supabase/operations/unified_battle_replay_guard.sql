-- Preserve cleanup of this exact retired LHS QA record on feed replay.
DO $repair$
DECLARE
  definition text := pg_get_functiondef('private.sync_unified_lhs_battles(boolean)'::regprocedure);
BEGIN
  IF md5(definition) <> 'a37a37907c6222e4271d3082d8210855' THEN
    RAISE EXCEPTION 'LHS battle importer changed since review; reconcile installed source before applying';
  END IF;
  definition := replace(definition,
    'source_id:=btrim(coalesce(fields[1],''''));',
    'source_id:=btrim(coalesce(fields[1],''''));
     IF source_id=''LHS-PUBLIC-74c2abda-796b-476d-8ec9-c8b2f44d7faf'' THEN
       CONTINUE;
     END IF;');
  EXECUTE definition;
END;
$repair$;
