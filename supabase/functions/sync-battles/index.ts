// Legacy A/B importer RETIRED. Canonical battles come solely from the new
// LHS CRM_G4_Feed via the existing five-minute private.sync_unified_lhs_battles(false)
// scheduler. No sheet writes, A/B league fallback, or replaceSource deletes.
const body = JSON.stringify({
  ok: false,
  status: "retired",
  reason: "legacy_battle_import_disabled",
  replacement: "private.sync_unified_lhs_battles"
});
Deno.serve((_req: Request) => new Response(body, {
  status: 410,
  headers: {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  }
}));
