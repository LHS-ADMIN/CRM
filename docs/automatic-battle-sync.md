# LHS live battle synchronization — current production (December 2, 2026)

**Single authorized source:** LHS Battle Sheet, spreadsheet
`1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw`.
Staff use **Template**, GID `1131519734`; the canonical derived feed is **CRM_G4_Feed**, GID `310799165`.
Only that new sheet is used for LHS production battles and its G4 Hub copy. No A/B League source workbooks, hidden October tabs, or unverified January sheets are used.

## Automatic schedule

Three existing database jobs, same IDs and cadence:

| Job | Frequency | Current function |
|---|---|---|
| `lhs-google-sheets-auto-battle-sync` | Every 5 minutes | `private.sync_unified_lhs_battles(false)` |
| `lhs-battle-reminder-notifications` | Every 5 minutes | `private.create_due_unified_battle_notifications()` |
| `lhs-battle-unconfirmed-48h` | Every 10 minutes | `private.create_unconfirmed_unified_battle_alerts()` |

The importer retrieves the canonical CSV read-only through PostgreSQL's HTTP extension. It requires all 14 expected headers, explicit AM/PM, a valid Eastern date and period, source Battle_ID, creator, and opponent. It rejects incomplete or ambiguous entries and never invents confirmation from blank, NO, or Reached Out. It does **not** delete missing rows.

`public.unified_battles` stores only the new league-free rows. Active CRM users may read it under `private.is_active_user()` RLS; ordinary users cannot write. The old `public.battles` rows remain as historical records and are not the source for Battle Central or reminder jobs. The legacy `sync-battles` Edge Function is retired and responds HTTP 410; it cannot run the old destructive `replaceSource` path.

## Production verification (December 2, 2026)

The isolated $0 staging project and production both read the approved feed successfully. Production first import: **17** eligible current/future battles, one explicitly confirmed, **0** deletions. Repeat import: **0** updates. **191** historical rows were excluded and **27** incomplete current/future rows quarantined. All three active scheduled jobs completed successfully after cutover.

The Battle Central portal and its calendar export use `unified_battles`, with no A/B League buttons or fields.

## Read-only checks

```sql
SELECT jobid,jobname,schedule,active,command
FROM cron.job
WHERE jobname IN ('lhs-google-sheets-auto-battle-sync',
                  'lhs-battle-reminder-notifications',
                  'lhs-battle-unconfirmed-48h')
ORDER BY jobid;

SELECT count(*) AS total,
       count(*) FILTER (WHERE confirmation_state='confirmed') AS confirmed
FROM public.unified_battles;

SELECT jobid,status,start_time,end_time
FROM cron.job_run_details
WHERE jobid IN (1,2,3)
ORDER BY start_time DESC LIMIT 15;
```

**Controls:** No new Google sharing permissions, payroll, private creator notes, or additional automatic source categories are authorized. No 2027 source GID is assumed. The separate owner-only G4 master workbook's Apps Script battle registry remains FALSE to prevent duplicate writers; database jobs own the live sync.
