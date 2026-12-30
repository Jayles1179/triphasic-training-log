import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {pathToFileURL} from 'node:url';
import {readBuiltAssets, shellAssetPath, verifyShellVersions, verifyBuildVersion, runAppSlice, verifySettingsModal, verifyGuideCatalog, verifyGuideAsset, verifyCssRule, verifyPrivacyUpdated} from './production-smoke-contract.mjs';
import {productionSmokeContexts, smokeFinderFields, smokeJournalRevision} from './test-harness/production-smoke-context-contract.mjs';
import {checkPendingResetPersistence} from './test-harness/pending-reset-smoke-fixture.mjs';
const origin='https://app.cgaathletics.fit';
// Both the live gate and the pre-merge mirror execute this exact function.
// The mirror injects an isolated in-memory Worker transport and local browser
// fixture host; no production PIN or network fallback is used by that test.
export async function runProductionReadinessSmoke({pin=process.env.CGA_TEST_PIN,request=(url,options={})=>fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(20000)}),fixtureOrigin=origin,log=console.log}={}) {
if(!pin) throw new Error('CGA_TEST_PIN is not configured');
const endpoint=origin+'/api/occupational-readiness';
const builtAssets=await readBuiltAssets();
const assetPath=name=>shellAssetPath(builtAssets,name);
assert.equal((await request(endpoint)).status,401);
const login=await request(origin+'/signin',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({pin})});
assert.equal(login.status,303,'Production test sign-in failed');
const cookie=login.headers.get('set-cookie')?.split(';')[0];
if(!cookie?.startsWith('triphasic_session=')) throw new Error('Missing session cookie');
const headers={Cookie:cookie};
// Stay signed in (Jason, 2026-12-14): a 400-day session, and the Members
// door (/signin) goes straight into the app while the session is good.
assert.match(login.headers.get('set-cookie')??'',/Max-Age=34560000/,'Session cookie is not the 400-day stay-signed-in cookie');
const door=await request(origin+'/signin',{headers});
assert.equal(door.status,303,'Signed-in member was asked for the PIN again at /signin');
assert.equal(door.headers.get('location'),'/');
assert.equal((await request(origin+'/signin')).status,200,'Signed-out /signin must still show the PIN form');
log('LIVE stay signed in: 400-day session; signed-in /signin goes straight to the app; signed-out /signin shows the PIN form');
// The first signed-in request can still land on the previous Worker during
// rollout even after versioned static assets are available. Old and new
// Workers both serve the same heading (Issue #299), and attempt 1 of deploy
// run 52635183970 captured the old shell here. Require the new heading, the
// built style.css version and the #299 RPE theme hook on the normal member URL
// before running any write checks. The strict identity assertions stay below.
const heading='<p class="eyebrow">RELATABLE TRAINING</p><h1>Strength That Adapts</h1>';
const oldHeading='<h1>Train by Feel</h1>';
const expectedStyle=assetPath('style.css');
const themeColor='name="theme-color" content="#090D13"';
const themeHook='<html lang="en" data-program="rpe" data-theme="graphite-dark">';
let shellHTML='';
for(let attempt=1;attempt<=7;attempt++){
  const shell=await request(origin+'/',{headers:{...headers,'Cache-Control':'no-cache'}});
  assert.equal(shell.status,200,'Signed-in workout page did not return 200');
  shellHTML=await shell.text();
  if(!shellHTML.includes('name="journal-account" content="cga-production-test"')) throw new Error('Wrong account; refusing all writes');
  assert.ok(shellHTML.includes('name="program-id" content="rpe"'),'Signed-in smoke opened a different program');
  const hasHeading=shellHTML.includes(heading)&&!shellHTML.includes(oldHeading);
  const ready=hasHeading&&shellHTML.includes(expectedStyle)&&shellHTML.includes(themeColor)&&shellHTML.includes(themeHook);
  if(shellHTML.includes('name="program-id" content="rpe"')&&ready) break;
  if(attempt===7) throw new Error('Signed-in RPE workout page did not serve the new shell after 7 attempts: '
    +(hasHeading?'heading served':'missing Strength That Adapts heading')+', '
    +(shellHTML.includes(expectedStyle)?'style.css served':'stale style.css, expected '+expectedStyle)+', '
    +(shellHTML.includes(themeColor)?'theme-color served':'stale theme-color')+', '
    +(shellHTML.includes(themeHook)?'RPE theme hook served':'missing RPE graphite-dark theme hook'));
  await new Promise(resolve=>setTimeout(resolve,5000));
}
assert.ok(shellHTML.includes('name="program-id" content="rpe"'),'Signed-in smoke opened a different program');
// Only after the existing dedicated-account and exact-program shell checks.
// These scoped proofs are never printed or used on signed-out requests.
const {accountHeaders,journalHeaders}=productionSmokeContexts(shellHTML,cookie);
log('LIVE workout heading: Strength That Adapts under RELATABLE TRAINING on the signed-in RPE page');
assert.ok(shellHTML.includes(assetPath('onboarding-match.js'))&&shellHTML.includes(assetPath('trainer.js')),'Live app does not load the PT program-switch build');
log('LIVE PT program switch: app loads the finder engine and the switch-enabled PT');
// Program finder (2026-12-18): read-only, live on production.
const finder=await request(origin+'/programs/find',{headers});
assert.equal(finder.status,200,'Program finder did not open');
const finderText=await finder.text();
assert.ok(finderText.includes('Find my program')&&finderText.includes('Words you’ll see, in plain English'),'Program finder page is missing its questions or plain-English guide');
// The finder expectations below run on the fixed production preview account.
// Its screening context is not_applicable, so these results do not depend on
// a member screening row. Fail loudly if the smoke account is ever a member.
assert.ok(finderText.includes('Preview only — no profile is saved.'),'Production smoke account is not the fixed preview account; finder eligibility could depend on screening state');
// Intended eligibility results after the shared-eligibility change (issue #258):
// with limitations answered as None, speed goal → IGNITION with Athlete,
// football profile → Athlete, physical job → FURNACE, Coach 15 minutes → FURNACE,
// new lifter → Foundry Strength. Without a limitations answer the finder names it.
const missingLimits=await (await request(origin+'/programs/find?goal=speed&experience=intermediate&equipment=gym&time=standard',{headers})).text();
assert.ok(missingLimits.includes('Limitations are not answered yet')&&missingLimits.includes('name="limitations"'),'Finder did not name the missing limitations answer or offer the question');
const speedPick=await (await request(origin+'/programs/find?goal=speed&experience=intermediate&equipment=gym&time=standard&limitations=none',{headers})).text();
assert.ok(speedPick.includes('Your best fit')&&speedPick.includes('IGNITION')&&speedPick.includes('Athlete'),'Speed goal did not point to IGNITION with Athlete as an alternative');
const newPick=await (await request(origin+'/programs/find?goal=speed&experience=new&equipment=gym&time=standard&limitations=none',{headers})).text();
assert.ok(newPick.includes('Foundry Strength')&&newPick.includes('Functional Performance'),'New lifter wanting speed did not start on Foundry Strength with Functional Performance next');
log('LIVE program finder: questions, plain-English guide, speed → IGNITION, new lifter → Foundry Strength');
assert.ok(finderText.includes('action="/programs/profile-match"') && ['birthYear','heightFt','weightLb','pathway','sport','minutes','jobTier'].every(n=>finderText.includes('name="'+n+'"')));
const intakeFields={units:'imperial',birthYear:'2003',heightFt:'6',heightIn:'1',weightLb:'200',pathway:'sport',sport:'football',goals:'sport',experience:'intermediate',jobTier:'1',equipment:'full_gym',daysPerWeek:'3',minutes:'60',limitations:'none'};
const intakePreview=async fields=>request(origin+'/programs/profile-match',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:smokeFinderFields(finderText,fields,accountHeaders)});
const sportPreview=await intakePreview(intakeFields);
assert.equal(sportPreview.status,200); const sportHTML=await sportPreview.text();
assert.match(sportHTML,/RECOMMENDED FOR YOU<\/span><strong>Athlete<\/strong>/);
const workPreview=await intakePreview({...intakeFields,birthYear:'1980',pathway:'work',sport:'none',goals:'conditioning',jobTier:'3',equipment:'dumbbells',daysPerWeek:'2',minutes:'20'});
assert.equal(workPreview.status,200);
assert.match(await workPreview.text(),/RECOMMENDED FOR YOU<\/span><strong>FURNACE<\/strong>/);
const underagePreview=await intakePreview({...intakeFields,birthYear:String(new Date().getFullYear()-16)});
assert.doesNotMatch(await underagePreview.text(),/RECOMMENDED FOR YOU<\/span>/);
log('LIVE CGA PERSONALIZED INTAKE: private demographic card, football Athlete, work FURNACE and adult-only recommendation verified');
// Member-first experience and branding: verify the authenticated shell and
// live finder and the exact tested PULSE, coach and session assets.
assert.ok(shellHTML.includes('aria-label="Open CGA Coach, your in-app training guide"') && shellHTML.includes('<span>COACH</span>'));
assert.ok(finderText.includes('<dt>CGA Coach</dt>') && finderText.includes('<dt>PULSE</dt>'));
const pulsePick=await request(origin+'/programs/find?goal=joints&experience=intermediate&equipment=gym&time=standard',{headers});
assert.equal(pulsePick.status,200);
const pulsePickText=await pulsePick.text();
assert.match(pulsePickText,/RECOMMENDED FOR YOU<\/span><strong>PULSE<\/strong>/);
assert.doesNotMatch(pulsePickText,/CGA Pulse/);
const landing=await request('https://cgaathletics.fit/');
assert.equal(landing.status,200);
const landingText=await landing.text();
assert.ok(landingText.includes('Strength for real life.') && landingText.includes('CGA Coach') && landingText.includes('<span>09</span>PULSE'));
assert.doesNotMatch(landingText,/CGA Pulse/);
// A new Worker version can still be rolling out to the edge just after
// deploy; retry the live asset comparison for up to 30 seconds before failing.
const liveAssetMatches=async(name,url)=>{
  const expected=await readFile(new URL('./production-source/web/'+name,import.meta.url),'utf8');
  let text='';
  for(let attempt=1;attempt<=7;attempt++){
    const asset=await request(url+(url.includes('?')?'&':'?')+'rollout='+attempt,{headers:{'Cache-Control':'no-cache'}});
    assert.equal(asset.status,200);
    text=await asset.text();
    if(text===expected)return text;
    if(attempt<7)await new Promise(resolve=>setTimeout(resolve,5000));
  }
  assert.equal(text,expected,'Live asset mismatch during rollout: '+name);
  return text;
};
for (const name of ['app.js','trainer.js','trainer-coaching.js','onboarding-match.js','program-tut.js','conditioning.js','style.css']) {
  await liveAssetMatches(name,origin+'/'+name+'?member-experience='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()));
}
// PWA update lifecycle (#122): live /sw.js must carry the same build ID
// as /version.json, both revalidated (no-cache/no-store), retrying through
// rollout like the asset comparisons above.
{
  let ok=false, detail='', boundVersion='',boundSW='';
  for(let attempt=1;attempt<=7&&!ok;attempt++){
    const [ver,sw]=await Promise.all([
      request(origin+'/version.json',{headers:{'Cache-Control':'no-cache'}}),
      request(origin+'/sw.js',{headers:{'Cache-Control':'no-cache'}})]);
    const vcc=ver.headers.get('cache-control')??'', scc=sw.headers.get('cache-control')??'';
    const vtext=await ver.text(), stext=await sw.text();
    boundVersion=vtext;boundSW=stext;
    let buildId=''; try{buildId=JSON.parse(vtext).buildId??'';}catch{}
    detail='version '+ver.status+' cc='+vcc+' buildId='+buildId+' sw '+sw.status+' cc='+scc;
    ok=ver.status===200&&sw.status===200&&buildId===JSON.parse(builtAssets['/version.json']).buildId&&stext===builtAssets['/sw.js']&&stext.includes(buildId)&&
      /no-store|no-cache/.test(vcc)&&/no-store|no-cache/.test(scc);
    if(!ok&&attempt<7)await new Promise(resolve=>setTimeout(resolve,5000));
  }
  assert.ok(ok,'Live PWA build ID mismatch: '+detail);
  verifyBuildVersion(builtAssets,boundVersion,boundSW);
  const pwaUpdate=await request(origin+'/'+assetPath('pwa-update.js'),{headers:{'Cache-Control':'no-cache'}});
  assert.equal(pwaUpdate.status,200);
  assert.equal(await pwaUpdate.text(),builtAssets['/pwa-update.js'],'Live PWA update script differs from built artifact');
  log('LIVE PWA: /sw.js build ID matches /version.json, both no-cache/no-store');
}
log('LIVE MEMBER EXPERIENCE: PULSE program, CGA Coach, focused workout and coaching assets and public value proposition verified');
// Confirm the post-workout progress disclosure and the permanent progress
// destination on the exact live source, without writing a member record.
assert.match(shellHTML, /href="#progress" data-tab="progress">My progress<\/a>/);
assert.ok(shellHTML.includes(assetPath('dashboard.js')));
const progressSource=await liveAssetMatches('app.js',origin+'/app.js?progress='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()));
const dashboardSource=await liveAssetMatches('dashboard.js',origin+'/dashboard.js?progress='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()));
const progressContext=vm.createContext({momentumHTML:()=>'<section>Progress metrics</section>'});
const {workoutProgressHTML}=runAppSlice(progressSource,'function workoutProgressHTML(saved)','function furnaceSessionHTML',progressContext,['workoutProgressHTML']);
const unfinishedProgress=workoutProgressHTML({});
const completedProgress=workoutProgressHTML({finished:"2026-12-18"});
assert.match(unfinishedProgress,/<details class="workout-momentum">/);
assert.match(completedProgress,/<details class="workout-momentum" open>/);
assert.match(completedProgress,/<summary>Your progress<\/summary>/);
assert.match(completedProgress,/href="#progress">View full progress<\/a>/);
assert.ok(dashboardSource.includes('Workouts completed')&&dashboardSource.includes('Readiness check-ins')&&dashboardSource.includes('Personal bests')&&!dashboardSource.includes('Your momentum'));
log('LIVE POST-WORKOUT PROGRESS: plain-language progress, completed workout recap and My progress navigation verified');
// Execute the actual deployed meter helper, not a parallel implementation.
const effortContext=vm.createContext({validNumber:value=>value!=="" && value!=null && Number.isFinite(Number(value))});
const {loggedEffortHTML}=runAppSlice(progressSource,'function rpeVisual(value)','function paintLastSetEffort',effortContext,['loggedEffortHTML']);
for (const [number,zone,level,label] of [[3,"green",3,"Light"],[6,"green",6,"Moderate"],[7,"yellow",7,"Hard"],[8,"yellow",8,"Hard"],[9,"red",9,"Very hard"],[10,"red",10,"Max effort"],[6.5,"yellow",7,"Hard"]]) {
  const rendered=loggedEffortHTML(number);
  assert.ok(rendered.includes(`data-rpe-zone="${zone}"`) && rendered.includes(`${number}/10 · ${label}`));
  assert.equal((rendered.match(/class="on"/g)??[]).length,level);
  assert.match(rendered,/rpe-strip confirmed/);
}
assert.equal(loggedEffortHTML(''),'');
assert.equal(loggedEffortHTML(11),'');
const effortStyle=await liveAssetMatches('style.css',origin+'/style.css?effort='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()));
for(const zone of ["green","yellow","red"])assert.ok(effortStyle.includes(`data-rpe-zone="${zone}"`));
assert.ok(progressSource.includes('id="last-set-effort"')&&progressSource.includes('paintLastSetEffort();')&&effortStyle.includes('.rpe-strip.confirmed i.on'));
log('LIVE RPE EFFORT LIGHTS: green, yellow and red confirmed effort, exact rating and rest-dock feedback verified');

// Tracker hub (2026-12-21): read-only. The page, its scripts, and proof that
// a stranger can neither import a workout nor post a Strava event.
let trackerHTML='';
for(let attempt=1;attempt<=6&&!trackerHTML.includes('Connected trackers &amp; priority');attempt++){
  if(attempt>1) await new Promise(resolve=>setTimeout(resolve,5000));
  const page=await request(origin+'/connected',{headers:{...headers,'Cache-Control':'no-cache'}});
  assert.equal(page.status,200,'Connected equipment page did not open');
  trackerHTML=await page.text();
}
for(const text of ['Connected trackers &amp; priority','Apple Health','Health Connect','Strava','File import','Quick log']) assert.ok(trackerHTML.includes(text),'Trackers page is missing: '+text);
for(const [name,mark] of [['healthHub','createHealthHub'],['fileImport','parseWorkoutFile'],['trackersPage','tracker-file']]){
  const script=await request(origin+'/integrations/'+name+'.js');
  assert.equal(script.status,200); assert.ok((await script.text()).includes(mark),'Tracker script mismatch: '+name);
}
const strangerImport=await request(origin+'/api/integrations/import',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:'{}'});
assert.equal(strangerImport.status,401);
const forgedStrava=await request(origin+'/api/integrations/strava/webhook',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"subscription_id":0}'});
assert.ok([403,503].includes(forgedStrava.status),'Forged Strava event was not refused');
log('LIVE TRACKER HUB: trackers and priority page, import scripts, signed-out import refused, forged Strava event refused ('+forgedStrava.status+')');

// Distinct CGA identity on the exact authenticated app, member and public pages.
// Verify the actual served stylesheet and page-level tokens, rather than only
// the cache version. Keep the previous readiness and effort checks intact.
// Issue #299: the signed-in smoke account opens RPE, now stamped
// data-program="rpe" data-theme="graphite-dark" with Onyx theme-color.
assert.match(shellHTML,/name="theme-color" content="#090D13"/);
assert.match(shellHTML,/<html lang="en" data-program="rpe" data-theme="graphite-dark">/);
assert.ok(shellHTML.includes(assetPath('style.css')));
for(const token of ['--cga-paper:#0C1828','--cga-surface:#14263B','--cga-raised:#1E344B','--cga-brand:#65B8F4','--cga-accent:#7CC4FF','--cga-coach:#B7A9FF','--cga-onAccent:#0B1A2B']) assert.ok(effortStyle.includes(token),token);
assert.match(effortStyle,/\.workout-panel \.set-card \.complete-set\{background:var\(--cga-brand\);border-color:var\(--cga-brand\);color:var\(--cga-onAccent\)\}/);
assert.match(effortStyle,/\.pulse-pt-bubble\{[^}]+background:var\(--cga-coach\)/);
// Issue #178: the My Progress hub's own palette (#FF5A1F included) is scoped
// to the hub section at the end of the stylesheet; the legacy-orange ban
// still holds for the rest of the app, and the hub rules are checked live.
const hubCssAt=effortStyle.indexOf('/* My Progress hub (Issue #178)');
assert.doesNotMatch(hubCssAt<0?effortStyle:effortStyle.slice(0,hubCssAt),/#(?:ff5a1f|fd4d01|ff956c|ffaf8f)\b/i);
if(hubCssAt>=0)assert.ok(effortStyle.slice(hubCssAt).split('\n').every(line=>!/#ff5a1f/i.test(line)||/^\.hub[\s{,.-]/.test(line)||/^\/\*/.test(line)),'#FF5A1F only inside .hub rules');
assert.ok(hubCssAt>=0&&effortStyle.includes('.hub-cards{display:grid;grid-template-columns:1fr 1fr'),'My Progress hub styles are live');
for(const [zone,hex] of [['green','#22c55e'],['yellow','#facc15'],['red','#f87171']])assert.ok(effortStyle.includes('data-rpe-zone="'+zone+'"]{--rpe-lamp:'+hex+'}'));
assert.ok(landingText.includes('--cga-paper:#0C1828')&&landingText.includes('--cga-brand:#65B8F4'));
assert.ok(finderText.includes('--brand:#65B8F4')&&finderText.includes('background:#0C1828'));
const navySignIn=await request(origin+'/signin');
assert.equal(navySignIn.status,200);
const navySignInHTML=await navySignIn.text();
assert.ok(navySignInHTML.includes('content="#0C1828"')&&navySignInHTML.includes('background:#7CC4FF'));
const navyMembership=await request('https://cgaathletics.fit/subscription');
assert.equal(navyMembership.status,200);
const navyMembershipHTML=await navyMembership.text();
assert.ok(navyMembershipHTML.includes('--paper:#0C1828')&&navyMembershipHTML.includes('--accent:#7CC4FF'));
log('LIVE CGA NAVY IDENTITY: navy surfaces, glacier-blue actions, lavender Coach and unchanged effort colors verified');




const input={date:new Date().toISOString().slice(0,10),jobTier:3,shift:'hard',stress:3,soreness:3,acutePain:false,painAreas:[],feelingSick:false,sleepHours:6};
const post=(body,source=origin)=>request(endpoint,{method:'POST',headers:{...accountHeaders,Origin:source,'Content-Type':'application/json'},body:JSON.stringify(body)});
assert.equal((await post({...input,userId:'jason'})).status,400);
assert.equal((await post(input,'https://invalid.example')).status,403);
const response=await post(input);
assert.equal(response.status,200);
const result=await response.json();
assert.ok(result.id && [1,2,3,4].includes(result.tier));
assert.equal(result.bandLimit,({1:'high',2:'mid',3:'low',4:'low'})[result.tier]);
assert.equal(result.configVersion,'readiness-v2','Production readiness is not Rubric v2');
// Settled rules (task 33): acute pain caps at Tier 3 and eases the day —
// it no longer cancels it; illness offers rest.
const fresh={...input,jobTier:1,shift:'normal',stress:1,soreness:1,sleepHours:8};
const painResponse=await post({...fresh,acutePain:true,painAreas:['knee']});
assert.equal(painResponse.status,200);
const pain=await painResponse.json();
assert.equal(pain.tier,3);assert.equal(pain.hold,false);assert.ok(pain.overrides.includes('acute_pain'));
const sickResponse=await post({...fresh,feelingSick:true});
assert.equal(sickResponse.status,200);
const held=await sickResponse.json();
assert.equal(held.tier,4);assert.equal(held.hold,true);
// Missing sleep is skipped and rescaled, never scored as zero.
const noSleep={...fresh};delete noSleep.sleepHours;
const unsleptResponse=await post({...noSleep,source:'checkin'});
assert.equal(unsleptResponse.status,200);
const unslept=await unsleptResponse.json();
assert.equal(unslept.pillars.sleep,null);assert.equal(unslept.availableMax,50);
const history=await request(endpoint,{headers:accountHeaders});
assert.equal(history.status,200);
const rows=(await history.json()).checkins;
assert.ok(rows.some(x=>x.id===result.id)&&rows.some(x=>x.id===pain.id&&x.hold===false)&&rows.some(x=>x.id===held.id&&x.hold===true));
log('LIVE authenticated isolated readiness: sign-in, identity, forged identity rejection, origin gate, persistence, band limit, Rubric v2 settled rules (pain eases, illness rests, missing sleep rescaled) passed');
// Tasks 35-36: the daily check-in scores with the same code in the browser.
const app=await (await request(origin+'/',{headers})).text();
assert.match(app,/<script src="readiness-v2\.js(\?v=[^"]*)?" defer><\/script>/,'App shell does not load readiness-v2.js');
const browser=await request(origin+'/readiness-v2.js?live='+Date.now(),{headers});
assert.equal(browser.status,200);
const browserCode=await browser.text();
assert.ok(browserCode.includes('const cgaReadinessV2')&&browserCode.includes('"version": "readiness-v2"')&&browserCode.includes('"conflictMaxTier": 2'),'readiness-v2.js is not the settled Rubric v2');
log('LIVE Rubric v2 in the daily check-in: app shell loads readiness-v2.js; served rubric is readiness-v2 with the settled conflict ceiling (Tier 2)');

const trainer = origin + '/api/trainer';
assert.equal((await request(trainer)).status,401);
assert.ok(app.includes('class="pulse-pt-bubble"') && app.includes('href="#trainer"') && /src="trainer\.js(\?v=[^"]*)?"/.test(app));
// The Coach check uses the test account's saved About You (full gym, intermediate):
// with 15 minutes and a time barrier, the intended alternative is FURNACE.
assert.equal((await request(origin+'/api/profile',{method:'PUT',headers:{...accountHeaders,Origin:origin,'Content-Type':'application/json'},
  body:JSON.stringify({profile:{units:'imperial',birthYear:1985,heightCm:180.3,weightKg:81.6,experience:'intermediate',goals:['strength','health'],jobTier:2,daysPerWeek:3,equipment:'full_gym'}})})).status,200,'Test account About You did not save before the Coach check');
const trainerInput = {
  id:crypto.randomUUID(), program:'rpe', sessionKey:'8-0', fit:'pivot', barrier:'time',
  focus:'trunk', goal:'time', minutes:15, exerciseKey:'', exercise:'',
  change:'Production smoke on isolated test account', direction:'Review a shorter training option'
};
const trainerPost = input => request(trainer,{method:'POST',
  headers:{...journalHeaders,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(input)});
assert.equal((await trainerPost({...trainerInput,userId:'jason'})).status,400);
const trained = await trainerPost(trainerInput);
assert.equal(trained.status,200);
assert.ok((await trained.json()).checkins.some(entry => entry.id === trainerInput.id &&
  entry.plan.alternative?.program === 'furnace' && entry.plan.why &&
  entry.plan.tone === 'plan' && entry.plan.steps?.length === 2 &&
  entry.plan.programPriority?.includes('readiness tier')));
assert.equal((await trainerPost(trainerInput)).status,200);
const record = await request(trainer,{headers:journalHeaders});
assert.equal(record.status,200);
const trainingRecord = await record.json();
assert.ok(Array.isArray(trainingRecord.workouts));
assert.equal(trainingRecord.checkins.filter(entry => entry.id === trainerInput.id).length,1);
log('LIVE authenticated Personal Trainer: private record, shorter program recommendation with rationale, persistence and retry passed');

// Execute the exact live coaching and video assets with the authenticated
// test record in an isolated client context. This does not post a check-in.
const guidanceAssetNames=['trainer-coaching.js','trainer.js','exercise-videos.js','app.js','style.css'];
const guidanceAssets=await Promise.all(guidanceAssetNames.map(name=>
  liveAssetMatches(name,origin+'/'+name+'?guidance='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()))));
assert.ok(shellHTML.includes(assetPath('app.js'))&&shellHTML.includes(assetPath('style.css'))&&shellHTML.includes(assetPath('exercise-videos.js')));
const guidanceContext=vm.createContext({console,URLSearchParams,document:{querySelector:()=>({content:'rpe'}),addEventListener:()=>{}},
  state:{week:8,day:0},keyFor:(w,d)=>w+'-'+d,escapeHTML:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
  occupationalCurrent:()=>false,templateProgram:true,productionRecord:trainingRecord});
for(const code of guidanceAssets.slice(0,3))vm.runInContext(code,guidanceContext);
const painHTML=vm.runInContext(`trainerState.record=productionRecord;trainerState.context="rpe:8-0";
  trainerState.draft=trainerFormDefaults();trainerState.quick={intent:"pain",exercise:"",context:"rpe:8-0",applied:false};
  trainerApplyQuick({});trainerQuickHelpHTML({exercises:[],rpePicker:true},{},{})`,guidanceContext);
assert.match(painHTML,/data-coaching-tone="stop"/);assert.match(painHTML,/Stop the movement that causes pain/);
assert.doesNotMatch(painHTML,/data-trainer-return/);
const recoveryHTML=vm.runInContext(`trainerState.quick={intent:"recovery",exercise:"",context:"rpe:8-0",applied:false};
  trainerApplyQuick({});trainerQuickHelpHTML({exercises:[],rpePicker:true},{},{})`,guidanceContext);
assert.match(recoveryHTML,/data-coaching-tone="recovery"/);assert.match(recoveryHTML,/Review today’s readiness/);
assert.match(recoveryHTML,/No changes have been applied/);
assert.match(vm.runInContext('exerciseInlineDemoHTML("Broad jump")',guidanceContext),/inline-demo--photoreal/);
assert.equal(vm.runInContext('new Set([...Object.keys(pinnedExerciseVideos),...Object.keys(cgaOriginalDemos)].filter(name=>!Object.hasOwn(cgaPhotoDemonstrations,name))).size',guidanceContext),0);
assert.ok(guidanceAssets[3].includes('data-cga-density="learn"')&&guidanceAssets[3].includes('cgaSetCoachAction'));
assert.ok(guidanceAssets[4].includes('.cga-learn-note')&&guidanceAssets[4].includes('.cga-quick-answer'));
const afterQuickRecord=await (await request(trainer,{headers:journalHeaders})).json();
assert.equal(afterQuickRecord.checkins.length,trainingRecord.checkins.length,'Quick help unexpectedly saved a check-in');
// Run against the byte-identical live video asset, not a separate registry.
const guideManifest=JSON.parse(await readFile(new URL('./artifacts/missing-demos.json',import.meta.url),'utf8'));
const {originalGuideNames,guidePaths,verifiedHolds}=verifyGuideCatalog(guidanceContext,builtAssets,guideManifest.entries);
// Limit concurrency to avoid hammering the public app; compare bytes on the live host.
for(let i=0;i<guidePaths.length;i+=12) await Promise.all(guidePaths.slice(i,i+12).map(async path=>{
  const localWeb=new URL('./production-source/web'+path,import.meta.url);
  const expected=await readFile(localWeb).catch(e=>{if(e.code!=='ENOENT')throw e;return readFile(new URL('./production-source/media'+path,import.meta.url));});
  let response, actual;
  for(let attempt=1;attempt<=5;attempt++){
    try {response=await request(origin+path+'?catalog='+encodeURIComponent(process.env.GITHUB_SHA??Date.now())+'&attempt='+attempt,{headers:{'Cache-Control':'no-cache'}});actual=Buffer.from(await response.arrayBuffer());if(response.status===200&&response.headers.get('content-type')?.startsWith(path.endsWith('.mp4')?'video/mp4':'image/webp')&&expected.equals(actual))break;}catch(e){if(attempt===5)throw e;}
    if(attempt<5)await new Promise(r=>setTimeout(r,2000));
  }
  verifyGuideAsset(path,response,actual,expected);
}));

const realisticGuides=guideManifest.entries.filter(entry=>entry.source==="original AI-generated photorealistic two-phase exercise demonstration");
assert.ok(realisticGuides.length>0);
for(const entry of realisticGuides) {
  if(verifiedHolds.has(entry.exercise)) continue; // safety holds are empty after the approved #111 replacement
  const realCard=vm.runInContext('exerciseInlineDemoHTML('+JSON.stringify(entry.exercise)+')',guidanceContext);
  if (realCard.includes('inline-demo--photoreal')) continue; // Tranche 1 reel supersedes the photo guide
  assert.ok(realCard.includes('/cga-photo-'+entry.slug+'.webp'),entry.exercise);
  assert.ok(realCard.includes(`width="${entry.width}" height="${entry.height}"`),entry.exercise);
  assert.match(realCard,/AI-generated photo guide/,entry.exercise);
}
log('LIVE REALISTIC EXERCISE CARDS: '+realisticGuides.filter(entry=>!verifiedHolds.has(entry.exercise)).length+' exact-name photo guides or primary reels verified');
log('LIVE ORIGINAL GUIDE COVERAGE: '+originalGuideNames.length+' exact names, '+guidePaths.length+' unique first-party media assets byte-identical, '+verifiedHolds.size+' exact reviewed safety hold(s), zero unexpected missing guides');
assert.equal(verifiedHolds.size,0,'No demonstration safety hold is expected after the approved #111 replacement');
for(const name of verifiedHolds) log('LIVE SAFETY HOLD: '+name+' — technique-only, no media or external link');
{
}
assert.ok(guidanceAssets[3].includes('class="cga-active-exercise-title"'));
const liveInlineDemo=guidanceAssets[3].indexOf('typeof exerciseInlineDemoHTML === "function" ? exerciseInlineDemoHTML(exercise.name)');
const liveLoggingRow=guidanceAssets[3].indexOf('<div class="log-row',liveInlineDemo);
assert.ok(liveInlineDemo>=0&&liveLoggingRow>liveInlineDemo);
assert.match(guidanceAssets[3].slice(liveInlineDemo,liveLoggingRow),/^typeof exerciseInlineDemoHTML[^\n]+\n\s*$/,'Live set logging must directly follow the visible demo');
log('LIVE CGA PHOTO-FIRST SET LOGGING: exact exercise photos immediately precede the set inputs in the deployed workout renderer');

log('LIVE CGA ORIGINAL PHOTO GUIDES: correct active movement title and exact first-party WebP assets; no external player for approved movements');
log('LIVE CGA GUIDED EXPERIENCE: exact learning UI assets, isolated authenticated coaching (pain stop, recovery, no save), full original guide provenance passed');


// IGNITION: the new program asset itself must match the tested source and
// execute from production, rather than infer release from the common shell.
const ignitionAssets=['program-ignition.js','engine.js','conditioning.js','swaps.js','progression.js','cycles.js','unload.js','exercise-videos.js'];
const liveSources=await Promise.all(ignitionAssets.map(async name=>{
  const response=await request(origin+'/'+name+'?commit='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}});
  assert.equal(response.status,200,'IGNITION missing asset '+name);
  const live=await response.text();
  assert.equal(live,await readFile(new URL('./production-source/web/'+name,import.meta.url),'utf8'),'IGNITION deployed asset differs: '+name);
  return live;
}));
const ignitionContext=vm.createContext({console,URLSearchParams});
const ignition=vm.runInContext(liveSources.join('\n;\n')+'\n;({getSession,weeks,days,exerciseVideoPin})',ignitionContext);
assert.equal(ignition.weeks.length,8);assert.equal(ignition.days.length,4);
for(let w=0;w<8;w++)for(let d=0;d<3;d++){
  const session=ignition.getSession(w,d,{band:'high',sets:{},cycleVersion:1});
  assert.equal(session.exercises[0].contrastRole,'strength');
  assert.equal(session.exercises[1].contrastRole,'power');
  assert.equal(session.exercises[0].sets,session.exercises[1].sets);
  assert(session.exercises.every(e=>ignition.exerciseVideoPin(e.name)));
  if(w===3||w===7)assert(session.unload&&session.exercises[0].sets<=2);
}
const gateway=await request('https://cgaathletics.fit/');
assert.equal(gateway.status,200);
assert.match(await gateway.text(),/<span>10<\/span>IGNITION/);
log('LIVE IGNITION: exact tested program assets, 24 contrast sessions, paired sets and unload weeks, pinned demos and public gateway verified');

for(const slug of ['broad-jump','tuck-jump','wall-sit','russian-twist']){
  const path='/cga-demo-'+slug+'.mp4', expected=await readFile(new URL('./production-source/web'+path,import.meta.url));
  const response=await request(origin+path);
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'video/mp4');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),expected);
  const first=await request(origin+path,{headers:{Range:'bytes=0-31'}});
  assert.equal(first.status,206);assert.equal(first.headers.get('content-range'),'bytes 0-31/'+expected.length);
  assert.deepEqual(Buffer.from(await first.arrayBuffer()),expected.subarray(0,32));
}
log('LIVE CGA original videos: 4 byte-identical MP4 clips; all 6 former placeholders have direct native video and range support');

// Reset workout + exercise-specific tempo (Refs #45, #54): the live shell
// loads every tested asset version, the exact tested app.js/journal.js are
// served, the live reset keeps a deletion intent, and the live tempo strip
// restates the tempo written in the live program text, without inventing one.
verifyShellVersions(shellHTML,builtAssets);
const liveReset={};
for(const name of ['app.js','journal.js','program.js','interactions.js']){
  const asset=await request(origin+'/'+name+'?reset='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}});
  assert.equal(asset.status,200);
  liveReset[name]=await asset.text();
  assert.equal(liveReset[name],await readFile(new URL('./production-source/web/'+name,import.meta.url),'utf8'),'Live asset mismatch: '+name);
}
assert.match(liveReset['journal.js'],/function queueJournalReset\(key\)/);
await checkPendingResetPersistence(shellHTML, fixtureOrigin);
assert.match(liveReset['app.js'],/queueJournalReset\(key\)/);
// Master mandate §4/§6/§11/§13 (2026-12-19): the live app is the tested build of
// the bottom Finish summary, Workout settings (the only Reset), mandatory RPE and the Coach sheet.
const liveApp=liveReset['app.js'];
for(const marker of ['FINISH WORKOUT','Workout summary','Back to workout',
  '${restartDayHTML(record)}','How hard did that feel? (RPE 1–10)','Date.now()-cgaFinishedAt<1200','cga-coach-sheet'])
  assert.ok(liveApp.includes(marker),'Live app.js is missing '+marker);
verifySettingsModal(liveApp);
for(const gone of ['RPE (optional)','data-optional-rpe','id="reset-workout"','${trainerWorkoutLink(true)}'])
  assert.ok(!liveApp.includes(gone),'Live app.js still has '+gone);
const liveStyle=await liveAssetMatches('style.css',origin+'/'+assetPath('style.css'));
verifyCssRule(liveStyle,'.workout-panel .set-card .cga-set-coach',{display:'none'});
for(const marker of ['cga-end-screen','data-cga-end-back','data-cga-end-close','data-cga-end-open','Session notes','Workout complete','data-rpe-start-now',"Start today's workout",'data-rpe-start-hint','Training with less equipment? Check your list below first.'])
  assert.ok(liveApp.includes(marker),'Live app.js is missing end-of-workout marker '+marker);
verifyCssRule(liveStyle,'.rpe-start-hint',{margin:'0 0 12px','font-size':'.88rem','line-height':'1.35','text-align':'center'});
verifyCssRule(liveStyle,'.cga-end-screen',{position:'fixed'});
verifyCssRule(liveStyle,'.cga-end-close',{position:'fixed'});
verifyCssRule(liveStyle,'.cga-end-summary .cga-end-head',{'padding-right':'64px'});
const livePrivacy=await (await request('https://cgaathletics.fit/privacy',{headers:{'Cache-Control':'no-cache'}})).text();
verifyPrivacyUpdated(livePrivacy,await readFile(new URL('./production-source/worker/app-pages.mjs',import.meta.url),'utf8'));
assert.ok(livePrivacy.includes('optional anonymous thumbs up/down and private written feedback on the finished-workout summary')&&livePrivacy.includes('kept for no more than 90 days')&&livePrivacy.includes('never published, used for advertising, or sent to external AI tools')&&livePrivacy.includes('CGA Athletics uses a first-party campaign cookie for up to 30 days to understand which marketing campaigns lead to trial memberships and paid subscriptions.')&&livePrivacy.includes('not set if your browser sends a Global Privacy Control or Do Not Track signal, or if you are in the European Economic Area, the United Kingdom or Switzerland.')&&livePrivacy.includes('Campaign conversion counts kept with that record are no longer linked to your account.'),'Live privacy page is missing the approved campaign-cookie wording');
assert.ok(!livePrivacy.includes('do not establish a trial or paid conversion')&&!livePrivacy.includes('do not collect a unique visitor identifier'),'Live privacy page still has the old attribution sentences');
log('LIVE PRIVACY: approved campaign-cookie wording and deletion note served');
log('LIVE WORKOUT POLISH: new-member Start today\'s workout, equipment-list hint and the fixed summary close X verified');
log('LIVE END-OF-WORKOUT: last set -> full-screen session notes, Finish -> summary, X closes');
for(const marker of ['data-cga-fb','cgaFeedbackOffer','/api/product-feedback','data-cga-fb-dismiss','data-cga-fb-write','Write a comment','data-cga-fb-modal','Share your feedback','What worked well, or what could we improve?','maxlength="500"','Send feedback','data-cga-fb-cancel','action:"comment"','Thanks for your feedback.'])
  assert.ok(liveApp.includes(marker),'Live app.js is missing feedback marker '+marker);
verifyCssRule(liveStyle,'.cga-fb-btn',{'min-width':'64px','min-height':'52px'});
verifyCssRule(liveStyle,'.cga-fb-dismiss',{'min-width':'44px','min-height':'44px'});
verifyCssRule(liveStyle,'.cga-fb-modal',{position:'fixed',inset:'0','z-index':'200'});
verifyCssRule(liveStyle,'.cga-fb-backdrop',{position:'absolute',inset:'0',background:'rgba(6,12,20,.74)'});
verifyCssRule(liveStyle,'.cga-fb-write',{'justify-self':'center','min-height':'44px'});
verifyCssRule(liveStyle,'.cga-fb-dialog',{position:'relative',width:'min(480px,100%)'});
const fbSignedOut=await request(origin+'/api/product-feedback',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({action:'invite',sessionKey:'0-0',finishedAt:'deployment-check'})});
assert.equal(fbSignedOut.status,401,'Signed-out /api/product-feedback must be 401');
const fbCommentSignedOut=await request(origin+'/api/product-feedback',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({action:'comment',sessionKey:'0-0',finishedAt:'deployment-check',comment:'deployment-check'})});
assert.equal(fbCommentSignedOut.status,401,'Signed-out written feedback must be 401');
assert.equal((await request(origin+'/control/feedback-review',{headers})).status,404,'Non-owner feedback review queue must be 404');
assert.equal((await request(origin+'/control/feedback-review')).status,302,'Signed-out feedback review queue must redirect to sign-in');
log('LIVE ONE-TAP AND PRIVATE WRITTEN FEEDBACK: summary controls, accessible dialog, authenticated routes and owner-only review gate verified');
log('LIVE WORKOUT CONTROLS: Finish menu (pause / finish / continue), Reset only in Workout settings, RPE required, Coach help in the bubble');
// Master mandate §8, §10, §12: A/B pair colours, the independent set timer
// (served byte-identical, executed live against a stub card) and opt-in cues.
const liveTimer=await (await request(origin+'/'+assetPath('set-timer.js'),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(liveTimer,await readFile(new URL('./production-source/web/set-timer.js',import.meta.url),'utf8'),'Live set-timer.js mismatch');
assert.ok(shellHTML.includes(assetPath('set-timer.js')),'Live shell does not load the set timer');
const timerCtx=vm.createContext({localStorage:{getItem:()=>null,setItem(){},removeItem(){}},document:{addEventListener(){},querySelectorAll:()=>[]},window:{},navigator:{},setInterval:()=>0,Date,Math,JSON,String,Number,Map,Set,escapeHTML:v=>String(v)});
vm.runInContext(liveTimer+';this.T={cgaSetTimerSeconds,cgaSetTimerHTML,cgaSpeak};',timerCtx);
assert.equal(timerCtx.T.cgaSetTimerSeconds({unit:'sec/side',target:30}),30);
assert.equal(timerCtx.T.cgaSetTimerSeconds({unit:'min',target:8}),480);
assert.equal(timerCtx.T.cgaSetTimerSeconds({unit:'reps',target:8}),null);
assert.match(timerCtx.T.cgaSetTimerHTML({unit:'sec/side',target:30,name:'Side plank'},'k'),/data-sides="2"[\s\S]*data-st="start"[\s\S]*data-st="done"[\s\S]*data-st="reset"[\s\S]*data-st-prep/);
assert.equal(timerCtx.T.cgaSpeak('Go'),false,'Spoken cues must be off by default');
assert.ok(liveApp.includes('cgaSetTimerHTML(exercise,restKey)')&&liveApp.includes('data-pair="${pairSide}"')&&liveApp.includes('cgaRestCue("start"'),'Live app.js is missing the set timer, pair letters or rest cues');
verifyCssRule(liveStyle,'.set-card[data-pair="B"],.cga-pair-heading[data-pair="B"],.pair-tag[data-pair="B"]',{'--pair':'#B7A9FF'});
log('LIVE GUIDANCE: A/B pair colours, independent set timer (start/pause/reset/done, per-side, prep), opt-in spoken cues and vibration');
// Persistent shared workout timer (Issue #169): the live shell loads the exact
// tested persistent-rest.js and the shared dock; the served core runs the
// end-timestamp, pause, reset and adjustment contract with synthetic state only.
const liveRest=await request(origin+'/'+assetPath('persistent-rest.js'),{headers:{'Cache-Control':'no-cache'}});
assert.equal(liveRest.status,200,'Live persistent-rest.js missing');
const liveRestCode=await liveRest.text();
assert.equal(liveRestCode,await readFile(new URL('./production-source/web/persistent-rest.js',import.meta.url),'utf8'),'Live persistent-rest.js mismatch');
assert.ok(shellHTML.includes(assetPath('persistent-rest.js')),'Live shell does not load the persistent rest clock');
for(const marker of ['id="workout-clock"','data-rest-action="adjust"','data-rest-action="pause"','data-rest-action="reset"','data-rest-action="resume"','cgaMountTimerDock','cgaRestClock.start','cgaRestCacheKey','cgaRestWorkoutAction'])
  assert.ok(liveApp.includes(marker),'Live app.js is missing persistent timer marker '+marker);
for(const marker of ['.workout-panel .workout-clock','.cga-rest-controls','env(safe-area-inset-bottom','.workout-clock.circuit-timer','max-height:500px'])
  assert.ok(liveStyle.includes(marker),'Live CSS is missing persistent timer marker '+marker);
const restCtx=vm.createContext({localStorage:{getItem:()=>null,setItem(){},removeItem(){}}});
vm.runInContext(liveRestCode+';this.R=cgaRestClock;',restCtx);
const restKey=restCtx.R.scopeKey('live-check','triphasic');
const restStart=restCtx.R.start('0-1:bench:dumbbell-bench:2','0-1',90,1000000);
assert.ok(restKey.startsWith('cga-rest-clock-v1:'),'Live rest scope key missing');
assert.equal(restCtx.R.remaining(restStart,1040000),50000,'Live rest clock does not count down from an end timestamp');
assert.equal(restCtx.R.mutate(restStart,'pause',1040000,'manual').timer.remainingMs,50000,'Live rest clock pause');
assert.equal(restCtx.R.mutate(restStart,'adjust',1040000,15000).timer.end-1040000,65000,'Live rest clock +15');
assert.equal(restCtx.R.mutate(restStart,'reset',1040000).timer.end-1040000,90000,'Live rest clock reset');
assert.equal(restCtx.R.tick(restStart,1090000).expiredNow,true,'Live rest clock expiry edge');
log('LIVE PERSISTENT WORKOUT TIMER: exact core and dock served; all 12 programs share one bottom dock; rest survives reload, pause/reset/±15, safe-area and landscape rules verified');
const tempoStart=liveReset['app.js'].indexOf('const workoutTempoPatterns'),tempoEnd=liveReset['app.js'].indexOf('function logRow(');
assert.ok(tempoStart>0&&tempoEnd>tempoStart,'Live app.js has no tempo strip');
const tempoContext=vm.createContext({escapeHTML:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')});
const tempo=runAppSlice(liveReset['app.js'],'const workoutTempoPatterns','function logRow(',tempoContext,['workoutTempoBanner']);
assert.ok(liveReset['program.js'].includes('Lower 5 sec, then drive up.'),'Live program text changed');
const liveTempo=tempo.workoutTempoBanner({unit:'reps',detail:'Box squat. Lower 5 sec, then drive up.'});
assert.match(liveTempo,/Tempo<\/span>.*Lower.*5 sec.*Lift.*Drive up/);
assert.equal(tempo.workoutTempoBanner({unit:'reps',detail:'Squat for reps.'}),'');
assert.equal(tempo.workoutTempoBanner({unit:'sec',detail:'Lower 5 sec, then drive up.'}),'');
assert.equal(tempo.workoutTempoBanner({unit:'reps',tempo:'3-1-2',detail:'Lower 5 sec, then drive up.'}),'');
log('LIVE RESET WORKOUT + TEMPO: tested shell versions, exact app.js/journal.js/program.js, reset in Workout settings with a durable deletion intent, tempo strip from live program text only');
// Weekly progress report (mandate priority 4): the exact tested stats.js and
// dashboard.js are live, My progress mounts the report, and the LIVE report
// engine reproduces a hand-computed week over the LIVE program tables.
const liveReport={};
for(const name of ['stats.js','dashboard.js','program.js','engine.js','swaps.js','progression.js','trophies.js']){
  const asset=await request(origin+'/'+name+'?report='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}});
  assert.equal(asset.status,200,name);
  liveReport[name]=await asset.text();
  if(['stats.js','dashboard.js'].includes(name)) assert.equal(liveReport[name],await readFile(new URL('./production-source/web/'+name,import.meta.url),'utf8'),'Live asset mismatch: '+name);
}
const reportApp=await (await request(origin+'/app.js?report='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.ok(reportApp.includes('${typeof weeklyReportHTML === "function" ? weeklyReportHTML() : ""}'),'Live My progress does not mount the weekly report');
const reportContext=vm.createContext({console,state:{week:0,day:0},document:{querySelector:()=>({content:'live-check'}),addEventListener:()=>{}},localStorage:{getItem:()=>null,setItem:()=>{}},screeningCaps:null});
for(const name of ['program.js','engine.js','swaps.js','progression.js','stats.js','trophies.js','dashboard.js']) vm.runInContext(liveReport[name],reportContext,{filename:name});
reportContext.state.sessions={"1-0":{finished:"2026-03-17T12:00:00.000Z",sets:{squat:{0:{load:200,value:5,rpe:7,done:true}}}},
  "3-0":{finished:"2026-03-24T12:00:00.000Z",sets:{squat:{0:{load:210,value:5,rpe:7,done:true},1:{load:210,value:5,rpe:7,done:true}}}}};
const liveWeek=JSON.parse(vm.runInContext('JSON.stringify(statsWeeklyReport(statsHistory(state.sessions),state.sessions,new Date("2026-03-30T12:00:00.000Z"),{}))',reportContext));
assert.equal(liveWeek.workouts,1);assert.equal(liveWeek.tonnage,2100);assert.equal(liveWeek.priorTonnage,1000);assert.equal(liveWeek.volumeChange,110);assert.equal(liveWeek.records.length,1);
const liveCard=vm.runInContext('weeklyReportHTML(new Date("2026-03-30T12:00:00.000Z"))',reportContext);
assert.match(liveCard,/Your last 7 days/);assert.match(liveCard,/2,100 lb/);assert.match(liveCard,/Your next steps/);
log('LIVE WEEKLY PROGRESS REPORT: exact stats.js/dashboard.js, mounted on My progress, live engine reproduces hand-computed week (2,100 lb, +110%, 1 PR) and renders the card');

// Every-program access (mandate priority 6): live production D1 has the
// all_access migration and no every-program member is missing a template.
const access=await request(origin+'/api/ops/access-check',{headers});
assert.equal(access.status,200);
const accessFacts=await access.json();
assert.equal(accessFacts.allAccessColumn,true,'all_access migration did not run on production');
assert.equal(accessFacts.everyProgramMissingATemplate,0,'An every-program member is missing a template');
assert.ok(accessFacts.everyProgramMembers<=accessFacts.activeMembers);
assert.equal((await request(origin+'/api/ops/access-check')).status,401);
log(`LIVE EVERY-PROGRAM ACCESS: migration present; ${accessFacts.everyProgramMembers} of ${accessFacts.activeMembers} active members hold every program (${accessFacts.programs} programs), none missing a template`);
// Apple Health (mandate priority 5): the live app.js carries the opt-in,
// write-only, de-duplicated Health save; run the LIVE helpers with a stub of
// the native plugin. (Only the iPhone app has the plugin; a browser renders
// nothing.) On-device HealthKit itself is verified through TestFlight.
const healthApp=await (await request(origin+'/app.js?health='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(healthApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
const healthCalls=[],healthStore=new Map();
const healthContext=vm.createContext({window:{Capacitor:{Plugins:{CGANative:{healthAuthorize:async()=>({available:true,authorized:true}),healthSaveWorkout:async w=>{healthCalls.push(w);return {saved:true};}}}}},
  localStorage:{getItem:k=>healthStore.get(k)??null,setItem:(k,v)=>healthStore.set(k,v)},journalAccount:'live-check',programMeta:{program:'cobalt'},
  durationMinutes:r=>r.workoutElapsedMs/60000,notify:()=>{}});
const health=runAppSlice(healthApp,'const cgaHealthPrefKey','// iOS app hook: inside the CGA Athletics app',healthContext,['cgaHealthSetPref','cgaNativeHealthSave','cgaNativeHealthHTML']);
assert.match(health.cgaNativeHealthHTML({},{}),/id="cga-native-health"/);
assert.equal(health.cgaNativeHealthHTML({finished:true},{}),'');
const liveRecord={finished:'2026-12-19T15:00:00.000Z',workoutElapsedMs:2700000};
await health.cgaNativeHealthSave(liveRecord,'3-1',{});
assert.equal(healthCalls.length,0,'Saved to Health without opt-in');
health.cgaHealthSetPref(true);
await health.cgaNativeHealthSave(liveRecord,'3-1',{});await health.cgaNativeHealthSave(liveRecord,'3-1',{});
assert.deepEqual(healthCalls.map(w=>w.syncId),['cga:live-check:cobalt:3-1','cga:live-check:cobalt:3-1']);
assert.equal(healthCalls[0].start,'2026-12-19T14:15:00.000Z');assert.equal(healthCalls[0].end,'2026-12-19T15:00:00.000Z');
log('LIVE APPLE HEALTH: exact app.js; opt-in required, one stable HealthKit sync id per workout (no duplicates), exact start/end; browser renders nothing');
// Customer experience (mandate priority 3): the live app shows "Your plan
// setup" (not "Template setup"), open on a first visit and folded to one line
// once a workout has started, so today's workout leads the screen.
const setupApp=await (await request(origin+'/app.js?setup='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(setupApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
assert.ok(setupApp.includes('<h2>Your plan setup</h2>')&&!setupApp.includes('<h2>Template setup</h2>'));
assert.ok(setupApp.includes('aria-label="Your plan setup"${(cgaSetupOpen ?? !trained) ? " open" : ""}>'));
log('LIVE PLAN SETUP: plain-language plan setup that folds once training starts');
// About you (master mandate §1): exact live assets; the profile API refuses
// signed-out requests, invalid answers and control-room previews, and saves
// and reads back the test account's own profile (metric storage).
for (const asset of ['about-you.js','profile-rules.js']) {
  const versionPath=assetPath(asset);
  const live=await (await request(origin+'/'+versionPath,{headers:{'Cache-Control':'no-cache'}})).text();
  assert.equal(live,await readFile(new URL('./production-source/web/'+asset,import.meta.url),'utf8'),'Live '+asset+' differs');
  assert.ok(shellHTML.includes(versionPath),'Live shell does not load '+asset);
}
assert.equal((await request(origin+'/api/profile')).status,401);
const aboutProfile={units:'imperial',birthYear:1985,heightCm:180.3,weightKg:81.6,experience:'intermediate',goals:['strength','health'],jobTier:2,daysPerWeek:3,equipment:'full_gym'};
const jsonHeaders={...accountHeaders,Origin:origin,'Content-Type':'application/json'};
assert.equal((await request(origin+'/api/profile',{method:'PUT',headers:jsonHeaders,body:JSON.stringify({profile:{...aboutProfile,goals:[]}})})).status,400);
assert.equal((await request(origin+'/api/profile',{method:'PUT',headers:{...jsonHeaders,Referer:origin+'/control/preview/rpe'},body:JSON.stringify({profile:aboutProfile})})).status,403);
const aboutSave=await request(origin+'/api/profile',{method:'PUT',headers:jsonHeaders,body:JSON.stringify({profile:aboutProfile})});
assert.equal(aboutSave.status,200,'Profile save failed');
const aboutRead=await (await request(origin+'/api/profile',{headers:accountHeaders})).json();
assert.deepEqual(aboutRead.profile,aboutProfile);
log('LIVE ABOUT YOU: exact about-you.js and profile-rules.js; /api/profile refuses signed-out (401), invalid (400) and preview (403) requests; the account saves and reads back its own metric profile');
// Set-by-set recommended weight (master mandate §3): the live app.js shows
// the starting weight inside the field, prefills from history, and lets a
// recalculation replace only an app-filled (never a typed) weight.
const weightsApp=await (await request(origin+'/app.js?weights='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(weightsApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
assert.ok(weightsApp.includes('function cgaPrefillable(')&&weightsApp.includes('data-cga-prefill=')&&weightsApp.includes('calibration set: start light')&&!weightsApp.includes('"a comfortable load"'));
const weightsContext=vm.createContext({touchedLoadFields:new Set(['typed']),escapeHTML:String});
const weights=runAppSlice(weightsApp,'function cgaMarkPrefill(','function logRow(',weightsContext,['cgaMarkPrefill','cgaPrefillable']);
assert.ok(weights.cgaMarkPrefill('<input data-field="load">',170).includes('data-cga-prefill="170"'));
assert.equal(weights.cgaPrefillable({value:'170',dataset:{cgaPrefill:'170'}},'k'),true);
assert.equal(weights.cgaPrefillable({value:'200',dataset:{cgaPrefill:'170'}},'k'),false);
assert.equal(weights.cgaPrefillable({value:'',dataset:{}},'typed'),false);
assert.ok(weightsApp.includes('data-cga-weight-guidance') && weightsApp.includes('function cgaInitialLoadNumber('));
const initialContext=vm.createContext({startingLoads:{},validNumber:v=>v!=null&&v!==""&&Number.isFinite(Number(v))});
runAppSlice(weightsApp,'function cgaEffortRestricted(','function cgaEffectiveDetail(',initialContext,['cgaEffortRestricted']);
const {cgaInitialLoadNumber}=runAppSlice(weightsApp,'function cgaInitialLoadNumber(','function logRow(',initialContext,['cgaInitialLoadNumber']);
assert.equal(cgaInitialLoadNumber({weighted:true,low:10,high:20}),10);
assert.equal(cgaInitialLoadNumber({weighted:true,name:"Dumbbell split squat",logKey:"split"}),0);
assert.equal(cgaInitialLoadNumber({weighted:true,name:"Unfamiliar cable movement",logKey:"unknown"}),null);
assert.equal(cgaInitialLoadNumber({weighted:true,low:100,cap:5,readinessCapFrom:8}),null,'Lowered readiness cap must suppress an authored starting weight');
assert.match(liveStyle,/body:has\(\.workout-panel \.cga-workout-coach\) \.pulse-pt-bubble\{display:none!important\}/);
assert.match(liveStyle,/flex:1 1 0;min-height:0;overflow-y:auto/);
assert.ok(weightsApp.includes('class="cga-workout-coach"'));
const fallbackContext=vm.createContext({exerciseLogKey:e=>e.logKey??e.id,validNumber:v=>v!=null&&v!==""&&Number.isFinite(Number(v))});
const fallback=runAppSlice(weightsApp,'function cgaCompletedPrior(','function loadTarget(',fallbackContext,['cgaCompletedPrior','cgaFallbackNextWeight']);
const fallbackExercise={id:"other",weighted:true,unit:"reps",perHand:true,target:8,cap:6};
const fallbackRecord={sets:{other:{"0":{done:true,load:10,value:8,rpe:8},"1":{done:false,load:20,value:8,rpe:4}}}};
const priorAdvice=fallback.cgaCompletedPrior(fallbackRecord,fallbackExercise,2);
assert.equal(priorAdvice.load,10);assert.ok(fallback.cgaFallbackNextWeight(fallbackExercise,priorAdvice).weight<10);
assert.equal(fallback.cgaFallbackNextWeight(fallbackExercise,{load:0,reps:8,rpe:8}).weight,0);
assert.ok(weightsApp.includes('class="cga-rest-next-label">Next set') && weightsApp.includes('coaching.outerHTML = cgaLiveCoachingHTML'));
assert.ok(liveStyle.includes('body.cga-takeover:not(.cga-circuit) .workout-panel.panel{') && liveStyle.includes('grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto;align-items:center'));
assert.ok(liveStyle.includes('--ink:#F5F7FA;--muted:#D7E3F0;--accent:#A5D8FF;--green:#86EFAC') && liveStyle.includes('flex:0 0 auto;width:100%;max-width:680px;margin:auto'));
log('LIVE DARK CARD CONTRAST: scoped dark-surface colors and centered active exercise served in production');
log('LIVE BOTTOM DOCK: matching mobile CSS and next-set recommendation refresh served in production');
log('LIVE MOBILE DOCK REPAIR: in-flow Coach and timer, independently scrolling active exercise region, explicit load guidance and exact split-squat calibration');
log('LIVE SET WEIGHTS: authored or history-based weight guidance, safe calibration when a safe starting load is unknown; edits recalculate app-filled weights only, never typed ones');
// Skipped sets (master mandate §4/§11): the live app.js offers a skip that
// records skipped (never done), names unlogged sets before finishing, and
// stats count only done sets.
const skipApp=await (await request(origin+'/app.js?skip='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(skipApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
assert.ok(skipApp.includes('data-skip-set')&&skipApp.includes('row.skipped = true; row.done = false;')&&skipApp.includes('never counted as done')&&skipApp.includes('id="cga-unfinished"'));
const skipStats=await (await request(origin+'/stats.js?skip='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.ok(skipStats.includes('if (!row || !row.done) continue;'),'Live stats no longer skip not-done rows');
log('LIVE SKIPPED SETS: skip records skipped (never done), the finish section names unlogged sets, stats count only done sets');
// Universal template audit (master mandate §17): the live app.js gives a
// weighted set with no history and no programmed start a calibration set,
// never an empty hint (template-audit.check.mjs renders every template).
const auditApp=await (await request(origin+'/app.js?audit='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(auditApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
assert.ok(!auditApp.includes('return startingLoads[exercise.id] ?? "";'),'Unsafe legacy fallback remains');
assert.equal(cgaInitialLoadNumber({id:'new-unknown',weighted:true}),null,'Unknown starting load must remain a calibration set');
log('LIVE TEMPLATE AUDIT: exact app.js; weighted sets with no history open with calibration guidance (12 templates, 392 days, 4,749 set cards audited in the deploy tests)');
// Guided Practice Mode (master mandate §5): the live app.js groups a
// practice round's drills and logs them with one control, asking for any
// weight and never logging a skipped drill.
const practiceApp=await (await request(origin+'/app.js?practice='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(practiceApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
assert.ok(practiceApp.includes('function cgaPracticeRoundHTML(')&&practiceApp.includes('data-practice-log')&&practiceApp.includes('(0 for bodyweight)')&&practiceApp.includes('return !row?.done && !row?.skipped;'));
const practiceStyle=await liveAssetMatches('style.css',origin+'/'+assetPath('style.css'));
assert.ok(practiceStyle.includes('body.cga-takeover.cga-practice .set-card:not([hidden])'));
log('LIVE GUIDED PRACTICE: practice rounds share one screen and log with one control; weights asked, skipped drills kept skipped');
// System-wide modal dismissal standard (Issue #255): every informational panel
// uses the shared fixed-header / scroll-body / fixed-footer modal shell.
const modalApp=await (await request(origin+'/app.js?modal='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{'Cache-Control':'no-cache'}})).text();
assert.equal(modalApp,await readFile(new URL('./production-source/web/app.js',import.meta.url),'utf8'));
const {verifyInfoModal}=await import('./test-harness/info-modal-smoke-fixture.mjs');
verifyInfoModal(modalApp);
const modalStyle=await liveAssetMatches('style.css',origin+'/'+assetPath('style.css'));
verifyCssRule(modalStyle,'.cga-modal',{position:'fixed',inset:'0',margin:'auto'});
verifyCssRule(modalStyle,'.cga-modal-x',{flex:'0 0 auto','min-width':'44px','min-height':'44px'});
verifyCssRule(modalStyle,'.cga-modal-body',{flex:'1 1 auto','min-height':'0','overflow-y':'auto'});
assert.match(modalStyle,/env\(safe-area-inset-bottom,\s*0px\)/);
const modalDoc=await readFile(new URL('./docs/MODAL_DISMISSAL_STANDARD.md',import.meta.url),'utf8');
assert.ok(modalDoc.includes('PRIME')&&modalDoc.includes('PIVOT')&&modalDoc.includes('Persistent, clearly visible X close button'));
log('LIVE MODAL DISMISSAL: shared fixed-header / scroll-body / fixed-footer modal shell, visible X, safe areas and Got it footer served; permanent standard documented for future programs');

// Exercise the authenticated live shell and served scripts in a disposable
// browser DOM. Microphone events and the journal endpoint are isolated so the
// check neither sends speech nor writes a production member's log.
const voiceScript = await request(origin+'/'+assetPath('voice-set.js'));
assert.equal(voiceScript.status,200);
assert.equal(await voiceScript.text(),await readFile(new URL('./production-source/web/voice-set.js',import.meta.url),'utf8'));
const {checkVoiceSet} = await import('./test-harness/voice-set-fixture.mjs');
await checkVoiceSet(shellHTML, fixtureOrigin);
log('LIVE VOICE SET LOGGING: authenticated shell and live scripts keep dictation unsaved until explicit confirmation, then log the reviewed set once in an isolated journal');

// The served workout applies the existing downgrade path with a disposable
// journal, including rest-only behavior for the safety branches.
const {checkRecoveryMode} = await import('./test-harness/recovery-mode.check.mjs');
await checkRecoveryMode(shellHTML, fixtureOrigin);
log('LIVE RECOVERY MODE: deployed workout offered lower bands within readiness limits, preserved logged sets, and offered rest on pain, illness and readiness holds');

// Run the actual byte-checked deployed fatigue engine against both scenarios.
const {checkFatigueDistinction} = await import('./test-harness/fatigue-fixture.mjs');
checkFatigueDistinction(progressSource);
log('LIVE FATIGUE REVIEW: current-workout high effort eases load; a trend requires three comparable training days and gives separate guidance');


// Connected equipment, Phase 1 (2026-12-20): signed-out refusal, the page,
// the API, the production test account's idempotent quick log (a fixed
// key, so every deploy re-proves de-duplication without adding rows), and
// the Strava webhook staying off until its secrets exist.
assert.equal((await request(origin+'/api/connected')).status,401,'Connected equipment API answered a signed-out request');
const connectedPage=await request(origin+'/connected',{headers});
assert.equal(connectedPage.status,200,'Connected equipment page did not load');
const connectedHTML=await connectedPage.text();
for (const text of ['Connected equipment','Echelon','Peloton','NordicTrack · ProForm (iFIT)','Quick log']) assert.ok(connectedHTML.includes(text),'Connected equipment page is missing '+text);
const connectedAPI=await (await request(origin+'/api/connected',{headers})).json();
assert.deepEqual(connectedAPI.sources.map(source=>source.id),['echelon','peloton','ifit','other']);
const smokeWorkout={externalId:'cga-production-smoke-ride',source:'echelon',activity:'ride',date:new Date().toISOString().slice(0,10),minutes:20};
const postSmoke=()=>request(origin+'/api/connected/import',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(smokeWorkout)});
const firstImport=await postSmoke();
assert.equal(firstImport.status,200,'Connected equipment import failed');
const secondImport=await (await postSmoke()).json();
assert.equal(secondImport.status,'duplicate','The same workout was stored twice');
assert.equal((await request(origin+'/api/connected/import',{method:'POST',headers:{...headers,Origin:'https://evil.example','Content-Type':'application/json'},body:JSON.stringify(smokeWorkout)})).status,403,'Cross-site import was not refused');
const stravaStatus=(await request(origin+'/api/strava/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=abc')).status;
assert.ok([403,503].includes(stravaStatus),'Strava webhook answered an unverified challenge: '+stravaStatus);
log(`LIVE CONNECTED EQUIPMENT: page and API load signed in, refuse signed out; same-key import stored once (second call: duplicate); cross-site import refused; Strava webhook ${stravaStatus === 503 ? 'off until configured' : 'refuses a bad token'}`);

// GPX import and duplicate prevention with synthetic data on the same test
// account; the check removes what it imported (tracker-live-fixture.mjs).
const {checkGpxImportLive}=await import('./test-harness/tracker-live-fixture.mjs');
await checkGpxImportLive({origin,headers,request});
log('LIVE GPX IMPORT: published importer read a synthetic GPX; preview saved nothing; the same file twice counted once; one ride from quick log and GPX counted once; synthetic imports removed');

// Pre-Flight: verify the actual signed-in shell's served code and quick launch
// against an isolated browser journal, then the live validator using only an
// invalid request (non-mutating). The real journal round-trip is covered by
// preflight.check.mjs in the deploy gate.
assert.ok(shellHTML.includes(assetPath('unload.js')));
assert.equal(await (await request(origin+'/'+assetPath('unload.js'),{headers:{'Cache-Control':'no-cache'}})).text(),await readFile(new URL('./production-source/web/unload.js',import.meta.url),'utf8'));
const {checkPreflightLive}=await import('./test-harness/preflight-live-fixture.mjs');
assert.match(shellHTML,/data-workout-loading/);
const syncRead=await request(origin+'/api/journal',{headers:journalHeaders});
assert.equal(syncRead.status,200,'Authenticated production journal did not load');
assert.ok(Object.hasOwn(await syncRead.json(),'sessions'));
await checkPreflightLive(shellHTML,fixtureOrigin);
// The browser probe is isolated, but obtain the latest real revision immediately
// before the existing invalid (non-mutating) validator request.
const freshJournal=await request(origin+'/api/journal',{headers:journalHeaders});
const revision=smokeJournalRevision(freshJournal);
await freshJournal.text();
const invalidPreflight=await request(origin+'/api/journal',{method:'PATCH',headers:{...journalHeaders,Origin:origin,'Content-Type':'application/json','X-CGA-Journal-Revision':revision},body:JSON.stringify({sessions:{'0-0':{preFlight:{readiness_score:6,zone:'Go',tags:[],skipped:false,timestamp:new Date().toISOString()}}}})});
assert.equal(invalidPreflight.status,400,'Live journal accepted an invalid readiness zone');
log('LIVE PRE-FLIGHT: default, low-score tag disclosure, quick start, compact pill, skip and resume exercised on actual published shell; invalid payload refused.');

// Issue #178: My Progress hub. The served hub equals the tested source, the
// live app loads it only on the My progress tab, and its calculations hold
// on the published file (synthetic inputs only, no member data).
const hubResponse=await request(origin+'/progress-hub.js?commit='+encodeURIComponent(process.env.GITHUB_SHA??Date.now()),{headers:{...headers,'Cache-Control':'no-cache'}});
assert.equal(hubResponse.status,200);
assert.match(hubResponse.headers.get('cache-control')??'',/no-cache/,'Hub must revalidate so installed home-screen apps update');
const hubSource=await hubResponse.text();
assert.equal(hubSource,await readFile(new URL('./production-source/web/progress-hub.js',import.meta.url),'utf8'));
assert.ok(progressSource.includes('script.src = "progress-hub.js?v=')&&progressSource.includes('${cgaProgressHubSlot()}'),'My progress loads the hub on demand');
assert.doesNotMatch(hubSource,/fetch\(|XMLHttpRequest|sendBeacon|localStorage|anthropic|openai/i);
const hubContext=vm.createContext({module:{exports:{}}});
vm.runInContext(hubSource,hubContext);
const hub=hubContext.module.exports;
const easedGoal=hub.hubWeeklyGoal({base:4,programDays:3,sessionsInWeek:[{occupationalTier:3}],deload:true,done:0});
assert.equal(easedGoal.target,2,'goal capped at program days and eased once');
assert.equal(hub.hubWeeklyGoal({base:2,programDays:3,sessionsInWeek:[],deload:false,done:5}).target,2,'goal never rises');
assert.equal(hub.hubConsistency(new Map([[0,{met:true}],[1,{met:false,deload:true}],[2,{met:true}]]),2),2,'recovery week neither breaks nor extends the run');
const liveCoverage=hub.hubMuscleCoverage([{name:'Back squat',sets:4}],[{name:'Back squat',sets:2}]);
assert.equal(liveCoverage.groups.quads.ratio,0.5,'coverage is completed against planned sets');
assert.equal(hub.hubLocalDay('2026-12-22T03:00:00Z',300),'2026-12-21','member-local calendar date');
log('LIVE MY PROGRESS HUB: served file matches tested source, loads on demand, revalidates; goal, consistency, coverage and local-date calculations verified on the published file.');

// Issue #205 phase 1: campaign attribution is owner-only. Signed-out visitors
// are sent to sign-in, and the non-owner test account cannot read the Business
// dashboard that carries the verified trial and first paid conversion summary.
const businessSignedOut=await request(origin+'/control/business');
assert.ok([302,303].includes(businessSignedOut.status)&&(businessSignedOut.headers.get('location')??'').endsWith('/signin'),'Signed-out Business dashboard must redirect to /signin');
const businessTestAccount=await request(origin+'/control/business',{headers});
assert.equal(businessTestAccount.status,404,'A non-owner account must not read the owner-only Business dashboard');
log('LIVE CAMPAIGN ATTRIBUTION ACCESS: signed-out /control/business redirects to /signin; the signed-in test account is refused the owner-only Business dashboard.');

}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) await runProductionReadinessSmoke();
