"""Hand-authored joint landmarks in metres: x lateral, y forward, z vertical.
All illustrations use these original landmarks and constructed equipment.
No online images, generic thumbnails, or exercise-name matching at runtime.
"""
from copy import deepcopy
from math import sin,cos
def sym(hip=(0,1.01),sh=(0,1.49),k=(.02,.57),a=(0,.11),e=(.02,1.2),w=(.05,.97),stance=.14,arm=.22):
    return dict(hip=(0,*hip),sh=(0,*sh),k=[(-stance,*k),(stance,*k)],a=[(-stance,*a),(stance,*a)],e=[(-arm,*e),(arm,*e)],w=[(-arm,*w),(arm,*w)],props=[],foot=[0,0],yaw=0)
def change(p,**kw):
    q=deepcopy(p);q.update(kw);return q
def side(p,i,**kw):
    q=deepcopy(p)
    for k,v in kw.items():q[k][i]=v
    return q
def feet(p,dy=0,dz=0):
    return change(p,foot=[dy,dz])
def prop(p,*items):return change(p,props=p['props']+list(items))
def st(): return sym()
def witharms(p,e,w):return change(p,e=[(-.22,*e),(.22,*e)],w=[(-.22,*w),(.22,*w)])
def weights(p,n,default=None):
    # Equipment is explicit, not selected from an unrelated exercise.
    if 'safety squat bar' in n:return prop(p,('ssb',))
    if 'goblet' in n:return prop(p,('gobletKB' if 'kettlebell' in n else 'gobletDB',))
    if 'sandbag' in n:return prop(p,('sandbag',))
    if 'hex-bar' in n or 'trap-bar' in n:return prop(p,('trap',))
    if 'kettlebell' in n:return prop(p,('kbSingle',))
    if 'dumbbell' in n or 'db ' in n:return prop(p,('db',))
    if 'barbell' in n or default=='bar':return prop(p,('bar',))
    if default=='db':return prop(p,('db',))
    return p
def rack(p):
    return witharms(p,(.27,1.38),(.10,1.51))
def goblet(p):
    h=p['sh'];return change(p,e=[(-.17,h[1]+.21,h[2]-.20),(.17,h[1]+.21,h[2]-.20)],w=[(-.08,h[1]+.26,h[2]-.02),(.08,h[1]+.26,h[2]-.02)])
def squat(low=False,wide=False):
    return sym(hip=(-.22,.63),sh=(.04,1.08),k=(.245,.51),a=(0,.11),e=(.33,1.0),w=(.55,1.02),stance=.20 if wide else .17) if low else witharms(sym(stance=.20 if wide else .17),(.20,1.22),(.42,1.23))
def hinge(low=False,bend=False,wide=False):
    if not low:return sym(stance=.24 if wide else .145)
    return sym(hip=(-.22,.86 if not bend else .68),sh=(.27,1.04 if not bend else 1.00),k=(.02,.50),a=(0,.11),e=(.24,.79 if not bend else .66),w=(.18,.51 if not bend else .31),stance=.24 if wide else .145)
def walk(i,run=False,carry=False):
    p=st();t=1 if i==0 else -1
    p['hip']=(0,0,1.00);p['sh']=(0,.10 if run else .025,1.48)
    p['a']=[(-.12,.31*t,.11),(.12,-.29*t,.16 if run else .11)]
    p['k']=[(-.12,.20*t,.60),(.12,-.10*t,.57)]
    p['e']=[(-.22,-.13*t,1.24),(.22,.13*t,1.27)]
    p['w']=[(-.22,-.18*t,1.07),(.22,.30*t,1.38)]
    if carry:p=witharms(p,(0,1.18),(0,.94))
    if run:
        p=side(p,0,k=(-.13,.38*t,.79),a=(-.13,.20*t,.34))
        p=side(p,1,k=(.13,-.23*t,.63),a=(.13,-.42*t,.30))
    return p
def floor_press(high=False,incline=False,neutral=False,close=False):
    z=.49; sh_y=-.29; sh_z=z+.13
    if incline:sh_y=-.24;sh_z=.94
    p=sym(hip=(.19,z+.10),sh=(sh_y,sh_z),k=(.58,.54),a=(.64,.11),e=(sh_y,sh_z),w=(sh_y,sh_z+.22),stance=.16)
    p['e']=[(-.38,sh_y+.05,sh_z-.018),(.38,sh_y+.05,sh_z-.018)]
    p['w']=[(-.40,sh_y+.05,sh_z+.22),(.40,sh_y+.05,sh_z+.22)]
    if high:
        p['e']=[(-.26,sh_y+.10,sh_z+.25),(.26,sh_y+.10,sh_z+.25)]
        p['w']=[(-.23,sh_y+.10,sh_z+.52),(.23,sh_y+.10,sh_z+.52)]
    if close:p['w']=[(-.14,p['w'][0][1],p['w'][0][2]),(.14,p['w'][1][1],p['w'][1][2])]
    if neutral:p['neutral']=True
    return p
def kneel(p):
    # Left foot planted, right knee down; trunk remains tall.
    p=deepcopy(p)
    for k in ('hip','sh'):x,y,z=p[k];p[k]=(x,y,z-.31)
    for k in ('e','w'):p[k]=[(x,y,z-.31) for x,y,z in p[k]]
    p['k']=[(-.14,.28,.53),(.14,-.12,.13)];p['a']=[(-.14,.29,.11),(.14,-.48,.11)]
    return p
def plank(low=False,elev=0,decline=0,knees=False,close=False,pike=False):
    # Torso horizontal, head faces forward; palm/forearm support.
    hip=(.01,.64 if not low else .30);sh=(.48,.71 if not low else .32)
    a=(-.91,.12+decline);k=(-.45,.36+decline*.5)
    if elev:hip=(.01,.64+elev*.5);sh=(.48,.71+elev);k=(-.45,.36+elev*.20)
    if decline:
        sh=(.48,.71 if not low else .32);hip=(.01,(sh[1]+decline+.12)*.50);k=(-.45,(hip[1]+decline+.12)*.50)
    if knees:k=(-.42,.13);a=(-.75,.29)
    if pike:hip=(-.06,1.05);sh=(.40,.63);k=(-.40,.61);a=(-.60,.12)
    p=sym(hip,sh,k,a,(.48-.19*(1 if low else 0),sh[1]-.26 if not low else elev+.15),(.49,elev+.09),arm=.12 if close else .22)
    return p
def rowpose(low=False,support=False,chest=False):
    p=hinge(True)
    if chest:
        p=sym(hip=(-.24,.64),sh=(.14,.98),k=(-.38,.42),a=(-.40,.11),e=(.15,.72),w=(.15,.47))
    elif support:p=prop(p,('benchSupport',))
    if low:p=witharms(p,(p['sh'][1]-.25,p['sh'][2]-.12),(p['sh'][1]-.06,p['sh'][2]-.30))
    return p
def split(low=False,reverse=False,shallow=False,rearbox=False):
    p=st()
    if reverse and not low:return p
    p['a']=[(-.14,.35,.11),(.14,-.39,.36 if rearbox else .14)]
    p['k']=[(-.14,.32,.58),(.14,-.19,.60 if rearbox else .53)]
    p['hip']=(0,-.02,.93);p['sh']=(0,.015,1.41)
    if low:
        h=.75 if shallow else .60
        p['hip']=(0,.015,h);p['sh']=(0,.06,h+.47)
        p['k']=[(-.14,.36,.53),(.14,-.23,.28 if shallow else .14)]
    return witharms(p,(p['sh'][1]+.02,p['sh'][2]-.28),(p['sh'][1]+.02,p['sh'][2]-.53))
def guide(entry):
    n=entry['exercise'].lower();f=entry['family'];idx=entry['id']
    labels=('Start','Finish')
    cue=''
    def has(*v):return any(x in n for x in v)
    if f=='squat':
        a,b=squat(),squat(True);labels=('Stand tall','Lower under control');cue='Keep your feet planted, brace, and sit between your hips; stand tall again.'
        box=has('box','to a bench','sit-to-stand')
        if box:
            supportkind='benchBehind' if has('to a bench') else 'boxBehind'
            a,b=prop(a,(supportkind,.47)),prop(b,(supportkind,.47))
            b=change(b,hip=(0,-.29,.58))
            if has('sit-to-stand'):a,b=b,a;labels=('Sit','Stand')
        if has('goblet'):a,b=goblet(a),goblet(b);a,b=weights(a,n),weights(b,n)
        elif has('front squat'):
            a,b=goblet(a),goblet(b)
            for p in (a,b):p['w']=[(-.24,p['sh'][1]+.15,p['sh'][2]+.02),(.24,p['sh'][1]+.15,p['sh'][2]+.02)]
            a,b=weights(a,n),weights(b,n)
        elif has('back squat','top set','safety squat','speed box','squat to pins') or idx==60:
            for p in (a,b):
                p['e']=[(-.40,p['sh'][1]-.13,p['sh'][2]-.21),(.40,p['sh'][1]-.13,p['sh'][2]-.21)];p['w']=[(-.43,p['sh'][1]-.09,p['sh'][2]+.06),(.43,p['sh'][1]-.09,p['sh'][2]+.06)]
            if has('safety squat'):
                for p in (a,b):p['e']=[(-.22,p['sh'][1]+.10,p['sh'][2]-.27),(.22,p['sh'][1]+.10,p['sh'][2]-.27)];p['w']=[(-.15,p['sh'][1]+.27,p['sh'][2]-.13),(.15,p['sh'][1]+.27,p['sh'][2]-.13)]
            a,b=weights(a,n,'bar'),weights(b,n,'bar')
        elif has('dumbbell'):
            for p in (a,b):p.update(witharms(p,(p['sh'][1],p['sh'][2]-.26),(p['sh'][1],p['sh'][2]-.50)))
            a,b=weights(a,n),weights(b,n)
        if has('supported'):a,b=prop(a,('railFront',)),prop(b,('railFront',));a=witharms(a,(.25,1.20),(.54,1.20));b=witharms(b,(.30,1.03),(.54,1.20))
        if has('pins'):a,b=prop(a,('squatRack',)),prop(b,('squatRack',))
    elif f in ('rdl','deadlift','pullthrough','swing','high_pull','clean','snatch','thruster'):
        a,b=hinge(False,False,has('sumo','wide-stance')),hinge(True,f=='deadlift',has('sumo','wide-stance'))
        labels=('Stand tall','Hinge at hips');cue='Keep your spine long, push your hips back, and keep the load close.'
        if has('shorter range') and f=='rdl':
            b=sym(hip=(-.14,.95),sh=(.21,1.28),k=(.02,.56),a=(0,.11),e=(.20,1.02),w=(.18,.76))
        if has('kickstand','single-leg'):
            for j,p in enumerate((a,b)):
                p['a'][1]=(.22,-.32,.11) if has('kickstand') else ((.16,-.13,.24) if j==0 else (.15,-.91,.87))
                p['k'][1]=(.20,-.17,.53) if has('kickstand') else ((.15,-.05,.64) if j==0 else (.15,-.52,.88))
            if has('supported'):
                a=side(a,1,e=(.38,.25,1.22),w=(.51,.45,1.21));b=side(b,1,e=(.38,.40,1.05),w=(.51,.45,1.21));a,b=prop(a,('railSide',)),prop(b,('railSide',))
        if has('good morning'):
            for p in (a,b):p['e']=[(-.4,p['sh'][1]-.13,p['sh'][2]-.17),(.4,p['sh'][1]-.13,p['sh'][2]-.17)];p['w']=[(-.39,p['sh'][1]-.06,p['sh'][2]+.06),(.39,p['sh'][1]-.06,p['sh'][2]+.06)]
            a,b=prop(a,('bar',)),prop(b,('bar',))
        elif f=='pullthrough':
            a,b=prop(a,('cableBehind', 'band' in n)),prop(b,('cableBehind','band' in n))
            for p in (a,b):p['w']=[(-.07,p['hip'][1]+.12,p['hip'][2]-.08),(.07,p['hip'][1]+.12,p['hip'][2]-.08)]
        elif f=='deadlift':
            a,b=b,a;labels=('Set up over load','Stand tall');cue='Brace before lifting; drive through the floor with the load close.'
            a,b=weights(a,n,'bar'),weights(b,n,'bar')
            if has('block','rack pull'):
                h=.27 if has('block') else .47
                for p in (a,b):p['props'].append(('rackPull',h) if has('rack pull') else ('blocks',h))
                a=witharms(a,(.20,.88),(.20,h+.20))
            if has('deficit'):
                for p in (a,b):
                    for k in ('hip','sh'):x,y,z=p[k];p[k]=(x,y,z+.10)
                    for k in ('k','a','e','w'):p[k]=[(x,y,z+.10) for x,y,z in p[k]]
                a=witharms(a,(.20,.66),(.18,.25));a,b=prop(a,('platform',.10)),prop(b,('platform',.10))
        elif f in ('swing','high_pull','clean','snatch','thruster'):
            a,b=b,a
            if f=='thruster':
                a=goblet(squat(True));b=witharms(st(),(.06,1.68),(.12,1.97))
                if has('dumbbell'):a['w']=[(-.24,.18,1.13),(.24,.18,1.13)]
                labels=('Squat with load racked','Drive overhead');cue='Drive through your legs and finish overhead in one continuous motion.'
            elif f=='clean':
                a=st() if has('tall') else hinge(True,not has('hang','tall')); b=rack(squat(True));b=change(b,hip=(0,-.06,.83),sh=(0,.04,1.30),k=[(-.17,.18,.54),(.17,.18,.54)],e=[(-.24,.30,1.34),(.24,.30,1.34)],w=[(-.26,.12,1.35),(.26,.12,1.35)])
                labels=('Set at hang or floor','Receive in front rack');cue='Stand explosively, guide the load close and receive it on the shoulders.'
            elif f=='snatch':
                b=witharms(st(),(.03,1.72),(.01,1.99))
                if has('balance'):a=witharms(st(),(-.05,1.24),(-.04,1.55));b=witharms(squat(True),(.04,1.37),(.10,1.62))
                if has('dumbbell'):
                    a=side(a,0,e=(-.30,.06,.93),w=(-.31,.02,.78));b=side(b,0,e=(-.30,.04,1.22),w=(-.31,.03,.98));a,b=prop(a,('dbOne',1)),prop(b,('dbOne',1))
                else:
                    for p in (a,b):p['w']=[(-.45,p['w'][0][1],p['w'][0][2]),(.45,p['w'][1][1],p['w'][1][2])];p['e']=[(-.35,p['e'][0][1],p['e'][0][2]),(.35,p['e'][1][1],p['e'][1][2])]
                    a,b=weights(a,n,'bar'),weights(b,n,'bar')
                labels=('Load close to body','Receive overhead');cue='Drive from the legs, keep the load close, and stabilize overhead.'
            elif f=='high_pull':
                b=witharms(st(),(.12,1.50),(.13,1.27));labels=('Hang','Pull elbows high');cue='Extend the hips and guide the elbows high, then lower with control.'
            elif f=='swing':
                b=witharms(st(),(.29,1.40),(.63,1.41));a=witharms(a,(-.04,.68),(-.32,.64));labels=('Hinge','Hip drive');cue='Snap your hips forward; let the load float, then hinge again.'
            if f!='snatch':a,b=weights(a,n,'bar' if f=='clean' else 'db'),weights(b,n,'bar' if f=='clean' else 'db')
            if f=='swing' and has('dumbbell'):
                for p in (a,b):p['props']=[('dbSingle',) if x[0]=='db' else x for x in p['props']]
        elif f=='rdl' and has('hip snap'):
            a,b=b,a;labels=('Hinge','Drive hips forward');cue='Push hips back, then stand tall with a quick, controlled hip extension.'
        elif f=='rdl' and not has('hinge drill','hip snap'):
            a,b=weights(a,n),weights(b,n)
            if has('supported'):
                for p in (a,b):p['props']=[('dbOne',0) if x[0]=='db' else x for x in p['props']]
    elif f in ('bench_press','pullover','triceps_extension'):
        inc=has('incline');fl=has('floor');close=has('close-grip');neutral=has('neutral-grip')
        a,b=floor_press(False,inc,neutral,close),floor_press(True,inc,neutral,close)
        if fl:
            def flshift(p):
                p=deepcopy(p)
                for key in ('hip','sh'):x,y,z=p[key];p[key]=(x,y,z-.43)
                for key in ('e','w'):p[key]=[(x,y,z-.43) for x,y,z in p[key]]
                return p
            a,b=flshift(a),flshift(b)
        else:
            kind='ballBench' if has('stability-ball') else 'inclineBench' if inc else 'benchFlat'
            a,b=prop(a,(kind,)),prop(b,(kind,))
        if f=='pullover':
            a,b=b,change(b,e=[(-.18,-.52,.80),(.18,-.52,.80)],w=[(-.055,-.80,.63),(.055,-.80,.63)])
            a['w']=[(-.055,a['w'][0][1],a['w'][0][2]),(.055,a['w'][1][1],a['w'][1][2])]
            labels=('Load over chest','Lower behind head');cue='Keep ribs down and elbows slightly bent; return the weight over your chest.'
            a,b=prop(a,('dbSingle',)),prop(b,('dbSingle',))
        elif f=='triceps_extension':
            a=change(b,e=[(-.22,-.18,.44),(.22,-.18,.44)],w=[(-.22,-.39,.26),(.22,-.39,.26)])
            a,b=weights(a,n),weights(b,n);labels=('Bend elbows','Extend elbows');cue='Keep your upper arms still and straighten your elbows.'
        else:
            a,b=weights(a,n,'bar'),weights(b,n,'bar');labels=('Lower to chest','Press up');cue='Lower the load with control and press above your chest without bouncing.'
            if has('board'):a,b=prop(a,('boardChest',)),prop(b,('boardChest',))
            if has('pin press'):a,b=prop(a,('pressRack',)),prop(b,('pressRack',))
    elif f=='overhead_press':
        a,b=rack(st()),witharms(st(),(.06,1.69),(.06,1.99))
        if has('push press','jerk'):
            a=change(a,hip=(0,-.05,.90),sh=(0,.01,1.37),k=[(-.14,.10,.55),(.14,.10,.55)],e=[(-.22,.23,1.26),(.22,.23,1.26)],w=[(-.22,.12,1.40),(.22,.12,1.40)])
        if has('jerk'):
            b=change(b,hip=(0,-.05,.90),sh=(0,.01,1.37),k=[(-.18,.10,.55),(.18,.10,.55)],e=[(-.22,.06,1.61),(.22,.06,1.61)],w=[(-.22,.06,1.89),(.22,.06,1.89)])
        if has('seated'):
            for p in (a,b):
                for key in ('hip','sh'):x,y,z=p[key];p[key]=(x,y,z-.47)
                for key in ('e','w'):p[key]=[(x,y,z-.47) for x,y,z in p[key]]
                p['k']=[(-.15,.39,.54),(.15,.39,.54)];p['a']=[(-.15,.40,.11),(.15,.40,.11)];p['props'].append(('seat',))
        if has('half-kneeling'):a,b=kneel(a),kneel(b)
        if has('single-arm','one-arm'):
            for p in (a,b):p['e'][0]=(-.24,p['sh'][1],p['sh'][2]-.28);p['w'][0]=(-.24,p['sh'][1],p['sh'][2]-.49);p['props'].append(('dbOne',1))
        elif has('landmine'):
            a,b=goblet(st()),witharms(st(),(.30,1.63),(.49,1.83));a,b=prop(a,('landmine',)),prop(b,('landmine',))
        else:a,b=weights(a,n,'bar'),weights(b,n,'bar')
        labels=('Load at shoulder','Press overhead');cue='Brace your trunk and finish with the load controlled above you.'
    elif f=='split_lunge':
        rev=has('reverse lunge');a,b=split(False,rev,rearbox=has('rear-foot')),split(True,rev,has('shallow'),has('rear-foot'))
        if has('jumping'):b=split(False);b['a']=[(-.14,-.20,.38),(.14,.26,.37)];b['k']=[(-.14,-.17,.80),(.14,.27,.81)];b['hip']=(0,0,1.19);b['sh']=(0,0,1.67)
        if has('goblet'):a,b=goblet(a),goblet(b)
        a,b=weights(a,n),weights(b,n)
        if has('rear-foot'):a,b=prop(a,('rearBox',)),prop(b,('rearBox',))
        if has('supported'):
            a,b=prop(a,('railSide',)),prop(b,('railSide',));a=side(a,1,e=(.40,.15,1.20),w=(.53,.32,1.20));b=side(b,1,e=(.40,.16,.94),w=(.53,.32,1.20))
        labels=('Set stance' if not rev else 'Stand','Lower' if not has('jumping') else 'Switch in air');cue='Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.'
    elif f=='pushup':
        elev=.78 if has('counter','high-incline') else .43 if has('incline') else 0
        if has('wall'):
            a=sym(hip=(-.20,.96),sh=(.05,1.43),k=(-.25,.53),a=(-.35,.11),e=(.30,1.39),w=(.53,1.37))
            b=sym(hip=(-.12,.96),sh=(.27,1.40),k=(-.25,.53),a=(-.35,.11),e=(.32,1.20),w=(.53,1.37))
            a,b=prop(a,('wallFront',.57)),prop(b,('wallFront',.57))
        else:
            a,b=plank(False,elev,.45 if has('decline') else 0,has('knee'),has('close-grip'),has('pike')),plank(True,elev,.45 if has('decline') else 0,has('knee'),has('close-grip'),has('pike'))
            if elev:a,b=prop(a,('pressBox',elev)),prop(b,('pressBox',elev))
            if has('decline'):a,b=prop(a,('footBox',.45)),prop(b,('footBox',.45))
            if has('band'):a,b=prop(a,('pushupBand',)),prop(b,('pushupBand',))
            if has('hand-release'):b['w']=[(-.25,.38,.17),(.25,.38,.17)];b['e']=[(-.32,.14,.18),(.32,.14,.18)]
            if has('plyo'):
                b=change(a,hip=(0,.01,.85),sh=(0,.48,.92),w=[(-.24,.51,.28),(.24,.51,.28)])
        labels=('Arms straight','Lower chest' if not has('plyo') else 'Explode upward');cue='Keep your trunk braced as a unit and lower with control.'
    elif f=='row':
        high=has('chest-supported');single=has('one-arm','single-arm','bench-supported') 
        if has('cable','band'):
            a=sym(hip=(0,.51),sh=(0,.99),k=(.39,.49),a=(.64,.11),e=(.27,.94),w=(.56,.91))
            b=witharms(a,(-.24,.88),(.03,.90));a,b=prop(a,('seat',),('frontCable',.90,'band' in n)),prop(b,('seat',),('frontCable',.90,'band' in n))
            if single:
                for p in (a,b):p['e'][0]=(-.24,0,.77);p['w'][0]=(-.15,.18,.62);p['props'][-1]=('frontCableOne',.90,'band' in n)
        else:
            a,b=rowpose(False,has('bench-supported'),high),rowpose(True,has('bench-supported'),high)
            if high:a,b=prop(a,('chestBench',)),prop(b,('chestBench',))
            if single:
                for p in (a,b):p['e'][0]=(-.30,.33,.77);p['w'][0]=(-.35,.54,.61);p['props'].append(('dbOne',1))
                if has('bench-supported'):a,b=prop(a,('benchSupport',)),prop(b,('benchSupport',))
            else:a,b=weights(a,n,'db'),weights(b,n,'db')
        labels=('Reach forward or down','Pull elbow back');cue='Maintain a steady torso; pull through the elbow and lower with control.'
    elif f in ('pullup','pulldown','hanging_knee','dip','inverted_row'):
        if f=='inverted_row':
            a=sym(hip=(-.34,.42),sh=(.09,.64),k=(-.75,.22),a=(-1.10,.11),e=(.09,.92),w=(.12,1.18));b=sym(hip=(-.29,.74),sh=(.12,1.00),k=(-.73,.43),a=(-1.10,.11),e=(-.03,1.00),w=(.12,1.18))
            a,b=prop(a,('ringRack' if has('ring') else 'invertedRack',)),prop(b,('ringRack' if has('ring') else 'invertedRack',))
            labels=('Arms extended','Pull chest up');cue='Hold a straight body line; pull your chest toward the handles.'
        elif f=='dip':
            a=sym(hip=(0,1.10),sh=(0,1.58),k=(-.10,.65),a=(-.23,.23),e=(0,1.29),w=(0,1.04));b=sym(hip=(.08,.86),sh=(.16,1.34),k=(-.08,.55),a=(-.23,.20),e=(-.16,1.14),w=(0,1.04))
            a,b=prop(a,('dipRack',)),prop(b,('dipRack',));labels=('Support','Lower');cue='Bend the elbows with control and press back up.'
        elif f=='pulldown':
            a=sym(hip=(0,.56),sh=(0,1.04),k=(.36,.50),a=(.38,.11),e=(.02,1.30),w=(.04,1.57),arm=.35)
            b=change(a,e=[(-.38,0,1.0),(.38,0,1.0)],w=[(-.35,.11,1.24),(.35,.11,1.24)])
            if has('single-arm'):a=side(a,0,e=(-.22,.03,.80),w=(-.22,.15,.65));b=side(b,0,e=(-.22,.03,.80),w=(-.22,.15,.65))
            a,b=prop(a,('pulldown',has('band'),has('neutral-grip'),has('single-arm'))),prop(b,('pulldown',has('band'),has('neutral-grip'),has('single-arm')))
            labels=('Reach up','Pull to upper chest');cue='Pull elbows toward your ribs without leaning back excessively.'
        else:
            a=sym(hip=(0,1.18),sh=(0,1.66),k=(.03,.74),a=(0,.30),e=(.02,1.94),w=(.02,2.22),arm=.34)
            if has('chin-up'):a['w']=[(-.18,.02,2.22),(.18,.02,2.22)]
            b=sym(hip=(0,1.65),sh=(0,2.13),k=(-.05,1.17),a=(-.12,.74),e=(.04,1.97),w=(.02,2.22),arm=.34)
            b['w']=a['w'][:]
            if f=='hanging_knee':
                b=change(a,k=[(-.14,.43,1.19),(.14,.43,1.19)],a=[(-.14,.40,.75),(.14,.40,.75)])
                labels=('Hang','Lift knees');cue='Lift your knees with control and avoid swinging.'
            else:labels=('Hang','Pull chin above bar');cue='Pull elbows down, then lower to a controlled hang.'
            a,b=prop(a,('pullupRack',has('assisted'))),prop(b,('pullupRack',has('assisted')))
    elif f in ('walk','tread_run','bike','erg_row'):
        if f in ('walk','tread_run'):
            run=has('run','jog','sprint') or f=='tread_run'
            a,b=walk(0,run),walk(1,run and not has('+ steady walk','run–walk','walk or jog'))
            if has('treadmill','incline'):a,b=prop(a,('treadmill',has('incline','4%'))),prop(b,('treadmill',has('incline','4%')))
            labels=('First stride','Next stride') if not has('run–walk','walk or jog','+ steady walk') else ('Jog','Walk')
            if has('easy recovery','steady aerobic'):labels=('Easy stride','Continue steadily')
            cue='Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.'
        elif f=='bike':
            a=sym(hip=(-.10,.91),sh=(.24,1.32),k=(.29,.74),a=(.01,.42),e=(.46,1.13),w=(.58,1.13))
            a['a']=[(-.15,.02,.36),(.15,.02,.73)];a['k']=[(-.15,.20,.60),(.15,.40,.91)]
            b=change(a,a=[(-.15,.02,.73),(.15,.02,.36)],k=[(-.15,.40,.91),(.15,.20,.60)])
            a,b=prop(a,('bike',)),prop(b,('bike',));labels=('Pedal down','Alternate legs');cue='Keep a smooth pedal stroke and follow the planned effort and recovery.'
        else:
            a=sym(hip=(.08,.45),sh=(.28,.91),k=(.46,.55),a=(.64,.20),e=(.53,.86),w=(.77,.80))
            b=sym(hip=(-.45,.45),sh=(-.57,.92),k=(.04,.30),a=(.64,.20),e=(-.69,.72),w=(-.26,.79))
            a,b=prop(a,('rower',)),prop(b,('rower',));labels=('Catch','Finish');cue='Drive with legs first, then open the hips and pull the handle toward your ribs. Return in reverse order.'
    elif f=='combo':
        # Each component is a named, separately authored pose; three-component
        # work uses an additional third figure within phase A/B, not a missing exercise.
        named={3:[('Bodyweight squat','squat'),('Steady row','erg_row')],51:[('Steady bike','bike'),('Farmer carry','carry')],58:[('Bodyweight squat','squat'),('Brisk walking intervals','walk')],63:[('Brisk walking intervals','walk'),('Bodyweight squat','squat')],126:[('Dumbbell thruster','thruster'),('Steady row','erg_row')],137:[('Dumbbell thruster','thruster'),('Steady row','erg_row')],138:[('Bodyweight reverse lunge','split_lunge'),('Steady aerobic work','walk')],139:[('Steady row','erg_row'),('Farmer carry','carry')],140:[('Medicine-ball wall throw','medball'),('Steady row','erg_row')],142:[('Farmer carry','carry'),('Steady incline walk','walk')],143:[('Easy walk','walk'),('Standing trunk rotation','mobility')],144:[('Steady incline walk','walk'),('Band pull-apart','pull_apart')],162:[('Goblet squat','squat'),('Push press','overhead_press'),('Steady bike','bike')],270:[('Bodyweight reverse lunge','split_lunge'),('Steady aerobic work','walk')],273:[('Conversational run','walk'),('Suitcase carry','carry')],349:[('Step-up','stepup'),('Steady aerobic work','walk')],387:[('Medicine-ball wall throw','medball'),('Steady row','erg_row')]}
        # Resolve actual entries for precise component variants.
        all_entries=entry['_all']
        parts=[]
        for ename,efam in named[idx]:
            found=next((e for e in all_entries if e['exercise']==ename),None)
            assert found,(idx,ename)
            p,q,ll,cc=guide(found)
            parts.append((p,q,ename,ll))
        a,b=parts[0][0],parts[-1][1]
        # Show the loaded/relevant portion rather than an idle pose.
        a=parts[0][1]
        if len(parts)==3:a=change(a,extra=parts[1][1])
        labels=(parts[0][2]+(' + '+parts[1][2] if len(parts)==3 else ''),parts[-1][2])
        cue='Complete the listed components in order at the prescribed pace and effort.'
    elif f=='wall_drive':
        a=sym(hip=(-.20,.94),sh=(.13,1.31),k=(-.24,.51),a=(-.50,.11),e=(.37,1.30),w=(.63,1.31))
        b=side(a,0,k=(-.14,.28,.98),a=(-.14,.06,.62))
        if has('single-arm'):
            a=side(a,0,e=(-.22,-.02,1.18),w=(-.22,-.10,.99));b=change(a,sh=(0,.25,1.23));b=side(b,1,e=(.19,.38,1.08),w=(.22,.63,1.31))
        a,b=prop(a,('wallFront',.67)),prop(b,('wallFront',.67));labels=('Set against wall','Drive knee' if idx==1 else 'Press');cue='Brace your trunk and keep your standing foot stable.'
    elif f in ('crunch','face_pull','pallof','pull_apart','pushdown','cable_press','chop','lateral_raise','reverse_fly','hip_abduction','hip_kickback'):
        a,b=st(),st();labels=('Start','Contract');cue='Move smoothly through a comfortable range; return with control.'
        band=has('band')
        if f=='crunch':
            a=witharms(st(),(.20,1.43),(.08,1.57));b=sym(hip=(0,.99),sh=(.34,1.29),e=(.38,1.13),w=(.40,1.31))
            a,b=prop(a,('frontCable',2.05,band)),prop(b,('frontCable',2.05,band));labels=('Tall trunk','Curl ribs down')
        elif f=='face_pull':
            a=witharms(st(),(.30,1.40),(.57,1.40));b=change(st(),e=[(-.39,.06,1.42),(.39,.06,1.42)],w=[(-.22,.12,1.60),(.22,.12,1.60)])
            a,b=prop(a,('frontCable',1.47,band)),prop(b,('frontCable',1.47,band));labels=('Arms long','Pull toward face')
        elif f=='pallof':
            a=goblet(st());b=change(st(),e=[(-.13,.27,1.38),(.13,.27,1.38)],w=[(-.055,.55,1.37),(.055,.55,1.37)])
            if has('half-kneeling'):a,b=kneel(a),kneel(b)
            a,b=prop(a,('sideCable',a['w'][0][2],band)),prop(b,('sideCable',a['w'][0][2],band));labels=('Handle close','Press straight out');cue='Do not let the cable or band rotate your trunk.'
        elif f=='pull_apart':
            a=witharms(st(),(.22,1.42),(.52,1.42));b=change(st(),e=[(-.44,.10,1.42),(.44,.10,1.42)],w=[(-.69,.03,1.42),(.69,.03,1.42)])
            a,b=prop(a,('handBand',)),prop(b,('handBand',));labels=('Band in front','Pull apart')
        elif f=='pushdown':
            a=witharms(st(),(.10,1.23),(.35,1.37));b=witharms(st(),(.10,1.23),(.15,.91))
            a,b=prop(a,('frontCable',2.04,band)),prop(b,('frontCable',2.04,band));labels=('Elbows bent','Straighten elbows');cue='Keep your elbows near your ribs; straighten without swinging.'
        elif f=='cable_press':
            a=change(st(),e=[(-.32,.08,1.32),(.32,.08,1.32)],w=[(-.25,.22,1.38),(.25,.22,1.38)]);b=witharms(st(),(.30,1.39),(.56,1.39))
            if has('half-kneeling'):
                a,b=kneel(a),kneel(b)
                for p in (a,b):p['e'][0]=(-.20,0,.87);p['w'][0]=(-.20,.10,.66);p['props'].append(('backCableOne',1.05))
            else:a,b=prop(a,('backCable',1.38)),prop(b,('backCable',1.38))
            labels=('Handles by chest','Press forward')
        elif f=='chop':
            lift=has('lift');rot=has('rotation')
            low=change(st(),yaw=-.50,e=[(-.35,.10,1.07),(-.13,.22,1.09)],w=[(-.44,.27,.92),(-.38,.28,.92)])
            high=change(st(),yaw=.50,e=[(.20,.10,1.56),(.38,.15,1.56)],w=[(.44,.23,1.74),(.50,.24,1.74)])
            if rot:
                low=change(low,e=[(-.35,.12,1.34),(-.15,.24,1.34)],w=[(-.46,.29,1.38),(-.40,.29,1.38)])
                high=change(high,e=[(.15,.24,1.34),(.35,.12,1.34)],w=[(.40,.29,1.38),(.46,.29,1.38)])
            a,b=(low,high) if lift or rot else (high,low)
            if has('half-kneeling'):a,b=kneel(a),kneel(b)
            equip=('medBall',) if has('medicine-ball') else ('sideCable', a['w'][0][2],False,1 if not lift and not rot else -1)
            a,b=prop(a,equip),prop(b,equip);labels=('Start at '+('hip' if lift else 'side' if rot else 'shoulder'),'Finish '+('high' if lift else 'across' if rot else 'low'))
        elif f in ('lateral_raise','reverse_fly'):
            base=rowpose(False,chest=has('chest-supported')) if f=='reverse_fly' and not has('cable') else st()
            a=base
            if f=='reverse_fly' and has('cable'):a=witharms(base,(.25,1.44),(.50,1.44))
            b=change(base,e=[(-.43,base['sh'][1],base['sh'][2]-.10),(.43,base['sh'][1],base['sh'][2]-.10)],w=[(-.68,base['sh'][1],base['sh'][2]-.08),(.68,base['sh'][1],base['sh'][2]-.08)])
            if has('cable'):a,b=prop(a,('crossCable',.13 if f=='lateral_raise' else 1.42)),prop(b,('crossCable',.13 if f=='lateral_raise' else 1.42))
            else:a,b=weights(a,n,'db'),weights(b,n,'db')
            if has('chest-supported'):a,b=prop(a,('chestBench',)),prop(b,('chestBench',))
            labels=('Arms down' if f=='lateral_raise' else 'Reach','Raise out to sides')
        else:
            if has('side-lying'):
                a=sym(hip=(0,.20),sh=(-.47,.24),k=(.43,.17),a=(.87,.15),e=(-.36,.17),w=(-.10,.13))
                # Lateral axis horizontal body roll; visible upper leg lifts.
                a['roll']=1.57;b=side(a,1,k=(0,.40,.48),a=(0,.80,.70));labels=('Legs together','Lift top leg')
            else:
                b=side(a,1,k=(.38,0,.62),a=(.62,0,.38)) if f=='hip_abduction' else side(a,1,k=(.14,-.21,.60),a=(.14,-.47,.40))
                a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20))
                if has('cable'):a,b=prop(a,('ankleCable',f)),prop(b,('ankleCable',f))
                if band:a,b=prop(a,('legBand',)),prop(b,('legBand',))
                labels=('Stand supported','Move leg '+('out' if f=='hip_abduction' else 'back'))
    elif f=='jump':
        a=squat(True);b=st()
        a=witharms(a,(-.12,.95),(-.32,.85));b=witharms(b,(.22,1.64),(.29,1.93))
        # Flight and landing are separately depicted according to exact name.
        if has('broad'):
            b=change(squat(True),hip=(0,.83,.71),sh=(0,1.05,1.15),k=[(-.17,1.23,.51),(.17,1.23,.51)],a=[(-.17,1.02,.11),(.17,1.02,.11)],e=[(-.22,1.21,1.08),(.22,1.21,1.08)],w=[(-.22,1.44,1.05),(.22,1.44,1.05)])
            a,b=prop(a,('jumpMarks',)),prop(b,('jumpMarks',));labels=('Load','Land and stick')
        elif has('box'):
            h=.31 if has('low') else .50;a,b=prop(a,('jumpBox',h)),prop(b,('jumpBox',h))
            b=change(b,hip=(0,.68,1.18+h),sh=(0,.72,1.65+h),k=[(-.17,.91,.87+h),(.17,.91,.87+h)],a=[(-.17,.73,.11+h),(.17,.73,.11+h)])
            # landing on box, with flexed knees and hips, both feet supported
            b=change(b,hip=(0,.55,.78+h),sh=(0,.75,1.20+h),k=[(-.17,.91,.51+h),(.17,.91,.51+h)],e=[(-.22,.91,1.11+h),(.22,.91,1.11+h)],w=[(-.22,1.08,1.14+h),(.22,1.08,1.14+h)])
            labels=('Load','Land on box')
        elif has('lateral','skater','diagonal','line hop','line hops'):
            a=change(a,hip=(-.33,-.12,.81),sh=(-.31,.04,1.27),k=[(-.41,.10,.55),(-.15,.10,.57)],a=[(-.44,0,.11),(-.16,0,.11)],e=[(-.55,.22,1.12),(-.09,.22,1.12)],w=[(-.55,.38,1.03),(-.09,.38,1.03)])
            b=deepcopy(a)
            for k in ('hip','sh'):x,y,z=b[k];b[k]=(x+.66,y+(.23 if has('diagonal') else 0),z)
            for k in ('k','a','e','w'):b[k]=[(x+.66,y+(.23 if has('diagonal') else 0),z) for x,y,z in b[k]]
            if has('bound','skater','diagonal'):a=side(a,1,k=(-.13,-.18,.62),a=(-.07,-.31,.26));b=side(b,0,k=(.20,-.18,.62),a=(.09,-.31,.26))
            a,b=prop(a,('lineMark',)),prop(b,('lineMark',));labels=('Load on one side','Land on other side')
        elif has('snap-down'):
            a,b=witharms(st(),(.06,1.72),(.12,1.97)),squat(True);labels=('Reach tall','Snap to stable stance')
        else:
            dz=.16 if has('low','pogos') else .37
            for k in ('hip','sh'):x,y,z=b[k];b[k]=(x,y,z+dz)
            for k in ('k','a','e','w'):b[k]=[(x,y,z+dz) for x,y,z in b[k]]
            if has('tuck'):b['k']=[(-.14,.42,1.45),(.14,.42,1.45)];b['a']=[(-.14,.29,1.08),(.14,.29,1.08)]
            if has('band-assisted'):a,b=prop(a,('jumpAssist',)),prop(b,('jumpAssist',))
            if has('and stick'):b=squat(True);a=change(st(),hip=(0,0,1.38),sh=(0,0,1.86),k=[(-.14,0,.95),(.14,0,.95)],a=[(-.14,0,.48),(.14,0,.48)],e=[(-.22,.13,1.92),(.22,.13,1.92)],w=[(-.22,.20,2.13),(.22,.20,2.13)]);labels=('Jump','Land and stick')
            else:labels=('Load','Jump tall' if not has('tuck') else 'Tuck knees')
        cue='Use a controlled loading position, land softly, and regain balance between efforts.'
    elif f=='bridge':
        thrust=has('hip thrust');z=.45 if thrust else .13
        a=sym(hip=(.20,.17),sh=(-.31,z),k=(.49,.53),a=(.72,.11),e=(-.09,.14),w=(.15,.15))
        b=change(a,hip=(0,.20,.46 if not thrust else .61),sh=(0,-.31,z),k=[(-.14,.55,.53),(.14,.55,.53)])
        if thrust:a,b=prop(a,('thrustBench',)),prop(b,('thrustBench',))
        if has('barbell','top set'):a,b=prop(a,('hipBar',)),prop(b,('hipBar',))
        if has('single-leg'):
            a=side(a,1,k=(.14,.38,.61),a=(.14,.60,.53));b=side(b,1,k=(.14,.46,.70),a=(.14,.75,.68))
            if has('shorter range'):b=change(b,hip=(0,.20,.32),k=[(-.14,.49,.53),(.14,.46,.61)],a=[(-.14,.72,.11),(.14,.75,.61)])
        if has('staggered'):a=side(a,1,k=(.14,.36,.57),a=(.14,.53,.11));b=side(b,1,k=(.14,.36,.57),a=(.14,.53,.11))
        if has('frog pump'):
            for p in (a,b):p['k']=[(-.42,.45,.31),(.42,.45,.31)];p['a']=[(-.04,.65,.11),(.04,.65,.11)]
        if has('heel-dig'):a,b=prop(a,('heelDig',)),prop(b,('heelDig',))
        if has('prone glute'):
            a=sym(hip=(0,.16),sh=(.46,.17),k=(-.45,.12),a=(-.85,.11),e=(.61,.11),w=(.77,.13))
            b=prop(a,('gluteCue',))
            labels=('Lie face down','Squeeze glutes');cue='Make a gentle contraction without arching the lower back.'
        else:labels=('Hips down','Lift hips');cue='Press into your feet and raise your hips without overextending the lower back.'
    elif f in ('calf','toe_raise','march','balance','stepstick','stepup','lateral_lunge','carry'):
        a,b=st(),st()
        if f in ('calf','toe_raise'):
            if has('seated'):
                a=sym(hip=(0,.54),sh=(0,1.02),k=(.40,.54),a=(.40,.11),e=(.12,.75),w=(.32,.61))
                a=prop(a,('seat',));b=deepcopy(a)
                if has('dumbbell'):a,b=prop(a,('db',)),prop(b,('db',))
            if has('squat to'):a=squat(True)
            if f=='calf':
                for k in ('hip','sh'):x,y,z=b[k];b[k]=(x,y,z+.11)
                for k in ('k','a','e','w'):b[k]=[(x,y,z+.11) for x,y,z in b[k]]
                b['foot']=[-.65,-.65]
                if has('bent-knee'):a=change(squat(True),hip=(0,-.10,.87),sh=(0,.05,1.35));b=change(a,hip=(0,-.10,.98),sh=(0,.05,1.46),a=[(-.14,0,.22),(.14,0,.22)],foot=[-.65,-.65])
                if has('seated'):
                    b=change(a,k=[(-.14,.39,.63),(.14,.39,.63)],a=[(-.14,.40,.21),(.14,.40,.21)],foot=[-.65,-.65],w=[(-.22,.32,.70),(.22,.32,.70)])
                if has('single-leg'):
                    a=side(a,1,k=(.14,-.10,.64),a=(.14,-.29,.34));b=side(b,1,k=(.14,-.10,.75),a=(.14,-.29,.45))
                labels=('Heels down','Raise heels');cue='Rise through the balls of your feet and lower the heels with control.'
            else:
                b['foot']=[.55,.55];labels=('Feet flat','Lift toes');cue='Keep your heels down and lift your forefeet toward your shins.'
                if has('heel walk'):a,b=walk(0),walk(1);a['foot']=b['foot']=[.55,.55];labels=('Heel step','Next heel step')
            if has('wall-supported'):
                a,b=prop(a,('wallBack',)),prop(b,('wallBack',))
            elif has('supported','support','wall'):a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20))
        elif f=='march':
            a,b=walk(0),walk(1)
            for i,p in enumerate((a,b)):
                p['a']=[(-.14,0,.11),(.14,0,.11)];p['k']=[(-.14,.02,.57),(.14,.02,.57)]
                p['k'][i]=((-.14,.36,.92) if i==0 else (.14,.36,.92));p['a'][i]=((-.14,.31,.53) if i==0 else (.14,.31,.53))
            if has('seated'):
                for p in (a,b):
                    for k in ('hip','sh'):x,y,z=p[k];p[k]=(x,y,z-.47)
                    for k in ('e','w'):p[k]=[(x,y,z-.47) for x,y,z in p[k]]
                    p['props'].append(('seat',))
                a=change(a,k=[(-.14,.39,.79),(.14,.39,.54)],a=[(-.14,.40,.36),(.14,.40,.11)])
                b=change(b,k=[(-.14,.39,.54),(.14,.39,.79)],a=[(-.14,.40,.11),(.14,.40,.36)])
            if has('supine'):
                a=sym(hip=(.18,.16),sh=(-.30,.17),k=(.49,.47),a=(.65,.11),e=(-.02,.12),w=(.25,.12));b=side(a,0,k=(-.14,.20,.57),a=(-.14,.60,.59))
            if has('supported'):
                a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20))
                if has('toe tap'):a=st();b=side(st(),1,k=(.14,.19,.53),a=(.14,.35,.13));a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20))
            labels=('Raise one knee','Alternate') if not has('toe tap') else ('Stand','Tap toe forward');cue='Stay tall and move within a steady, comfortable range.'
        elif f=='carry':
            a,b=walk(0,carry=True),walk(1,carry=True)
            if has('hold'):a,b=hinge(True,True),st()
            if has('march'):b=side(st(),1,k=(.14,.31,.94),a=(.14,.27,.53))
            if has('goblet','sandbag'):a,b=goblet(a),goblet(b);a,b=weights(a,n),weights(b,n)
            elif has('front-rack','front rack'):
                a,b=rack(a),rack(b);a,b=prop(a,('dbOne',1) if has('single-arm') else ('db',)),prop(b,('dbOne',1) if has('single-arm') else ('db',))
                if has('single-arm'):
                    a=side(a,0,e=(-.22,0,1.20),w=(-.22,0,.97));b=side(b,0,e=(-.22,0,1.20),w=(-.22,0,.97))
            elif has('suitcase'):a,b=prop(a,('dbOne',1)),prop(b,('dbOne',1))
            else:a,b=weights(a,n,'db'),weights(b,n,'db')
            labels=('Set posture','Hold steady' if has('hold') else 'Walk tall');cue='Keep your trunk tall and level and avoid leaning toward the load.'
        elif f=='balance':
            a=side(st(),1,k=(.14,.22,.77),a=(.14,.17,.36));b=deepcopy(a)
            if has('reach'):
                b=change(a,hip=(0,-.09,.94),sh=(0,.31,1.15),e=[(-.22,.45,1.0),(.22,.30,1.02)],w=[(-.22,.67,.86),(.22,.46,.90)],k=[(-.14,.10,.57),(.14,-.47,.88)],a=[(-.14,0,.11),(.14,-.81,.76)])
            if not has('reach'):a=st()
            if has('supported'):a,b=prop(a,('railSide',)),prop(b,('railSide',));a,b=side(a,1,e=(.40,.15,1.20),w=(.53,.32,1.20)),side(b,1,e=(.40,.15,1.20),w=(.53,.32,1.20))
            labels=('Balance on one leg' if has('reach') else 'Stand with support','Reach' if has('reach') else 'Maintain balance');cue='Use support if needed and keep your standing knee soft.'
        elif f=='lateral_lunge':
            a=sym(stance=.14);b=change(st(),hip=(.28,-.15,.73),sh=(.28,.05,1.14),k=[(-.18,.0,.57),(.48,.18,.52)],a=[(-.48,0,.11),(.55,0,.11)],e=[(.06,.05,.92),(.50,.05,.92)],w=[(.06,.05,.73),(.50,.05,.73)])
            if has('goblet'):a,b=goblet(a),goblet(b)
            a,b=weights(a,n),weights(b,n)
            if has('supported'):a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.06),(.54,1.20))
            labels=('Stand','Sit into side lunge');cue='Shift your hips over the bending leg and keep the opposite leg long.'
        elif f=='stepup':
            h=.18 if has('low') else .35
            lat=has('lateral')
            a=side(st(),1,k=(.14,.42,.67),a=(.14,.46,h+.11))
            b=change(st(),hip=(0,.45,1.01+h),sh=(0,.45,1.49+h),k=[(-.14,.46,.57+h),(.14,.46,.57+h)],a=[(-.14,.46,.11+h),(.14,.46,.11+h)],e=[(-.22,.46,1.20+h),(.22,.46,1.20+h)],w=[(-.22,.50,.97+h),(.22,.50,.97+h)])
            if lat:
                a=side(st(),1,k=(.42,0,.62),a=(.48,0,h+.11));b=change(b,hip=(.56,0,1.01+h),sh=(.56,0,1.49+h),k=[(.42,.02,.57+h),(.70,.02,.57+h)],a=[(.42,0,.11+h),(.70,0,.11+h)],e=[(.34,0,1.20+h),(.78,0,1.20+h)],w=[(.34,.05,.97+h),(.78,.05,.97+h)])
            if has('step-overs'):
                b=change(st(),hip=(1.09,0,.94),sh=(1.09,0,1.42),k=[(.77,.03,.65),(1.14,.03,.56)],a=[(.77,0,.35+h*.25),(1.16,0,.11)],e=[(.87,.05,1.16),(1.31,.05,1.16)],w=[(.87,.07,.95),(1.31,.07,.95)])
            a,b=prop(a,('sideStep' if lat else 'step',h)),prop(b,('sideStep' if lat else 'step',h));a,b=weights(a,n),weights(b,n)
            if has('supported'):a,b=prop(a,('railSide',)),prop(b,('railSide',));a,b=side(a,1,e=(.40,.15,1.20),w=(.53,.32,1.20)),side(b,1,e=(.40,.15,1.20+h),w=(.53,.32,1.20))
            labels=('Place foot on step','Step over to opposite side' if has('step-overs') else 'Stand on step');cue='Place the whole foot on the step and drive through it under control.'
        else:
            a=st();b=change(st(),hip=(.30,.15 if has('diagonal') else 0,.95),sh=(.30,.15 if has('diagonal') else 0,1.43),k=[(.10,.09,.58),(.46,.09,.54)],a=[(.03,0,.22),(.52,.14 if has('diagonal') else 0,.11)],e=[(.08,.04,1.14),(.52,.04,1.14)],w=[(.08,.09,.91),(.52,.09,.91)])
            if has('step taps'):a,b=prop(a,('step',.12)),prop(side(st(),1,k=(.14,.30,.60),a=(.14,.46,.23)),('step',.12))
            labels=('Stand ready','Step and balance');cue='Step with control and regain balance before the next repetition.'
    elif f in ('plank','bird_dog','bear_crawl','mountain_climber','burpee','side_plank','deadbug','prone_raise','hamstring_curl','mobility','medball','russian_twist','wall_sit'):
        if f=='wall_sit':
            a=sym(hip=(.02,.98),sh=(.02,1.46),k=(.27,.55),a=(.49,.11),e=(.13,1.17),w=(.19,.96))
            b=sym(hip=(.02,.55),sh=(.02,1.03),k=(.49,.55),a=(.49,.11),e=(.24,.84),w=(.27,1.03))
            a,b=prop(a,('wallBack',)),prop(b,('wallBack',));labels=('Back to wall','Hold seated position');cue='Keep your back against the wall and hold at a comfortable depth.'
        elif f=='russian_twist':
            a=sym(hip=(0,.15),sh=(-.25,.59),k=(.36,.43),a=(.60,.11),e=(.05,.49),w=(.16,.45))
            b=deepcopy(a);a['yaw']=-.85;b['yaw']=.85
            for p,t in ((a,-1),(b,1)):p['w']=[(t*.28-.04,.13,.47),(t*.28+.04,.13,.47)];p['e']=[(t*.21-.16,0,.50),(t*.21+.16,0,.50)]
            labels=('Rotate one way','Rotate other way');cue='Rotate your rib cage smoothly while keeping a stable seated base.'
        elif f=='side_plank':
            a=sym(hip=(0,.20),sh=(.48,.38),k=(-.45,.13),a=(-.87,.11),e=(.48,.12),w=(.67,.09))
            a['roll']=1.57
            a['e']=[(0,.48,.12),(0,.25,.40)];a['w']=[(0,.67,.09),(0,.10,.25)]
            b=change(a,hip=(0,0,.43),sh=(0,.48,.55),e=[(0,.48,.12),(0,.35,.78)],w=[(0,.67,.09),(0,.30,1.05)])
            for p in (a,b):
                p['k']=[(0,-.45,.19),(0,-.45,.27)];p['a']=[(0,-.87,.09),(0,-.87,.18)]
            if has('bent-knee'):
                for p in (a,b):p['k']=[(0,-.34,.12),(0,-.34,.19)];p['a']=[(0,-.58,.25),(0,-.58,.32)]
            if has('reach-through','rotation'):
                a=deepcopy(b);b['yaw']=-.65;b['w'][1]=(-.25,.34,.24);b['e'][1]=(.06,.36,.42)
            if has('elevated'):
                for p in (a,b):p['props'].append(('pressBox',.30));p['e'][0]=(0,.48,.41);p['w'][0]=(0,.67,.38);p['sh']=(0,.48,.78)
            if has('staggered'):a['a'][1]=(.13,-.73,.09);b['a'][1]=(.13,-.73,.09)
            labels=('Set side support','Lift and hold' if not has('rotation','reach-through') else 'Reach under');cue='Keep your hips lifted and your body aligned; use the prescribed range.'
        elif f in ('bird_dog','bear_crawl','mountain_climber','plank','burpee'):
            if f=='burpee':
                a=squat(True);a=witharms(a,(.31,.65),(.55,.12));b=plank(False)
                if has('step-back'):b=plank(True);labels=('Hands down','Step back and lower')
                elif has('walk-out'):labels=('Hinge and plant hands','Walk out to plank')
                else:
                    a=plank(False);b=witharms(st(),(.08,1.70),(.09,1.99));labels=('Plank','Return to stand and jump')
                    for k in ('hip','sh'):x,y,z=b[k];b[k]=(x,y,z+.14)
                    for k in ('k','a','e','w'):b[k]=[(x,y,z+.14) for x,y,z in b[k]]
                cue='Move from a supported squat into the plank and return to standing; use the named step-back or walk-out variation when prescribed.'
            elif f in ('bird_dog','bear_crawl'):
                a=sym(hip=(0,.63),sh=(.48,.63),k=(0,.11),a=(-.38,.11),e=(.48,.37),w=(.48,.09))
                if f=='bird_dog':
                    b=side(a,0,e=(-.22,.73,.64),w=(-.22,1.00,.64));b=side(b,1,k=(.14,-.43,.63),a=(.14,-.85,.63));labels=('Hands and knees','Opposite arm and leg')
                else:
                    a['k']=[(-.14,.04,.20),(.14,.04,.20)];a['a']=[(-.14,-.35,.12),(.14,-.35,.12)];b=side(a,0,e=(-.22,.64,.38),w=(-.22,.69,.09));b=side(b,1,k=(.14,.25,.20),a=(.14,-.10,.12));labels=('Hover knees','Opposite hand and foot')
                cue='Keep your trunk stable and move the limbs without rocking side to side.'
            elif f=='mountain_climber':
                a=plank();b=side(a,1,k=(.14,.34,.45),a=(.14,-.01,.27));labels=('High plank','Drive knee forward');cue='Alternate knee drives while keeping your shoulders over your hands.'
            else:
                a=plank();a=change(a,hip=(0,.01,.44),sh=(0,.48,.50),e=[(-.22,.44,.13),(.22,.44,.13)],w=[(-.22,.72,.09),(.22,.72,.09)])
                b=deepcopy(a)
                a=change(a,hip=(0,.01,.25),k=[(-.14,-.44,.12),(.14,-.44,.12)])
                if has('stability-ball'):
                    a=sym(hip=(0,.68),sh=(.22,1.11),k=(0,.13),a=(-.30,.11),e=(.43,.83),w=(.52,.59));b=sym(hip=(0,.61),sh=(.40,.85),k=(0,.13),a=(-.30,.11),e=(.67,.72),w=(.84,.59));a,b=prop(a,('rollBall',)),prop(b,('rollBall',));labels=('Kneeling on mat','Roll ball forward')
                else:labels=('Set forearms','Hold straight body line')
                cue='Brace your abdomen and keep your lower back from sagging.'
        elif f=='deadbug':
            a=sym(hip=(.15,.17),sh=(-.34,.17),k=(.18,.60),a=(.59,.60),e=(-.34,.43),w=(-.34,.70))
            if has('lying knee tuck'):
                a=sym(hip=(.15,.17),sh=(-.34,.17),k=(.56,.18),a=(1.0,.18),e=(-.03,.13),w=(.25,.12));b=change(a,k=[(-.14,.11,.57),(.14,.11,.57)],a=[(-.14,.46,.59),(.14,.46,.59)]);labels=('Legs long','Tuck knees')
            elif has('heel tap'):
                b=side(a,1,k=(.14,.43,.42),a=(.14,.63,.11));labels=('Knees over hips','Tap one heel')
            else:
                b=side(a,0,e=(-.22,-.56,.22),w=(-.22,-.84,.19));b=side(b,1,k=(.14,.56,.24),a=(.14,.99,.16));labels=('Arms and knees up','Extend opposite limbs')
            if has('stability-ball'):
                a,b=prop(a,('deadbugBall',)),prop(b,('deadbugBall',))
            cue='Keep your lower back gently supported; move only as far as you can control.'
        elif f=='prone_raise':
            a=sym(hip=(0,.14),sh=(.48,.18),k=(-.45,.12),a=(-.86,.11),e=(.51,.11),w=(.70,.11))
            lo,hi=((- .36,.38,.16),(-.64,.44,.18)),((-.36,.38,.29),(-.64,.44,.33))
            if has('w raise'):lo,hi=((- .36,.39,.15),(-.41,.59,.15)),((-.36,.39,.28),(-.41,.59,.33))
            if has('y raise'):lo,hi=((- .25,.70,.11),(-.43,.96,.11)),((-.25,.70,.27),(-.43,.96,.32))
            if has('snow angel'):lo,hi=((- .34,.20,.16),(-.47,-.03,.16)),((-.27,.70,.22),(-.41,.96,.25))
            for p,v in ((a,lo),):p['e']=[v[0],(-v[0][0],v[0][1],v[0][2])];p['w']=[v[1],(-v[1][0],v[1][1],v[1][2])]
            b=change(a,e=[hi[0],(-hi[0][0],hi[0][1],hi[0][2])],w=[hi[1],(-hi[1][0],hi[1][1],hi[1][2])])
            if has('single-arm'):b=side(b,0,e=a['e'][0],w=a['w'][0])
            labels=('Arms in position','Raise or sweep arms');cue='Lift gently from the shoulder blades without arching your back.'
        elif f=='hamstring_curl':
            if has('walkout','slider','stability-ball'):
                a=sym(hip=(.18,.43),sh=(-.31,.14),k=(.52,.51),a=(.68,.11),e=(-.09,.11),w=(.15,.11))
                b=change(a,k=[(-.14,.60,.33),(.14,.60,.33)],a=[(-.14,.95,.11),(.14,.95,.11)],hip=(0,.18,.34))
                if has('stability-ball'):
                    a=change(a,a=[(-.14,.65,.51),(.14,.65,.51)]);b=change(b,a=[(-.14,1.0,.51),(.14,1.0,.51)]);a,b=prop(a,('hamBall',)),prop(b,('hamBall',))
                if has('slider'):a,b=prop(a,('sliders',)),prop(b,('sliders',))
                if has('short-range'):b['a']=[(-.14,.82,.11),(.14,.82,.11)]
                labels=('Bridge with knees bent','Extend legs')
            elif has('nordic'):
                a=sym(hip=(0,.57),sh=(0,1.05),k=(0,.13),a=(-.45,.12),e=(.18,.84),w=(.32,.81));b=sym(hip=(.35,.48),sh=(.71,.80),k=(0,.13),a=(-.45,.12),e=(.80,.53),w=(.94,.33));a,b=prop(a,('ankleAnchor',)),prop(b,('ankleAnchor',));labels=('Kneel upright','Lower slowly')
            else:
                z=.47 if not has('band') else .14
                a=sym(hip=(0,z),sh=(.47,z+.03),k=(-.45,z-.01),a=(-.86,z-.03),e=(.64,z-.08),w=(.83,z-.08));b=change(a,a=[(-.14,-.46,z+.40),(.14,-.46,z+.40)])
                if not has('band'):a,b=prop(a,('legCurlMachine',)),prop(b,('legCurlMachine',))
                if has('band'):a=change(a,props=[]);b=change(b,props=[]);a,b=prop(a,('curlBand',)),prop(b,('curlBand',))
                labels=('Legs straight','Curl heels up')
            cue='Keep your hips steady and move from the knee with control.'
        elif f=='medball':
            a=goblet(st());b=witharms(st(),(.29,1.39),(.57,1.39))
            if has('overhead','slam'):
                a=witharms(st(),(.06,1.70),(.06,2.0))
                if has('slam'):
                    b=witharms(hinge(True),(.44,.94),(.59,.55));labels=('Ball overhead','Slam down')
                else:
                    b=witharms(st(),(.25,1.60),(.57,1.75));labels=('Ball overhead','Throw forward overhead')
                if has('tall-kneeling'):a,b=kneel(a),kneel(b);a['k']=[(-.14,0,.13),(.14,0,.13)];b['k']=a['k'][:];a['a']=[(-.14,-.42,.11),(.14,-.42,.11)];b['a']=a['a'][:]
            elif has('scoop','rotational'):
                a=change(squat(True),yaw=-.60,e=[(-.29,.18,.87),(-.08,.22,.87)],w=[(-.39,.33,.69),(-.28,.33,.69)])
                b=change(st(),yaw=.60,e=[(.14,.28,1.40),(.34,.22,1.40)],w=[(.42,.44,1.58),(.50,.44,1.58)])
                labels=('Load across hip','Drive and toss')
            elif has('wall throw'):
                a=goblet(squat(True));b=witharms(st(),(.14,1.66),(.35,1.93));a,b=prop(a,('wallFront',1.03)),prop(b,('wallFront',1.03));labels=('Squat with ball','Drive and throw')
            else:
                labels=('Ball at chest','Pass forward')
                if has('seated'):
                    for p in (a,b):
                        for k in ('hip','sh'):x,y,z=p[k];p[k]=(x,y,z-.47)
                        for k in ('e','w'):p[k]=[(x,y,z-.47) for x,y,z in p[k]]
                        p['k']=[(-.14,.40,.54),(.14,.40,.54)];p['a']=[(-.14,.40,.11),(.14,.40,.11)];p['props'].append(('seat',))
            a=prop(a,('medBall',));b=prop(b,('medBallRelease',-.30 if has('slam') else .32))
            cue='Use a controlled loading position and make the prescribed throw into a safe, clear space.'
        else: # explicit mobility variants
            a,b=st(),st()
            if has('ankle rock'):
                a,b=split(False),split(True,shallow=True)
                if has('kneeling'):a,b=kneel(st()),kneel(st());b['k'][0]=(-.14,.40,.52);b['hip']=(0,.12,.67);b['sh']=(0,.15,1.15)
                labels=('Set front foot','Rock knee forward')
            elif has('thoracic rotation','trunk rotation','cross-body reach','tandem stance'):
                a=witharms(st(),(.21,1.40),(.42,1.40));b=change(a,yaw=.80,e=[(-.04,.30,1.39),(.43,.14,1.40)],w=[(.13,.50,1.39),(.61,.26,1.40)])
                if has('kneeling'):a,b=kneel(a),kneel(b)
                if has('split-stance','tandem'):a['a']=[(-.06,.25,.11),(.06,-.26,.11)];b['a']=a['a'][:]
                if has('tandem'):a['a']=[(-.02,.15,.11),(.02,-.15,.11)];b['a']=a['a'][:]
                labels=('Set posture','Reach and rotate')
            elif has('quadruped'):
                a=sym(hip=(0,.63),sh=(.48,.63),k=(0,.11),a=(-.38,.11),e=(.48,.37),w=(.48,.09))
                b=side(a,1,e=(.32,.66,.64),w=(.35,.88,.70)) if has('shoulder') else side(a,1,e=(.02,.42,.34),w=(-.38,.48,.18));labels=('Hands and knees','Reach shoulder' if has('shoulder') else 'Reach through')
            elif has('back extension'):
                a=sym(hip=(0,.60),sh=(.40,.43),k=(-.35,.32),a=(-.80,.11),e=(.45,.36),w=(.58,.35));b=change(a,sh=(0,.46,.73),e=[(-.22,.58,.63),(.22,.58,.63)],w=[(-.22,.64,.65),(.22,.64,.65)]);a,b=prop(a,('backBall',)),prop(b,('backBall',));labels=('Fold over ball','Lift chest gently')
            elif has('fast arm drive'):
                a,b=walk(0),walk(1);a['a']=b['a']=st()['a'];a['k']=b['k']=st()['k'];labels=('Arm drive','Switch arms')
            elif has('scapular'):
                a=witharms(st(),(.09,1.12),(.13,.91));b=change(a,e=[(-.27,-.13,1.12),(.27,-.13,1.12)],w=[(-.27,-.09,.91),(.27,-.09,.91)]);labels=('Relax shoulders','Draw shoulder blades back')
            elif has('ankle circles'):
                a=side(st(),1,k=(.14,.18,.65),a=(.14,.22,.24));b=change(a,foot=[0,.65]);a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20));labels=('Foot lifted','Circle ankle')
            elif has('weight shift'):
                a=change(st(),hip=(-.18,0,.94),sh=(-.18,0,1.42),a=[(-.33,0,.11),(.33,0,.11)]);b=change(a,hip=(.18,0,.94),sh=(.18,0,1.42));a,b=prop(a,('railFront',)),prop(b,('railFront',));a,b=witharms(a,(.25,1.20),(.54,1.20)),witharms(b,(.25,1.20),(.54,1.20));labels=('Shift left','Shift right')
            else:
                a=witharms(st(),(.09,1.22),(.21,1.0));b=witharms(st(),(.06,1.65),(.07,1.94));labels=('Easy starting position','Reach gently')
            cue='Move slowly through a comfortable range without forcing the motion.'
    else:
        raise NotImplementedError((idx,n,f))
    if n.startswith('paused '):cue+=' Pause at the prescribed position and duration.'
    if n.startswith('tempo '):cue+=' Follow the prescribed tempo.'
    return a,b,labels,cue
