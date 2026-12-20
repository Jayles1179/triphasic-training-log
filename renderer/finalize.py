"""Build exact-name registry only after all 394 render checkpoints exist.
The generated images and their hashes are committed; no runtime image generation.
"""
import pathlib,json,hashlib,re,shutil,subprocess
from poses import guide
ROOT=pathlib.Path(__file__).resolve().parents[1]
manifest= json.loads((ROOT/'artifacts/missing-demos.json').read_text())
original=json.loads((ROOT/'artifacts/render-checkpoint.json').read_text())
review=json.loads((ROOT/'artifacts/retry-checkpoint.json').read_text())
if (ROOT/'artifacts/focal-retry-checkpoint.json').exists():
    focal=json.loads((ROOT/'artifacts/focal-retry-checkpoint.json').read_text())
else:focal={'complete':{},'failures':[]}
all_checks={**original['complete'],**review['complete'],**focal['complete']}
redo=json.loads((ROOT/'artifacts/review-retry-ids.json').read_text())
corrected={**review['complete'],**focal['complete']}
assert len(all_checks)==394, len(all_checks)
assert set(redo)<=set(x['id'] for x in corrected.values()), 'A requested visual retry remains incomplete'
registry={}
magick = shutil.which('magick')
identify = [magick, 'identify'] if magick else ['identify']
entries=manifest['entries']
# Group by the equipment actually authored into the two images, not by a loose
# substring in the exercise title (e.g., 'benchmark' is not a bench).
gear={
 'db':'dumbbells','dbOne':'dumbbell','dbSingle':'dumbbell','gobletDB':'dumbbell',
 'kb':'kettlebell','kbSingle':'kettlebell','gobletKB':'kettlebell','bar':'barbell','ssb':'safety squat bar','trap':'trap bar','hipBar':'barbell','sandbag':'sandbag',
 'medBall':'medicine ball','medBallRelease':'medicine ball','benchFlat':'bench','benchBehind':'bench','seat':'seat','benchSupport':'bench','thrustBench':'bench','chestBench':'incline bench','inclineBench':'incline bench','ballBench':'stability ball',
 'boxBehind':'box','rearBox':'box','step':'step platform','sideStep':'step platform','pressBox':'elevated support','footBox':'box','jumpBox':'box','platform':'deficit platform','blocks':'barbell blocks','rackPull':'rack',
 'wallFront':'wall','wallBack':'wall','railFront':'support rail','railSide':'support rail','pullupRack':'pull-up bar','invertedRack':'barbell and rack','ringRack':'rings','jumpAssist':'assistance band','dipRack':'dip bars',
 'pulldown':'pulldown machine','frontCable':'cable','frontCableOne':'cable','backCable':'cable','backCableOne':'cable','sideCable':'cable','crossCable':'cable','cableBehind':'cable','ankleCable':'cable','handBand':'resistance band','pushupBand':'resistance band','legBand':'resistance band','curlBand':'resistance band',
 'landmine':'landmine barbell','boardChest':'press board','squatRack':'rack','pressRack':'rack','hamBall':'stability ball','backBall':'stability ball','deadbugBall':'stability ball','rollBall':'stability ball','sliders':'sliders','heelDig':'heel contact marker','ankleAnchor':'ankle anchor','legCurlMachine':'leg curl machine','lineMark':'line marker','jumpMarks':'landing marker','treadmill':'treadmill','bike':'stationary bike','rower':'rowing ergometer','gluteCue':'bodyweight'}
def actual_equipment(entry):
    a,b,_,_=guide(entry)
    result=[]
    for phase in (a,b)+tuple(p['extra'] for p in (a,b) if 'extra' in p):
        for desc in phase['props']:
            name=gear[desc[0]]
            if desc[0] in ('frontCable','frontCableOne','sideCable','backCable','backCableOne') and len(desc)>2 and desc[2] is True:name='resistance band'
            elif desc[0]=='cableBehind' and desc[1]:name='resistance band'
            elif desc[0]=='pulldown' and desc[1]:name='resistance band'
            result.append(name)
    return list(dict.fromkeys(result)) or ['bodyweight']

for e in manifest['entries']:
    s=e['slug'];r=all_checks[s]
    f=ROOT/'production-source/media'/('cga-photo-'+s+'.webp')
    assert r['exercise']==e['exercise'] and r['id']==e['id']
    b=f.read_bytes()
    assert 1000<len(b)<150000,e['exercise']
    assert b[:4]==b'RIFF' and b[8:12]==b'WEBP',f
    dim=subprocess.check_output([*identify,'-format','%wx%h',str(f)],text=True)
    realistic=e.get('source')=="original AI-generated photorealistic two-phase exercise demonstration"
    if realistic:
        assert hashlib.sha256(b).hexdigest()==e['sha256'] and len(b)==e['bytes'],e['exercise']
        assert (e['width'],e['height']) in [(960,640),(1440,960)] and dim==f"{e['width']}x{e['height']}",(f,dim)
    else:
        # Supply the catalog to the pose builder for compound exercises.
        e['_all']=entries
        e['equipment']=actual_equipment(e)
        del e['_all']
        assert hashlib.sha256(b).hexdigest()==r['sha256'],e['exercise']
        assert dim=='960x640',(f,dim)
        e.update({'status':'rendered-integrity-checked','asset':'production-source/media/'+f.name,'sha256':r['sha256'],'bytes':len(b),'width':960,'height':640,'left':r['left'],'right':r['right'],'cue':r['cue'],'retry':e['id'] in redo})
    description='Original CGA AI-generated photo guide' if realistic else 'Original CGA exercise illustration'
    registry[e['exercise']]={'slug':s,'left':e['left'],'right':e['right'],'cue':e['cue'],'alt':f"{description}: {e['exercise']}. Left: {e['left']}. Right: {e['right']}."}
    if realistic:
        registry[e['exercise']].update(width=e['width'],height=e['height'])
assert len(set(x['slug'] for x in manifest['entries']))==394
assert set(f.name for f in (ROOT/'production-source/media').glob('*.webp'))=={pathlib.Path(e['asset']).name for e in manifest['entries']}
manifest['rendered_count']=394
manifest['missing_after_render']=0
manifest['review_retry_count']=len(redo)
manifest['unresolved_render_errors']=[x for x in original['failures']+review['failures']+focal['failures'] if not any(y['id']==x['id'] for y in all_checks.values())]
assert not manifest['unresolved_render_errors']
manifest['render_failure_events']=original['failures']+review['failures']+focal['failures']
manifest['batches']=[{'batch':i,'count':len([e for e in manifest['entries'] if e['batch']==i]),'status':'asset-integrity-passed'} for i in range(1,17)]
(ROOT/'artifacts/missing-demos.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
p=ROOT/'production-source/web/exercise-videos.js'
s=p.read_text()
s=re.sub(r'\n  /\* CGA_GENERATED_GUIDES_BEGIN \*/[\s\S]*?  /\* CGA_GENERATED_GUIDES_END \*/(?:\n[ \t]*)*(?=\n)','',s)
tag='const cgaPhotoDemonstrations = Object.freeze({'
addition='\n  /* CGA_GENERATED_GUIDES_BEGIN */\n'+''.join('  '+json.dumps(k,ensure_ascii=False)+': '+json.dumps(v,ensure_ascii=False,separators=(',',':'))+',\n' for k,v in registry.items())+'  /* CGA_GENERATED_GUIDES_END */'
assert s.count(tag)==1
s=s.replace(tag,tag+addition)
p.write_text(s)
print('Finalized 394 exact new images; 16 batches; retry count',len(redo),'render errors',len(manifest['render_failure_events']))
