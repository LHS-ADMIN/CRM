/** Battle state and change notices are independent, even for future matchups. */
export function battleStatusLabel(status:string):string {
  return status==="open"?"Open":status==="filled"?"Filled":status==="confirmed"?"Confirmed":status;
}

export function hasUpcomingBattleAlert(alertReason:string|null|undefined,upcoming:boolean):boolean {
  return Boolean(alertReason&&upcoming);
}
