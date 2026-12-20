"""Inventory exact exercises from the baseline catalog; no unclassified names."""
import json, pathlib, re, hashlib, unicodedata
ROOT=pathlib.Path(__file__).resolve().parents[1]
baseline=json.loads((ROOT/'artifacts/catalog-inventory.json').read_text())
names=baseline['missing']
# The number refers to the sorted, frozen exact-name inventory. Each exercise
# gets a concrete movement family; alternative spellings remain separate keys.
families={
 'walk': [2,61,62,64,87,127,128,129,130,133,134,135,153,156,182,211,268,269,289,309,342,344,345,380,381,382,383,393],
 'bike':[4,5,132,231,343,392], 'erg_row':[6,7,131,232,346,394],
 'tread_run':[8,9,233], 'combo':[3,51,58,63,126,137,138,139,140,142,143,144,162,270,273,349,387],
 'wall_drive':[1], 'pullup':[10,22,83,257], 'squat':[11,12,30,42,44,54,57,60,100,103,107,121,161,185,196,237,240,243,275,306,315,319,367],
 'crunch':[13,328], 'face_pull':[14,69], 'pallof':[15,75,167,170], 'pull_apart':[16], 'pullthrough':[17,76],
 'pulldown':[18,72,204,229,296], 'pushup':[19,24,86,88,96,147,148,151,176,186,191,245,248,260,373,376,378,388],
 'pushdown':[20,77], 'row':[21,35,39,50,80,82,119,189,234,238,279,297,298,375],
 'jump':[23,40,43,59,66,205,209,213,216,288,307,310,311,341,384,385],
 'hip_abduction':[25,71,295], 'bench_press':[26,29,32,53,84,85,89,102,106,152,190,228,236,246,314,322],
 'deadlift':[27,28,36,95,97,104,184,195,265,353,379],
 'bridge':[31,45,154,157,183,188,242,251,302,304,325],
 'overhead_press':[33,91,114,116,172,173,203,241,258,259,281,285,336,338],
 'rdl':[34,65,110,111,118,163,187,199,202,303,305,364,374,391],
 'bear_crawl':[37], 'clean':[38,41,108,177,249,370], 'side_plank':[46,48,49,136,291,292,293],
 'calf':[47,149,182,263,280,318,330,339,363,390],
 'bird_dog':[52], 'split_lunge':[55,56,92,117,160,194,244,267,287,316,361,366],
 'burpee':[67,347,386], 'cable_press':[68,141,171], 'hip_kickback':[70,356],
 'chop':[74,79,165,166,168,169,333,334], 'lateral_raise':[73,206], 'reverse_fly':[78,81,266],
 'dip':[99], 'carry':[90,101,123,145,146,158,197,210,276,277,299,350,351,352],
 'triceps_extension':[105], 'high_pull':[109,198], 'lateral_lunge':[112,159,358], 'stepup':[113,122,208,214,215,348,360,368],
 'pullover':[115], 'snatch':[120,178,313], 'swing':[124,200], 'thruster':[125,201],
 'march':[150,219,282,283,331,354,357,369], 'mobility':[155,164,174,226,261,262,317,320,326,332,337,340,355,359,372],
 'inverted_row':[192,193,271,377], 'hamstring_curl':[175,218,230,250,290,308,323],
 'hanging_knee':[179], 'deadbug':[94,180,181,217,239,321], 'stepstick':[98,207,212,294],
 'medball':[220,221,222,223,224,225,272,284,335,371], 'mountain_climber':[227],
 'plank':[247,324], 'prone_raise':[252,253,254,255,256],
 'balance':[301,365], 'toe_raise':[278,286], 'wall_sit':[389], 'russian_twist':[274]
}
# Correct the explicitly enumerated categories before validating cardinality.
families['walk'].remove(182) # heel walk is a dorsiflexion drill, not aerobic conditioning
families['calf'].remove(182);families['toe_raise'].append(182)
# The standing broad jump and supported lateral step/band work are true named movements.
families['jump'].append(327)
families['calf'].remove(339);families['toe_raise'].append(339)
families['calf'].remove(390);families['toe_raise'].append(390)
families['chop'].append(329)
families['rdl'].append(93);families['pallof'].append(235);families['jump'] += [264,312];families['wall_drive'].append(300);families['balance'].append(362)
# Assisted pull-through/pull-down name patterns must not be substituted.
family_by_id={}
for family,ids in families.items():
    for idx in ids:
        assert 1<=idx<=len(names),idx
        assert idx not in family_by_id,(idx,names[idx-1],family,family_by_id.get(idx))
        family_by_id[idx]=family
missing=[(i,x) for i,x in enumerate(names,1) if i not in family_by_id]
if missing:
    print('UNASSIGNED',missing)
    raise SystemExit(1)

def equipment(name,family):
    s=name.lower().replace('benchmark','')
    tests=[('stability-ball','stability ball'),('stability ball','stability ball'),('safety squat bar','safety squat bar'),('trap-bar','trap bar'),('hex-bar','trap bar'),('kettlebell','kettlebell'),('goblet','kettlebell or dumbbell'),('dumbbell','dumbbell'),(' db ','dumbbell'),('db ','dumbbell'),('sandbag','sandbag'),('medicine-ball','medicine ball'),('med-ball','medicine ball'),('wall balls','medicine ball'),('barbell','barbell'),('landmine','landmine'),('band','resistance band'),('cable','cable'),('ring row','rings'),('treadmill','treadmill'),('bike','stationary bike'),('spin','stationary bike'),('rower','rowing ergometer'),('bench','bench'),('box','box'),('wall','wall'),('slider','sliders'),('supported','support')]
    result=[value for keyword,value in tests if keyword in s]
    if family=='erg_row':result.append('rowing ergometer')
    if family=='tread_run':result.append('treadmill')
    if family=='pullup' or family=='hanging_knee':result.append('pull-up bar')
    if family in ('deadlift','clean','snatch','high_pull','bench_press') and not any(e in result for e in ['trap bar','dumbbell','kettlebell','barbell','landmine']):result.append('barbell')
    if family=='bench_press' and 'floor' not in s and 'stability ball' not in result:result.append('bench')
    if family=='squat' and any(x in s for x in ['back squat','squat top set','squat to pins','speed box squat']):result.append('barbell')
    if family in ('pulldown','cable_press','pushdown','pullthrough','face_pull','pallof','chop') and not any(e in result for e in ['resistance band','cable','medicine ball']):result.append('cable')
    if family=='medball':result.append('medicine ball')
    if family=='carry' and not result:result.append('dumbbell')
    if family=='bike':result.append('stationary bike')
    if family=='stepup':result.append('step platform')
    if family=='inverted_row' and 'rings' not in result:result.append('barbell and rack')
    if family=='wall_sit':result.append('wall')
    return list(dict.fromkeys(result)) or ['bodyweight']

def slug(name):
    a=unicodedata.normalize('NFKD',name).encode('ascii','ignore').decode().lower()
    a=re.sub(r'[^a-z0-9]+','-',a).strip('-')[:76]
    return a+'-'+hashlib.sha256(name.encode()).hexdigest()[:8]

records=[]
for idx,name in enumerate(names,1):
    family=family_by_id[idx]
    records.append({'id':idx,'exercise':name,'family':family,'equipment':equipment(name,family),'slug':slug(name),'status':'pending','source':'authored original 3D exercise pose pair','batch':(idx-1)//25+1})
assert len(records)==394==len({e['exercise'] for e in records})==len({e['slug'] for e in records})
out=ROOT/'artifacts/missing-demos.json'
out.write_text(json.dumps({'baseline_commit':'0c2c4bfd80d3ba58496bff99b7d85846a6ea95e8','catalog_total':402,'existing_photo_names':baseline['covered'],'missing_at_start':394,'batch_size':25,'batch_count':16,'entries':records},indent=2,ensure_ascii=False)+'\n')
print('Manifest:',len(records),'exercises,',len(families),'movement families, 16 stable batches.')
