const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

test("the installed CRM importer rejects replay of the exact retired QA ID", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create schema private;
    create schema extensions;
    create type extensions.http_response as (status integer, content_type text, content text);
    create table feed_fixture (csv text);
    create function private.lhs_cached_battle_source(boolean) returns extensions.http_response
      language sql as 'select 200, ''text/csv'', csv from feed_fixture';
    create function private.read_open_template_battles(text)
      returns table (battle_id text, creator_handle text, battle_date date, clock_et text,
        source_row integer, diamond_average text, power_up text)
      language sql as 'select null::text, null::text, null::date, null::text, null::integer,
        null::text, null::text where false';
    create function extensions.digest(input text, algorithm text) returns bytea
      language sql as 'select sha256(convert_to(input, ''UTF8''))';
    create table public.unified_battles (
      record_key text primary key,source_spreadsheet_id text,source_feed_gid bigint,source_ref text,
      battle_date date,time_et char(5),time_zone text,creator_handle text,opponent_handle text,
      opponent_network text,diamond_average text,power_up text,confirmation_raw text,
      confirmation_state text,row_hash text,synced_at timestamptz
    );
  `);
  const snapshotDir = process.env.CRM_BATTLE_IMPORTER_SNAPSHOT_DIR;
  for (const name of ["crm-parse_google_csv", "crm-canonical_json_string", "sync_unified_lhs_battles"]) {
    await db.exec(readFileSync(resolve(snapshotDir, name + ".sql"), "utf8"));
  }
  const patch = readFileSync(resolve(__dirname, "../supabase/operations/unified_battle_replay_guard.sql"), "utf8");
  await db.exec(patch);
  const [{day, period}] = (await db.query(`select to_char(d,'MM/DD/YYYY') as day,to_char(d,'YYYY-MM') as period
    from (select timezone('America/New_York',now())::date+1 d) s`)).rows;
  const header = "Battle_ID,Battle_Date,Time_EST,LHS_Username,LHS_Manager,Diamond_Average,PowerUps,Opponent_Username,Creator_Network,Battle_Coordinator,Confirm,Notes,Period_Key,Last_Synced_EST";
  const removed = "LHS-PUBLIC-74c2abda-796b-476d-8ec9-c8b2f44d7faf";
  const fixture = (id, opponent) => [id,day,"7:15 PM","@FIXTURE","","","",opponent,"","","YES","",period,""].join(",");
  await db.query("insert into feed_fixture values ($1)",
    [[header,fixture(removed,"someone"),fixture(removed+"-legitimate",""),fixture("LHS-existing","opponent")].join("\n")]);
  const run = async () => (await db.query("select private.sync_unified_lhs_battles(false) as result")).rows[0].result;
  assert.equal((await run()).upserted, 2);
  const {rows} = await db.query("select record_key,creator_handle,confirmation_state from unified_battles order by record_key");
  assert.deepEqual(rows.map(row => [row.record_key.split(":").at(-1),row.creator_handle,row.confirmation_state]),
    [[removed+"-legitimate","fixture","open"],["LHS-existing","fixture","confirmed"]]);
  assert.equal((await run()).upserted, 0);
  await assert.rejects(db.exec(patch), /changed since review/);
});
