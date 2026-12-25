import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// The actual build embeds its Workers Assets map as a JSON literal. Read only
// the map (never evaluate the Worker) to bind deployed versions to this build.
export async function readBuiltAssets() {
  const bundle=await readFile(new URL('./production-source/dist/server/index.js',import.meta.url),'utf8');
  const prefix='const assets = ', end=bundle.indexOf(';\nconst assetEtags = ');
  assert.ok(bundle.startsWith(prefix)&&end>prefix.length,'Missing built asset inventory');
  const assets=JSON.parse(bundle.slice(prefix.length,end));
  assert.match(JSON.parse(assets['/version.json']).buildId,/^[0-9a-f]{16}$/,'Invalid local build ID');
  return assets;
}

function shellReferences(html) {
  const refs=new Map();
  for(const [,asset] of html.matchAll(/(?:src|href)="([a-z0-9.-]+\.(?:js|css)\?v=[^"]+)"/g)) {
    const [name]=asset.split('?');
    assert.ok(!refs.has(name),'Duplicate shell asset '+name);
    refs.set(name,asset);
  }
  return refs;
}
export function shellAssetPath(assets,name) {
  const path=shellReferences(assets['/']).get(name);
  assert.ok(path&&Object.hasOwn(assets,'/'+name),'Missing local versioned asset '+name);
  return path;
}
export function verifyShellVersions(html,assets) {
  const actual=shellReferences(html);
  const expected=shellReferences(assets['/']);
  assert.ok(expected.size>0,'No versioned shell assets in built inventory');
  for(const [name,path] of expected) {
    assert.ok(Object.hasOwn(assets,'/'+name),'Missing built shell asset '+name);
    assert.equal(actual.get(name),path,'Live shell does not load tested '+path);
  }
}
export function verifyBuildVersion(assets,version,sw) {
  const expected=JSON.parse(assets['/version.json']).buildId;
  assert.match(expected,/^[0-9a-f]{16}$/);
  assert.equal(JSON.parse(version).buildId,expected,'Served build ID differs from built artifact');
  assert.equal(sw,assets['/sw.js'],'Served service worker differs from built artifact');
  assert.ok(sw.includes(expected),'Service worker missing build ID');
}

// Catch actual first-call dependencies as well as missing export definitions;
// don't convert unrelated errors into ReferenceError or mask them.
function missingDependency(error,label) {
  if(error?.name==='ReferenceError') return new Error(label+': missing dependency: '+error.message,{cause:error});
  return error;
}
export function runAppSlice(source,startMarker,endMarker,context,exportNames=[]) {
  const start=source.indexOf(startMarker),end=source.indexOf(endMarker,start+startMarker.length);
  const label=startMarker;
  assert.ok(start>=0&&end>start,label+': missing app slice');
  try {
    const names=exportNames.join(',');
    const values=vm.runInContext(source.slice(start,end)+'\n;({'+names+'})',context,{filename:label});
    const result={};
    for(const name of exportNames) {
      assert.equal(typeof values[name],'function',label+': missing export '+name);
      result[name]=(...args)=>{
        try {
          const value=values[name](...args);
          return value?.then ? value.catch(error=>{throw missingDependency(error,label+' / '+name);}) : value;
        } catch(error) {throw missingDependency(error,label+' / '+name);}
      };
    }
    return result;
  } catch(error) {throw missingDependency(error,label);}
}

export function verifySettingsModal(app) {
  const ctx=vm.createContext({cgaFinishMenu:false,cgaSettingsOpen:true,cgaDensityHTML:()=>'',cgaRecoveryHTML:()=>'',restartDayHTML:()=>'<span data-reset-proof></span>'});
  const {cgaBarMenusHTML}=runAppSlice(app,'function cgaBarMenusHTML(record)','function cgaOpenSettingsModal(',ctx,['cgaBarMenusHTML']);
  const html=cgaBarMenusHTML({});
  const opening=html.match(/<dialog\b[^>]*>/)?.[0]??'';
  assert.match(opening,/\bid="cga-settings-modal"/);
  assert.match(opening,/\baria-modal="true"/);
  assert.match(opening,/\bclass="(?=[^"]*\bcga-modal\b)(?=[^"]*\bcga-settings-dialog\b)[^"]+"/);
  assert.match(html,/<div\b[^>]*class="(?=[^"]*\bcga-modal-body\b)(?=[^"]*\bcga-settings-menu\b)[^"]+"[^>]*role="group"[^>]*aria-label="Workout settings"[^>]*>/);
  const x=[...html.matchAll(/<button\b[^>]*>/g)].map(m=>m[0]).find(tag=>/\bcga-modal-x\b/.test(tag));
  assert.ok(x,'Workout settings missing persistent X');
  for(const pattern of [/\bdata-cga-settings-close\b/,/\bdata-cga-modal-close\b/,/\baria-label="Close workout settings"/]) assert.match(x,pattern);
  assert.match(html,/<div class="cga-modal-foot"><button[^>]*data-cga-settings-close[^>]*data-cga-modal-close[^>]*>Close settings<\/button>/);
  assert.match(html,/data-reset-proof/,'Reset must still live in settings');
  assert.match(app,/cgaModalOpen\(dialog, \{ returnFocus: gear, onDismiss: \(\) => cgaCloseSettingsModal\(true\) \}\)/);
  assert.match(app,/cgaModalClose\(dialog, \{ restoreFocus \}\)/);
}
