// Isolated in-process browser fixture transport. Never sends a network
// request: use the actual account context rendered in the supplied shell and
// a deterministic revision of the mocked snapshot (not a production token).
import {createHash} from "node:crypto";

const revisionFor=(context,remote)=>createHash("sha256")
  .update(context).update("\0").update(JSON.stringify(remote)).digest("base64url");

export function mockJournalResponse(window,remote,init,applyPatch) {
  const context=window.document.querySelector('meta[name="journal-context"]')?.content;
  const headers=new Headers(init?.headers ?? {});
  // Preserve older-shell fixture behavior until the #260 shell is live.
  // Context-bearing shells must prove the rendered identity and exact base.
  if(context && headers.get("X-CGA-Journal-Context")!==context)
    return Response.json({code:"JOURNAL_CONTEXT_CHANGED"},{status:409});
  if(init?.method==="PATCH") {
    if(context && headers.get("X-CGA-Journal-Revision")!==revisionFor(context,remote))
      return Response.json({code:"JOURNAL_REVISION_CHANGED"},{status:409});
    remote=applyPatch(JSON.parse(init.body));
  }
  return Response.json(remote,context?{headers:{"X-CGA-Journal-Revision":revisionFor(context,remote)}}:{});
}
