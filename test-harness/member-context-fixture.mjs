// Test-only adapter for #260: use the real served synthetic page and journal
// response, never mint or guess context/revision tokens. Negative requests
// that never receive a page proof remain unmodified and must still be denied.
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";

const CONTEXT="X-CGA-Journal-Context", REVISION="X-CGA-Journal-Revision";
const token=/^[A-Za-z0-9_-]{43}$/;
export function memberFixture(send, origin) {
  function cookieHeaders(cookie, init={}) {
    const headers=new Headers(init);
    if(cookie) headers.set("Cookie",cookie);
    return headers;
  }
  async function context(cookie) {
    const page=await send("/",{headers:cookieHeaders(cookie),redirect:"manual"});
    const html=await page.text();
    const match=html.match(/<meta name="journal-context" content="([^"]+)"/);
    if(!match)return null;
    assert.match(match[1],token,"served member context proof");
    return match[1];
  }
  async function journal(cookie,init={}) {
    const headers=cookieHeaders(cookie,init.headers);
    const proof=await context(cookie);
    if(proof) {
      headers.set(CONTEXT,proof);
      if((init.method??"GET")==="PATCH") {
        const before=await send("/api/journal",{headers:cookieHeaders(cookie,{[CONTEXT]:proof}),redirect:"manual"});
        assert.equal(before.status,200,"member journal read before synthetic edit");
        const revision=before.headers.get(REVISION);
        assert.match(revision??"",token,"server-issued exact journal revision");
        await before.text();
        headers.set(REVISION,revision);
      }
    }
    return send("/api/journal",{...init,headers,redirect:"manual"});
  }
  async function select(cookie,program) {
    const path="/programs?p="+encodeURIComponent(program);
    const response=await send(path,{headers:cookieHeaders(cookie),redirect:"manual"});
    // Invalid or unavailable programs still return the original denial.
    if(response.status!==200)return response;
    const html=await response.text();
    const dom=new JSDOM(html,{url:origin+path});
    try{
      const form=dom.window.document.querySelector('form[method="post"][action="/programs"]');
      assert.ok(form,"rendered confirmation form");
      const action=new URL(form.action);
      assert.equal(action.origin,origin);
      const fields=new dom.window.FormData(form);
      assert.equal(fields.get("p"),program);
      assert.match(String(fields.get("context")??""),token);
      return await send(action.pathname+action.search,{method:"POST",headers:cookieHeaders(cookie,{
        "Content-Type":"application/x-www-form-urlencoded",Origin:origin}),body:new URLSearchParams(fields),redirect:"manual"});
    }finally{dom.window.close();}
  }
  return {context,journal,select};
}
