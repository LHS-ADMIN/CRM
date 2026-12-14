const assert=require("node:assert/strict");
const test=require("node:test");
const { battleStatusLabel, hasUpcomingBattleAlert, formatBattleHandles }=require("../lib/battle-view-status.ts");

test("battle status is never replaced by a time-change alert",()=>{
  assert.equal(battleStatusLabel("filled"),"Filled");
  assert.equal(hasUpcomingBattleAlert("Time changed: 7:00 PM → 7:15 PM ET",true),true);
});

test("all business statuses remain independent of notifications",()=>{
  for(const [state,label] of [["open","Open"],["filled","Filled"],["confirmed","Confirmed"]]){
    assert.equal(battleStatusLabel(state),label);
    assert.equal(hasUpcomingBattleAlert("Opponent changed",true),true);
  }
});

test("past and absent changes do not produce an active change alert",()=>{
  assert.equal(hasUpcomingBattleAlert("Time changed",false),false);
  assert.equal(hasUpcomingBattleAlert(null,true),false);
  assert.equal(hasUpcomingBattleAlert("",true),false);
});

test("unexpected states remain visible without being mislabeled Alert",()=>{
  assert.equal(battleStatusLabel("cancelled"),"cancelled");
});

test("one-on-one and 2v2 matches format every participant",()=>{
  assert.equal(formatBattleHandles("real_kevin_stanley"),"@real_kevin_stanley");
  assert.equal(formatBattleHandles("Ksosweet & Torsha969906"),"@Ksosweet & @Torsha969906");
  assert.equal(formatBattleHandles("@Billb468&@Bmwr2020"),"@Billb468 & @Bmwr2020");
  assert.equal(formatBattleHandles(null),"");
});
