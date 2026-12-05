import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export function battleDashboardDates(now: Date) {
  const eastern = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const part = (type: string) => eastern.find(value => value.type === type)?.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const addDays = (days: number) => {
    const date = new Date(today + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  return { today, tomorrow: addDays(1), endExclusive: addDays(30) };
}

export async function loadBattleDashboard(db: SupabaseClient<Database>, now: Date) {
  const { today, tomorrow, endExclusive } = battleDashboardDates(now);
  const count = () => db.from("unified_battles").select("record_key", { count: "exact", head: true });
  const [todayResult, tomorrowResult, windowResult, upcoming] = await Promise.all([
    count().eq("battle_date", today),
    count().eq("battle_date", tomorrow),
    count().gte("battle_date", today).lt("battle_date", endExclusive),
    db.from("unified_battles")
      .select("record_key,creator_handle,battle_date,time_et,opponent_handle,confirmation_state")
      .gte("battle_date", today).lte("battle_date", tomorrow)
      .order("battle_date").order("time_et").order("record_key").limit(50)
  ]);
  return {
    todayCount: todayResult.error ? null : todayResult.count,
    tomorrowCount: tomorrowResult.error ? null : tomorrowResult.count,
    windowCount: windowResult.error ? null : windowResult.count,
    upcoming: upcoming.error ? null : upcoming.data
  };
}
