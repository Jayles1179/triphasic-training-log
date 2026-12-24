// Test-only #260 adjacent web request adapters. Opaque proofs are extracted
// from real served synthetic account pages; never generated or guessed.
import assert from "node:assert/strict";
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
export function accountProof(html,kind="meta") {
  const proof=kind==="form"
    ?html.match(/name="accountContext" value="([A-Za-z0-9_-]{43})"/)?.[1]
    :html.match(/<meta name="account-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
  assert.match(proof??"",TOKEN,"real rendered account proof");
  return proof;
}
export function secondaryFixture(send,origin) {
  const cached=new Map();
  async function proof(cookie) {
    if(cached.has(cookie))return cached.get(cookie);
    // The ordinary shell does not initialize tracker tables, preserving
    // cold-query-budget tests. A picker/no-program page can use the actual
    // connected screen instead; it renders the same account-scoped proof.
    const shell=await send("/",{headers:{Cookie:cookie}});
    const html=await shell.text();
    let value;
    if(/<meta name="account-context" content="[A-Za-z0-9_-]{43}">/.test(html))value=accountProof(html);
    else {
      const page=await send("/connected",{headers:{Cookie:cookie}});
      assert.equal(page.status,200,"connected proof page");
      value=accountProof(await page.text());
    }
    cached.set(cookie,value);return value;
  }
  async function formProof(cookie) {
    const page=await send("/connected",{headers:{Cookie:cookie}});
    assert.equal(page.status,200,"connected form proof page");
    return accountProof(await page.text(),"form");
  }
  function legitimate(headers) {
    const originHeader=headers.get("Origin"),ref=headers.get("Referer")??"";
    return !!headers.get("Cookie")&&!headers.has("Authorization")&&(!originHeader||originHeader===origin)&&!ref.includes("/control/preview/");
  }
  async function authorized(path,init={}) {
    const headers=new Headers(init.headers||{});
    if(legitimate(headers))headers.set("X-CGA-Account-Context",await proof(headers.get("Cookie")));
    return send(path,{...init,headers});
  }
  async function form(path,init={}) {
    const headers=new Headers(init.headers||{});
    if(!legitimate(headers))return send(path,init);
    const body=new URLSearchParams(init.body);
    body.set("accountContext",await formProof(headers.get("Cookie")));
    return send(path,{...init,headers,body});
  }
  return {proof,authorized,form};
}
