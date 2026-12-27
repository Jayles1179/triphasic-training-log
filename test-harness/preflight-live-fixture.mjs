import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {mockJournalResponse} from "./mock-journal-response.mjs";
export async function checkPreflightLive(html, origin) {
  let remote={sessions:{},conditioning:{}};
  let releaseFirst, firstRequest=true;
  const hold=new Promise(resolve=>{releaseFirst=resolve;});
  const dom=new JSDOM(html,{url:origin+"/",resources:"usable",runScripts:"dangerously",pretendToBeVisual:true,beforeParse(window){
    window.CSS??={};window.CSS.escape??=value=>String(value).replace(/[^a-z0-9_-]/gi,char=>"\\"+char);
    window.Element.prototype.scrollIntoView??=()=>{};window.scrollTo=()=>{};window.structuredClone=structuredClone;
    window.fetch=async (path,init)=>{
      if(path!=="/api/journal")return new Response(null,{status:404});
      if(firstRequest) { firstRequest=false; await hold; }
      return mockJournalResponse(window,remote,init,patch=>{
        remote=window.mergeJournal(remote,patch);
        return remote;
      });
    };
  }});
  const {window}=dom,d=window.document;
  try {
    const until=Date.now()+12000;
    while(!d.querySelector("#start-workout")&&Date.now()<until) await new Promise(r=>setTimeout(r,25));
    assert.ok(d.querySelector("#start-workout"),"live workout waits for a journal response to render");
    assert.notEqual(d.querySelector("#journal-status")?.textContent,"Log synced");
    releaseFirst();
    while(d.querySelector("#journal-status")?.textContent!=="Log synced"&&Date.now()<until)await new Promise(r=>setTimeout(r,25));
    assert.equal(d.querySelector("#journal-status")?.textContent,"Log synced");
    const tap=selector=>{const btn=d.querySelector(selector);assert.ok(btn,selector);btn.click();};
    assert.equal(d.querySelector(".cga-about-prompt,.cga-checkin,#cga-preflight"),null);
    tap("#start-workout");
    const slider=d.querySelector("[data-preflight-slider]");
    assert.equal(slider.value,"6");
    assert.equal(d.querySelector("[data-preflight-zone]").textContent,"Steady");
    slider.value="3";slider.dispatchEvent(new window.Event("input",{bubbles:true}));
    assert.equal(d.querySelector("[data-preflight-zone]").textContent,"Manage");
    assert.equal(d.querySelector("[data-preflight-context]").hasAttribute("inert"),false);
    tap('[data-preflight-tag="Low Sleep"]');
    tap("[data-preflight-start]");
    assert.ok(d.querySelector(".set-card.up-next"));
    assert.match(d.querySelector("[data-preflight-dismiss]").textContent,/Manage · 3\/10 \(Low Sleep\)/);
    assert.equal(d.querySelector("#cga-preflight,.cga-checkin"),null);
    window.eval("state.day=1;render()");
    tap("#start-workout");tap("[data-preflight-skip]");
    assert.equal(d.querySelector("[data-preflight-dismiss]"),null);
    const skipped=JSON.parse(window.eval("JSON.stringify(currentRecord().preFlight)"));
    assert.equal(skipped.skipped,true);assert.equal(skipped.zone,null);assert.equal(skipped.readiness_score,null);
    window.eval("cgaPauseToggle()");
    tap("#start-workout");
    assert.equal(d.querySelector("#cga-preflight"),null);
    assert.equal(window.eval("currentRecord().preFlight.timestamp"),skipped.timestamp);
    await new Promise(resolve=>setTimeout(resolve,850));
    assert.equal(remote.sessions["0-1"]?.preFlight?.readiness_score,null);
    assert.equal(remote.sessions["0-1"]?.preFlight?.zone,null);
  }finally{releaseFirst();dom.window.close();}
}
