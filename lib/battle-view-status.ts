/** Battle state and change notices are independent, even for future matchups. */
export function battleStatusLabel(status:string):string {
  return status==="open"?"Open":status==="filled"?"Filled":status==="confirmed"?"Confirmed":status;
}

export function hasUpcomingBattleAlert(alertReason:string|null|undefined,upcoming:boolean):boolean {
  return Boolean(alertReason&&upcoming);
}

/** Render one or two creator usernames without dropping the @ on the second handle. */
export function formatBattleHandles(value:string|null|undefined):string {
  return String(value||"").split(/\s*&\s*/).map(handle=>handle.trim().replace(/^@/,"")).filter(Boolean).map(handle=>"@"+handle).join(" & ");
}
