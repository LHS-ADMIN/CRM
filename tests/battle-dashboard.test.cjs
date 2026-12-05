const assert = require("node:assert/strict");
const test = require("node:test");
const { battleDashboardDates, loadBattleDashboard } = require("../lib/battle-dashboard.ts");

test("Eastern midnight, summer offset, and year rollover define the dashboard window", () => {
  assert.deepEqual(battleDashboardDates(new Date("2027-01-01T04:59:59Z")), {
    today: "2026-12-31", tomorrow: "2027-01-01", endExclusive: "2027-01-30"
  });
  assert.equal(battleDashboardDates(new Date("2026-07-02T03:59:59Z")).today, "2026-07-01");
  assert.equal(battleDashboardDates(new Date("2026-07-02T04:00:00Z")).today, "2026-07-02");
  assert.equal(battleDashboardDates(new Date("2027-03-14T06:59:59Z")).today, "2027-03-14");
  assert.equal(battleDashboardDates(new Date("2027-03-14T07:00:00Z")).today, "2027-03-14");
});

function fixture(rows, fail = false) {
  return {
    from(table) {
      assert.equal(table, "unified_battles");
      return {
        select(_columns, options) {
          let selected = [...rows];
          let limit = Infinity;
          return {
            eq(key, value) { selected = selected.filter(row => row[key] === value); return this; },
            gte(key, value) { selected = selected.filter(row => row[key] >= value); return this; },
            lt(key, value) { selected = selected.filter(row => row[key] < value); return this; },
            lte(key, value) { selected = selected.filter(row => row[key] <= value); return this; },
            order() { return this; },
            limit(value) { limit = value; return this; },
            then(resolve) {
              return resolve(fail ? { error: new Error("offline"), count: null, data: null } :
                { error: null, count: options?.head ? selected.length : null,
                  data: options?.head ? null : selected.slice(0, limit) });
            }
          };
        }
      };
    }
  };
}

test("counts all three statuses and all matches even when preview is capped", async () => {
  const row = (battle_date, confirmation_state) => ({ battle_date, confirmation_state });
  const rows = [
    ...Array.from({ length: 54 }, () => row("2026-12-04", "open")),
    row("2026-12-05", "pending"), row("2027-01-02", "confirmed"),
    row("2026-12-03", "open"), row("2027-01-03", "confirmed")
  ];
  const result = await loadBattleDashboard(fixture(rows), new Date("2026-12-05T03:00:00Z"));
  assert.equal(result.todayCount, 54);
  assert.equal(result.tomorrowCount, 1);
  assert.equal(result.windowCount, 56);
  assert.equal(result.upcoming.length, 50);
});

test("query failures are distinguishable from a successfully empty schedule", async () => {
  const now = new Date("2026-12-04T21:00:00Z");
  assert.deepEqual(await loadBattleDashboard(fixture([], true), now),
    { todayCount: null, tomorrowCount: null, windowCount: null, upcoming: null });
  assert.deepEqual(await loadBattleDashboard(fixture([]), now),
    { todayCount: 0, tomorrowCount: 0, windowCount: 0, upcoming: [] });
});
