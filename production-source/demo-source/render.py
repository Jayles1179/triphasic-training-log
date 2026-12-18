"""CGA original procedural demonstration renderer. No imported meshes, footage, images,
logos, or third-party exercise media. Coordinates are meters in a right-handed frame:
x is lateral, y forward, z vertical. This is a coaching illustration, not mocap.
"""
import math, os, json, hashlib, concurrent.futures, pathlib, argparse
from PIL import Image, ImageDraw, ImageFont
from catalog import CAT
from math import sin,cos,pi
W,H=480,270
BG=(13,17,23); FLOOR=(27,34,43); ORANGE=(255,126,48); SKIN=(212,159,120); SHIRT=(71,126,158); PANTS=(64,76,96); METAL=(141,156,169); DARK=(17,23,30)
def v(x=0,y=0,z=0):return (x,y,z)
def add(a,b):return tuple(x+y for x,y in zip(a,b))
def sub(a,b):return tuple(x-y for x,y in zip(a,b))
def mul(a,k):return tuple(x*k for x in a)
def mix(a,b,t):return add(mul(a,1-t),mul(b,t))
def norm(a):return math.sqrt(sum(x*x for x in a))
def unit(a):return mul(a,1/max(.00001,norm(a)))
def smooth(t):return t*t*(3-2*t)
def wave(t):return (1-cos(2*pi*t))/2
def phase(t):return 'START' if t<.08 else 'MOVE' if t<.44 else 'FINISH' if t<.61 else 'RETURN'
def side(a,s,d):return add(a,v(s*d,0,0))
def bend(a,b,l1,l2,direction):
    # Solve a two-link chain; clamp extension and choose the anatomical bend plane.
    delta=sub(b,a);dist=norm(delta);u=unit(delta)
    if dist<.0001:return add(a,mul(direction,l1))
    d=min(dist,l1+l2-.0001);along=(l1*l1-l2*l2+d*d)/(2*d);h=math.sqrt(max(0,l1*l1-along*along))
    q=sub(direction,mul(u,sum(x*y for x,y in zip(direction,u))))
    if norm(q)<.001:q=v(1,0,0)
    return add(add(a,mul(u,along)),mul(unit(q),h))
class Scene:
    def __init__(self):self.lines=[];self.balls=[];self.boxes=[];self.pose=None;self.caption='';self.cam=.65
    def line(self,a,b,r=.028,c=METAL):self.lines.append((a,b,r,c))
    def ball(self,a,r=.10,c=ORANGE):self.balls.append((a,r,c))
    def box(self,a,b,c=METAL):self.boxes.append((a,b,c))
    def bench(self,y0=-.75,y1=.25,z=.49,x=.28):
        self.box(v(-x,y0,z-.064),v(x,y1,z), (74,85,96))
        for y in (y0+.12,y1-.12):self.line(v(0,y,z-.05),v(0,y,.06),.035);self.line(v(-.34,y,.06),v(.34,y,.06),.03)
    def platform(self,x0=-.39,x1=.39,y0=.25,y1=.8,z=.27):self.box(v(x0,y0,0),v(x1,y1,z),(104,116,126))
    def wall(self,y=.68):
        self.box(v(-.9,y,0),v(.9,y+.035,2.3),(49,60,71))
    def rail(self,x=-.58,y=.15):
        self.line(v(x,y,.03),v(x,y,1.1),.035);self.line(v(x,y,1.1),v(x,y+.55,1.1),.035)
    def rack(self,z=1.6):
        for x in (-.7,.7):self.line(v(x,-.25,0),v(x,-.25,z+.35),.032);self.line(v(x,-.25,z),v(x,.1,z),.035)
    def bar(self,a,b,plates=True):
        c=mix(a,b,.5);u=unit(sub(b,a));self.line(add(c,mul(u,-.87)),add(c,mul(u,.87)),.018)
        if plates:
            for s in [-1,1]:
                p=add(c,mul(u,.73*s));self.line(add(p,mul(u,-.035)),add(p,mul(u,.035)),.155,(79,89,103));self.ball(add(p,mul(u,.045*s)),.035,ORANGE)
    def person(self,h,s,feet,hands=None,knees=None,elbows=None,head=None,hipaxis=v(1),shoulderaxis=None,footdir=v(0,1,0),floor=False):
        shoulderaxis=shoulderaxis or hipaxis
        hh=[add(h,mul(hipaxis,i*.14)) for i in (-1,1)];ss=[add(s,mul(shoulderaxis,i*.205)) for i in (-1,1)]
        hands=hands or [add(q,v(0,.03,-.51)) for q in ss]
        knees=knees or [bend(q,f,.44,.44,v(0,1,0)) for q,f in zip(hh,feet)]
        elbows=elbows or [bend(q,w,.32,.29,v(i*.45,-.9,-.25)) for i,q,w in zip((-1,1),ss,hands)]
        head=head or add(s,mul(unit(sub(s,h)),.24))
        self.pose=dict(h=h,s=s,hh=hh,ss=ss,feet=feet,knees=knees,elbows=elbows,hands=hands,head=head,footdir=footdir)
    def load(self,load,where=None):
        if not load or load=='body' or not self.pose:return
        p=self.pose;h=p['h'];s=p['s'];hands=p['hands'];a,b=hands
        if load.startswith('bar') or load in ('safety-bar','hex'):
            if load in ('bar-back','safety-bar'):a=add(s,v(-.34,-.09,.045));b=add(s,v(.34,-.09,.045))
            if load=='hex':
                c=mix(a,b,.5);z=c[2];y=c[1];self.line(v(-.62,y-.36,z),v(.62,y-.36,z));self.line(v(-.62,y+.36,z),v(.62,y+.36,z));self.line(v(-.62,y-.36,z),v(-.62,y+.36,z));self.line(v(.62,y-.36,z),v(.62,y+.36,z));self.ball(v(-.75,y,z),.13,METAL);self.ball(v(.75,y,z),.13,METAL)
            else:self.bar(a,b)
        elif load in ('goblet','kb-goblet'):
            c=mix(a,b,.5)
            if load=='goblet':
                self.line(add(c,v(0,0,-.10)),add(c,v(0,0,.10)),.025);self.ball(add(c,v(0,0,-.12)),.073,METAL);self.ball(add(c,v(0,0,.12)),.073,METAL)
            else:self.ball(add(c,v(0,0,-.08)),.10,ORANGE);self.line(add(c,v(-.07,0,.015)),add(c,v(.07,0,.015)),.025,METAL)
        elif load=='sandbag':
            c=mix(a,b,.5);self.line(add(c,v(-.22,.03,0)),add(c,v(.22,.03,0)),.13,(111,104,84))
        elif load.startswith('db') or load=='kb':
            for i,q in enumerate(hands):
                if load=='db-one' and i==0:continue
                if load=='kb':self.ball(add(q,v(0,0,-.09)),.087,ORANGE);self.line(q,add(q,v(0,0,-.055)),.024,METAL)
                else:
                    self.line(add(q,v(-.095,0,0)),add(q,v(.095,0,0)),.019);self.ball(add(q,v(-.108,0,0)),.065,METAL);self.ball(add(q,v(.108,0,0)),.065,METAL)
    def cable(self,a,b,band=False):
        self.line(a,b,.013,ORANGE if band else METAL);self.line(v(a[0],a[1],0),v(a[0],a[1],max(a[2],1.95)),.032,(85,96,109));self.ball(a,.045,METAL)

def st(q,h=v(0,0,.99),s=None,feet=None,hands=None,knees=None,elbows=None,**kwargs):
    s=s or add(h,v(0,0,.52));feet=feet or [v(-.16,0,.085),v(.16,0,.085)]
    q.person(h,s,feet,hands,knees,elbows,**kwargs)
def rackhands(s,load):
    if load in ('bar-back','safety-bar'):return [add(s,v(i*.34,-.04,.05)) for i in (-1,1)]
    if load in ('bar-front','db-front'):return [add(s,v(i*.23,.15,.025)) for i in (-1,1)]
    if load in ('goblet','kb-goblet','sandbag'):return [add(s,v(i*.09,.25,-.17)) for i in (-1,1)]
    if load in ('db','db-one'):return [add(s,v(i*.24,0,-.50)) for i in (-1,1)]
    return [add(s,v(i*.21,.36,-.19)) for i in (-1,1)]
def squat_pose(q,u,r,x=0,y=0,lift=0):
    deep=.35 if r.get('short') else .46;h=v(x,y-.21*u,.99-deep*u+lift);s=add(h,v(0,.18*u,.52-.045*u));w=.24 if r.get('wide') else .17;feet=[v(x+i*w,y,.085+lift) for i in (-1,1)];hands=rackhands(s,r.get('load'))
    if r.get('supported'):hands=[v(x+i*.23,y+.45,1.08) for i in (-1,1)]
    st(q,h,s,feet,hands);q.load(r.get('load'))

def scene(r,t):
    q=Scene();n=r.get('name','').lower();f=r['family'];a=r.get('action','');load=r.get('load','body');u=wave(t);cad=r.get('cadence');q.caption=phase(t)
    if cad=='pause':u=sin(pi*min(1,t/.36)/2)**2 if t<.36 else 1 if t<.65 else cos(pi*(t-.65)/.35/2)**2
    elif cad=='tempo':u=smooth(min(t/.62,1)) if t<.62 else 1-smooth((t-.62)/.38)
    if f in ('squat','squatcalf'):
        if f=='squatcalf':u=wave(min(t/.68,1));lift=.13*wave((t-.68)/.32) if t>.68 else 0
        else:lift=0
        squat_pose(q,u,r,lift=lift)
        if r.get('box'):q.platform(-.30,.30,-.70,-.15,.48);q.caption='TOUCH, THEN STAND'
        if r.get('pins'):q.rack(1.0)
        if r.get('supported'):q.rail(-.48,.35)
    elif f=='lunge':
        lateral=r.get('lateral');split=r.get('split');step=1 if split else min(1,u*2);span=.43*step;h=v((-.28*u if lateral else 0),-.03 if lateral else -.16*step,.99-(.28 if r.get('short') else .39)*u);s=add(h,v(0,.10*u,.51));feet=[v(-.17-(.47*step if lateral else 0),0 if lateral else .28*step,.085),v(.17,0 if lateral else -.56*step,.085+(.27 if r.get('rear_elevated') else .07*u))];
        if not split and not lateral and not r.get('reverse'):feet=[v(-.17,.56*step,.085),v(.17,0,.085)]
        if r.get('jump'):
            swap=cos(2*pi*t);feet=[v(-.17,.40*swap,.085+.20*abs(sin(2*pi*t))),v(.17,-.40*swap,.085+.20*abs(sin(2*pi*t)))];h=v(0,0,.86+.29*abs(sin(2*pi*t)))
            s=add(h,v(0,.04,.52))
        st(q,h,s,feet,rackhands(s,load));q.load(load)
        if r.get('rear_elevated'):q.platform(-.02,.43,-.87,-.40,.28)
        if r.get('supported'):q.rail(-.53,.2);q.pose['hands'][0]=v(-.53,.31,1.10);q.pose['elbows'][0]=bend(q.pose['ss'][0],q.pose['hands'][0],.32,.29,v(-.4,-.9,0))
    elif f=='hinge':
        dead=r.get('deadlift');single=r.get('single');u=1-u if dead else u;width=.39 if r.get('sumo') or 'wide' in n else .17;depth=(.39 if dead else .17)*u;h=v(0,-.28*u,.99-depth);s=add(h,v(0,.44*u,.52-.26*u));feet=[v(-width,0,.085),v(width,-.27*u if r.get('kickstand') else -.79*u if single else 0,.085+.58*u if single else .085)];
        if r.get('deficit'):h=add(h,v(0,0,.10));s=add(s,v(0,0,.10));feet=[add(p,v(0,0,.10)) for p in feet];q.platform(-.37,.37,-.28,.31,.10)
        wristz=max(.18 if dead else .45,s[2]-(.60 if dead else .52));wristz=max(.50,wristz) if r.get('block') else wristz;hands=[v(i*(.25 if r.get('sumo') else .27),s[1]+.06,wristz) for i in (-1,1)]
        if load in ('bar-back','safety-bar'):hands=rackhands(s,load)
        if 'balance reach' in n:hands=[add(s,v(i*.19,.35*u,-.48*(1-u)-.21*u)) for i in (-1,1)]
        if load=='kb':hands=[v(i*.065,s[1]+.06,wristz) for i in (-1,1)]
        if load in ('band-back','cable-back'):hands=[v(i*.065,h[1]+.23,h[2]-.18) for i in (-1,1)];q.cable(v(0,-1,.12),mix(*hands,.5),load=='band-back')
        st(q,h,s,feet,hands)
        if single:q.pose['knees'][1]=mix(q.pose['hh'][1],feet[1],.50)
        if load=='kb':q.ball(add(mix(*hands,.5),v(0,0,-.075)),.09,ORANGE);q.line(hands[0],hands[1],.019)
        else:q.load(load)
        if r.get('block'):q.platform(-.99,-.47,-.17,.45,.31);q.platform(.47,.99,-.17,.45,.31)
        if r.get('supported'):q.rail(-.56,.4);q.pose['hands'][0]=v(-.56,.50,1.10);q.pose['elbows'][0]=bend(q.pose['ss'][0],q.pose['hands'][0],.32,.29,v(-.4,-.9,0))
    elif f=='swing':
        h=v(0,-.26*(1-u),.99-.15*(1-u));s=add(h,v(0,.39*(1-u),.51-.23*(1-u)));hh=add(s,v(0,.45*u-.15*(1-u),-.49*(1-u)-.06*u));hands=[side(hh,i,.07) for i in (-1,1)];
        if r.get('high'):hands=[add(s,v(i*.08,.21,-.42*(1-u)+.09*u)) for i in (-1,1)]
        st(q,h,s,hands=hands);q.load(load)
    elif f=='clean':
        # Hinge/load, full extension, catch, recover; not a slow arm curl.
        if t<.24:prep=sin(pi*t/.24/2);ext=0;catch=0
        elif t<.42:prep=1-smooth((t-.24)/.18);ext=sin(pi*(t-.24)/.18);catch=0
        elif t<.65:prep=.14;ext=0;catch=smooth((t-.42)/.23)
        else:prep=0;ext=0;catch=1-smooth((t-.65)/.35)
        if n in ('power clean','benchmark — power clean heavy single'):prep=max(prep,1-smooth(min(1,t/.24))) if t<.24 else prep
        if 'below-knee' in n:prep=min(1,prep*1.24)
        if 'tall clean' in n:prep=0
        h=v(0,-.20*prep,.99-(.33 if n in ('power clean','benchmark — power clean heavy single') else .17)*prep-.13*catch+.11*ext);s=add(h,v(0,.33*prep,.52-.15*prep));z=s[2]-.49*(1-catch);y=s[1]+.12+.09*catch
        if r.get('catch') in ('oh','snatch-balance'):z=s[2]-.49+1.02*catch
        if r.get('catch')=='high':z=s[2]-.49+.49*catch
        hands=[v(i*(.40 if r.get('catch') in ('oh','snatch-balance') else .26),y,z) for i in (-1,1)];st(q,h,s,[v(-.2,0,.085+.11*ext),v(.2,0,.085+.11*ext)],hands);q.load('bar' if load=='bar-back' else load)
        q.caption='LOAD · EXTEND · CATCH'
        if r.get('catch')=='snatch-balance':
            q.lines=[];q.balls=[];h=v(0,0,.99-.42*u);s=add(h,v(0,.12*u,.52));hands=[add(s,v(i*.43,-.09*(1-u),.05+.51*u)) for i in (-1,1)];st(q,h,s,[v(-.25,0,.085),v(.25,0,.085)],hands);q.load('bar')
        elif r.get('catch')=='front' and t>.65:
            q.lines=[];q.balls=[];h=v(0,0,.99-.14*(1-smooth((t-.65)/.35)));s=add(h,v(0,0,.52));hands=[add(s,v(i*.23,.15,.04)) for i in (-1,1)];st(q,h,s,hands=hands);q.load(load)
    elif f=='press':
        if r.get('thruster'):dip=wave(min(1,t/.49));p=sin(pi*min(1,max(0,(t-.40)/.60)))**2
        elif r.get('dip'):
            dip=.25*wave(min(1,t/.34));p=sin(pi*min(1,max(0,(t-.23)/.77)))**2
            if r.get('jerk'):dip+=.23*wave(min(1,max(0,(t-.40)/.21)))
        else:dip=0;p=u
        h=v(0,-.15*dip,.99-.45*dip);s=add(h,v(0,.12*dip,.52));feet=[v(-.17,0,.085),v(.17,0,.085)]
        if r.get('seated'):h=v(0,-.11,.56);s=add(h,v(0,0,.52));feet=[v(-.19,.33,.085),v(.19,.33,.085)];q.bench(-.41,.16,.50)
        if r.get('kneeling'):h=v(0,-.1,.56);s=add(h,v(0,0,.52));feet=[v(-.17,.35,.085),v(.17,-.46,.075)]
        hands=[add(s,v(i*.25,.15*(1-p),.025+.54*p)) for i in (-1,1)]
        if r.get('singlearm') or load=='db-one':hands[0]=add(s,v(-.25,.05,-.51))
        if load=='landmine':hands=[add(s,v(-.22,.05,-.45)),add(s,v(.18,.18+.36*p,.09+.28*p))];q.line(v(.17,1.3,.045),hands[1],.026,METAL);q.ball(hands[1],.085,METAL)
        st(q,h,s,feet,hands,knees=[v(-.17,.34,.53),v(.17,-.10,.085)] if r.get('kneeling') else None);q.load(load if load!='landmine' else None)
    elif f=='bench':
        height=.13 if r.get('floor') else .52;incl=.34 if r.get('incline') else 0;h=v(0,.18,height+.10);s=v(0,-.32,height+.10+incl);feet=[v(-.25,.65,.085),v(.25,.65,.085)]
        if r.get('ball'):q.ball(v(0,-.13,.30),.30,(78,104,123))
        elif not r.get('floor'):
            q.bench(-.27,.52,height);q.line(v(0,-.63,height+incl),v(0,.10,height),.075,(74,85,96))
        width=.15 if r.get('close') or 'close-grip' in n else .32
        hands=[add(s,v(i*width,.15,.16+.43*(1-u))) for i in (-1,1)]
        if r.get('extension'):hands=[add(s,v(i*.17,-.31*u,.55-.22*u)) for i in (-1,1)]
        if r.get('pullover'):hands=[add(s,v(i*.07,-.62*u,.58-.40*u)) for i in (-1,1)]
        q.person(h,s,feet,hands,head=add(s,v(0,-.22,.035)),footdir=v(0,1,0))
        if r.get('neutral'):
            for qh in hands:q.line(add(qh,v(0,-.095,0)),add(qh,v(0,.095,0)),.019);q.ball(add(qh,v(0,-.108,0)),.065,METAL);q.ball(add(qh,v(0,.108,0)),.065,METAL)
        else:q.load(load)
        if r.get('board'):q.box(v(-.17,-.24,s[2]+.08),v(.17,.05,s[2]+.16),(150,121,80))
        if r.get('pins'):q.rack(s[2]+.27)
    elif f=='pushup':
        handz=1.45 if r.get('wall') else .76 if r.get('highincline') else .49 if r.get('incline') else .075
        footz=.44 if r.get('decline') else .085
        if r.get('wall'):
            feet=[v(-.16,-.63,.085),v(.16,-.63,.085)]
            s=v(0,-.48+.28*u,1.45);h=v(0,-.58+.12*u,.98);hands=[v(i*.26,.06,1.45) for i in (-1,1)]
            q.wall(.09)
        else:
            shoulderz=handz+.56-.39*u
            # Ankles, hips and shoulders lie on one line, with constant segment length.
            reach=1.33;horizontal=math.sqrt(max(.34,reach*reach-(shoulderz-footz)**2))
            s=v(0,.05+.09*u,shoulderz);feet=[v(i*.145,s[1]-horizontal,footz) for i in (-1,1)]
            h=mix(mix(*feet,.5),s,.62);hands=[v(i*(.11 if 'close-grip' in n else .255),.11,handz) for i in (-1,1)]
            if r.get('incline'):q.platform(-.52,.52,.02,.59,handz-.03)
            elif r.get('decline'):q.platform(-.35,.35,feet[0][1]-.29,feet[0][1]+.18,footz-.03)
        knees=[mix(v(i*.14,h[1],h[2]),feet[j],.50) for j,i in enumerate((-1,1))]
        if r.get('knee'):
            feet=[v(-.15,-.97,.15),v(.15,-.97,.15)];knees=[v(i*.145,-.60,.085) for i in (-1,1)];s=v(0,.09,.63-.36*u);h=mix(mix(*knees,.5),s,.43)
        if r.get('pike'):
            h=v(0,-.56,.94);s=v(0,-.02,.62-.32*u);feet=[v(i*.15,-.91,.085) for i in (-1,1)];knees=[mix(v(i*.14,h[1],h[2]),feet[j],.50) for j,i in enumerate((-1,1))]
        if 'plyo' in n:
            flight=.12*max(0,sin(2*pi*(t-.48))) if .48<t<.96 else 0;hands=[add(p,v(0,0,flight)) for p in hands];h=add(h,v(0,0,flight*.65));s=add(s,v(0,0,flight))
        if 'hand-release' in n and u>.85:hands=[add(p,v(0,-.10,.035)) for p in hands]
        if 'single-arm' in n:hands[0]=v(-.22,-.35,1.0)
        q.person(h,s,feet,hands,knees=knees,footdir=v(0,1,-.5 if not r.get('wall') else 0))
        if r.get('band'):
            left=add(s,v(-.18,-.07,.07));right=add(s,v(.18,-.07,.07));q.line(hands[0],left,.018,ORANGE);q.line(left,right,.018,ORANGE);q.line(right,hands[1],.018,ORANGE)
    elif f=='row':
        seated=r.get('seated');standing=load.startswith('cable') or load=='band';h=v(0,-.28,.97);s=add(h,v(0,.45,.25));feet=[v(-.19,0,.085),v(.19,0,.085)];hands=[add(s,v(i*.25,.05-.18*u,-.53+.42*u)) for i in (-1,1)]
        if seated:h=v(0,-.45,.47);s=add(h,v(0,.04,.52));feet=[v(-.16,.42,.13),v(.16,.42,.13)];hands=[add(s,v(i*.13,.48-.34*u,-.27)) for i in (-1,1)];q.bench(-.70,-.27,.40)
        elif standing:h=v(0,0,.99);s=add(h,v(0,0,.52));hands=[add(s,v(i*.18,.50-.40*u,-.23)) for i in (-1,1)]
        elif r.get('chest'):h=v(0,-.25,.67);s=v(0,.10,1.05);q.line(v(0,-.42,.65),v(0,.35,1.04),.072,(85,94,105));q.line(v(0,-.3,0),v(0,-.3,.65),.045);q.line(v(0,.19,0),v(0,.19,.90),.045)
        elif r.get('support'):
            q.bench(-.50,.52,.56,x=.24);feet=[v(-.16,-.45,.61),v(.43,-.2,.085)];hands[0]=v(-.18,.31,.57)
        if standing:
            q.cable(v(0,.85,.75 if seated else 1.19),hands[1] if load=='cable-one' else mix(hands[0],hands[1],.5),load=='band')
            if load=='cable-one':hands[0]=add(s,v(-.25,0,-.45))
        if r.get('chest') and load=='db-one':hands[0]=add(s,v(-.23,.03,-.49))
        q.person(h,s,feet,hands,knees=[v(-.16,-.29,.62),bend(add(h,v(.14,0,0)),feet[1],.44,.44,v(0,1,0))] if r.get('support') else None);q.load(load)
    elif f=='inverted':
        feet=[v(-.13,-1.03,.085),v(.13,-1.03,.085)];s=v(0,.14-.13*u,.61+.37*u);h=mix(mix(*feet,.5),s,.63);hands=[v(i*.30,.09,1.13) for i in (-1,1)];q.rack(1.13)
        knees=[mix(add(h,v(i*.14,0,0)),feet[j],.5) for j,i in enumerate((-1,1))]
        if load=='rings':
            for p in hands:q.line(p,add(p,v(0,0,.76)),.015,ORANGE);q.ball(p,.06,METAL)
        else:q.bar(*hands,plates=False)
        q.person(h,s,feet,hands,knees=knees)
    elif f=='pullup':
        hands=[v(i*(.175 if n=='chin-up' else .30),0,2.10) for i in (-1,1)];h=v(0,0,.97+.41*u);s=add(h,v(0,0,.52));feet=[v(i*.14,0,.08+.41*u) for i in (-1,1)];knees=None
        if 'knee raise' in n:h=v(0,0,.97);s=add(h,v(0,0,.52));feet=[v(i*.14,.46*u,.10+.55*u) for i in (-1,1)];knees=[v(i*.14,.43*u,.51+.31*u) for i in (-1,1)]
        q.rack(2.10);q.bar(*hands,plates=False);q.person(h,s,feet,hands,knees=knees)
        if 'assisted' in n:q.line(v(0,0,2.10),mix(feet[0],feet[1],.5),.018,ORANGE)
    elif f=='dip':
        h=v(0,0,.89-.28*u);s=add(h,v(0,.12*u,.52));feet=[v(i*.13,-.28,.19-.07*u) for i in (-1,1)];hands=[v(i*.31,0,1.03) for i in (-1,1)];
        for i in (-1,1):q.line(v(i*.31,-.39,1.03),v(i*.31,.34,1.03),.028);q.line(v(i*.31,-.34,0),v(i*.31,-.34,1.03),.04)
        q.person(h,s,feet,hands)
    elif f=='latpull':
        h=v(0,0,.55);s=add(h,v(0,0,.52));feet=[v(-.20,.33,.085),v(.20,.33,.085)];hands=[v(i*(.25 if 'neutral' in n else .36),.14,s[2]+.57-.53*u) for i in (-1,1)];q.bench(-.29,.18,.48);q.cable(v(0,.35,2.03),mix(*hands,.5),load=='band');
        if r.get('singlearm'):hands[0]=add(s,v(-.21,.07,-.42))
        q.person(h,s,feet,hands);q.line(hands[0],hands[1],.020)
    elif f in ('arm','throw'):
        h=v(0,0,.99);s=add(h,v(0,0,.52));feet=[v(-.18,0,.085),v(.18,0,.085)]
        if r.get('kneeling') or r.get('tallkneeling') or r.get('seated'):
            h=v(0,0,.55);s=add(h,v(0,0,.52));feet=[v(-.18,.34 if not r.get('tallkneeling') else -.38,.085),v(.18,-.42,.085)]
            if r.get('seated'):feet=[v(-.18,.36,.085),v(.18,.36,.085)];q.bench(-.31,.22,.49)
        hands=[add(s,v(i*.22,.06,-.49)) for i in (-1,1)];anchor=v(0,.85,1.5)
        if a=='facepull':hands=[add(s,v(i*(.09+.19*u),.51-.39*u,.05)) for i in (-1,1)];anchor=v(0,.83,1.67)
        elif a=='pullapart':hands=[add(s,v(i*(.06+.51*u),.48*(1-u),-.02)) for i in (-1,1)]
        elif a in ('lateralraise','reversefly'):
            if a=='reversefly':s=add(h,v(0,.40,.30))
            hands=[add(s,v(i*(.20+.45*u),.04 if a=='lateralraise' else .21*(1-u),-.50*(1-u))) for i in (-1,1)];anchor=v(-.5,.24,.12)
            if 'chest-supported' in n:q.line(v(0,-.27,.89),v(0,.45,1.28),.065,(80,90,102))
        elif a=='pushdown':hands=[add(s,v(i*.12,.35-.20*u,-.12-.40*u)) for i in (-1,1)];anchor=v(0,.65,2.0)
        elif a in ('pallof','chestpress','pass'):
            hands=[add(s,v(i*.08,.18+.39*u,-.19)) for i in (-1,1)];anchor=v(-.86,.13,1.32) if a=='pallof' else v(0,-.84,1.32)
        elif a=='crunch':s=add(h,v(0,.32*u,.52-.17*u));hands=[add(s,v(i*.10,.10,.12)) for i in (-1,1)];anchor=v(0,-.11,2.12)
        elif a in ('chop','lift','rotation','scoop'):
            high=a=='lift' or 'lift' in n or a=='scoop';rotate='rotation' in n or a=='rotation';z0=-.43 if high else .38;z1=.42 if high else -.38
            if rotate:z0=z1=-.15
            c=add(s,v(-.28+.56*u,.31,z0+(z1-z0)*u));hands=[side(c,i,.07) for i in (-1,1)];anchor=add(s,v(-.87,.22,z0));
        elif a in ('overhead','slam','wallball'):
            if a=='wallball':h=add(h,v(0,-.18*u,-.40*u));s=add(h,v(0,.18*u,.52));z=.12+.48*(1-u)
            else:z=.56-.86*u
            hands=[add(s,v(i*.08,.19+.22*u,z)) for i in (-1,1)]
        elif a=='retract':hands=[add(s,v(i*.21,.56-.07*u,-.04)) for i in (-1,1)]
        elif a=='armdrive':hands=[add(s,v(i*.22,i*.37*sin(2*pi*t),-.30+.19*i*sin(2*pi*t))) for i in (-1,1)]
        if r.get('singlearm'):hands[0]=add(s,v(-.22,.04,-.46))
        q.person(h,s,feet,hands,knees=[v(-.18,.34,.53),v(.18,0,.085)] if r.get('kneeling') else [v(i*.18,0,.085) for i in (-1,1)] if r.get('tallkneeling') else None)
        if f=='throw':
            c=mix(*hands,.5)
            if a in ('pass','overhead','slam','scoop','rotation','wallball'):
                p=max(0,sin(2*pi*(t-.45))) if .45<t<.95 else 0;c=add(c,v(.65*p if a=='rotation' else 0,.78*p,.64*p if a in ('scoop','overhead','wallball') else -.66*p if a=='slam' else .06*p));q.caption='LOAD · RELEASE · RESET'
                if a in ('wallball','rotation') or 'wall' in n:q.wall(1.10)
            q.ball(c,.112,ORANGE)
        elif a=='pullapart':q.line(hands[0],hands[1],.016,ORANGE)
        elif load in ('band','cable') or 'cable' in n or 'pallof' in n or 'band' in n:q.cable(anchor,mix(*hands,.5),load=='band' or 'band' in n)
        elif a in ('reversefly','lateralraise'):q.load('db')
    elif f=='jump':
        # compression, extension, airborne, cushioned landing, stand.
        if t<.26:down=wave(t/.52);lift=0
        elif t<.69:down=0;lift=sin(pi*(t-.26)/.43)*(.16 if a in ('pogo','line','bandjump') or r.get('short') else .41)
        else:down=.75*wave((t-.69)/.31);lift=0
        if a=='snap':down=u;lift=0
        if a=='pogo':down*=.20;lift*=.65
        x=(.45*(smooth(min(1,max(0,(t-.26)/.43))))) if a in ('lateral2','diagonal','bound','line') else 0;y=0.36*smooth(min(1,max(0,(t-.26)/.43))) if a=='diagonal' else 0
        if a=='box':y=.62*smooth(min(1,max(0,(t-.26)/.43)));lift+=.24*smooth(min(1,max(0,(t-.26)/.43)));q.platform(-.43,.43,.39,.94,.24)
        squat_pose(q,down,r,x,y,lift)
        if load=='body':
            s=q.pose['s'];hands=[add(s,v(i*.22,-.28*down+.37*min(1,lift/.18),-.48+.76*min(1,lift/.18))) for i in (-1,1)]
            q.pose['hands']=hands;q.pose['elbows']=[bend(j,w,.32,.29,v(i*.4,-.9,0)) for i,j,w in zip((-1,1),q.pose['ss'],hands)]
        if a=='bound':q.pose['feet'][0]=add(q.pose['feet'][0],v(0,-.18,.22));q.pose['knees'][0]=add(q.pose['knees'][0],v(0,-.1,.04))
        if a=='bandjump':q.rack(2.0);q.line(v(-.50,0,2.0),q.pose['hands'][0],.017,ORANGE);q.line(v(.50,0,2.0),q.pose['hands'][1],.017,ORANGE)
        if a=='line':q.line(v(.24,-.43,.012),v(.24,.43,.012),.016,ORANGE)
        q.caption='LOAD · JUMP · LAND SOFTLY' if a!='snap' else 'QUICK DROP · STICK'
    elif f=='step':
        lateral=a in ('lateral','lateralup','over','shift');up=a in ('up','lateralup','tap','over');x=.42*u if lateral else 0;y=.30*u if not lateral and a not in ('balance','shift','tandem') else 0;z=.23*u if up and a!='tap' else 0;h=v(x,y,.99+z-.07*u);s=add(h,v(0,0,.52));feet=[v(x-.17,y,.085+z),v(x+.17,y+.22*u,.085+(.25*u if up else .12*u))];
        if a=='tap':h=v(0,0,.99);s=add(h,v(0,0,.52));feet=[v(-.16,0,.085),v(.16,.41*u,.085+.25*u)]
        if a=='balance':feet=[v(-.16,0,.085),v(.16,.16*u,.085+.33*u)]
        if a=='tandem':feet=[v(0,-.25,.085),v(0,.25,.085)];hands=[add(s,v(i*.22,.37*u,-.34)) for i in (-1,1)]
        else:hands=rackhands(s,load) if load!='body' else None
        if up:
            z=.24 if 'low' not in n else .15
            if a=='lateralup' or a=='over':
                q.platform(.27,.86,-.35,.35,z);target=v(.52,0,z+.085)
            else:
                q.platform(-.42,.42,.27,.94,z);target=v(.16,.50,z+.085)
            if a=='tap':
                h=v(0,0,.99);s=add(h,v(0,0,.52));feet=[v(-.16,0,.085),mix(v(.16,0,.085),target,u)]
            elif t<.29:
                k=smooth(t/.29);feet=[v(-.16,0,.085),add(mix(v(.16,0,.085),target,k),v(0,0,.12*sin(pi*k)))];h=v(0,0,.95);s=add(h,v(0,0,.52))
            elif t<.64:
                k=smooth((t-.29)/.35);h=add(mix(v(0,0,.95),add(target,v(-.12 if not lateral else 0,0,.90)),k),v(0,0,0));s=add(h,v(0,0,.52));feet=[add(mix(v(-.16,0,.085),add(target,v(-.29 if not lateral else .20,0,0)),k),v(0,0,.10*sin(pi*k))),target]
            else:
                k=smooth((t-.64)/.36);h=mix(add(target,v(-.12 if not lateral else 0,0,.90)),v(0,0,.99),k);s=add(h,v(0,0,.52));feet=[mix(add(target,v(-.29 if not lateral else .20,0,0)),v(-.16,0,.085),k),mix(target,v(.16,0,.085),k)]
        if r.get('supported'):
            q.rail(-.48,.16);hands=[v(-.48,.28,1.1),add(s,v(.23,.03,-.47))]
        elif load!='body':hands=rackhands(s,load)
        st(q,h,s,feet,hands);q.load(load)
    elif f in ('calf','ankle'):
        h=v(0,0,.99+.125*u);s=add(h,v(0,0,.52));feet=[v(i*.16,0,.085+.125*u) for i in (-1,1)]
        if r.get('dorsi'):h=v(0,0,.99);s=add(h,v(0,0,.52));feet=[v(i*.16,0,.085) for i in (-1,1)]
        if r.get('bent'):h=add(h,v(0,-.08,-.14));s=add(s,v(0,.06,-.14))
        if r.get('seated'):h=v(0,-.18,.56);s=add(h,v(0,0,.52));feet=[v(i*.16,.30,.085+(0 if r.get('dorsi') else .11*u)) for i in (-1,1)];q.bench(-.45,.13,.49)
        if f=='ankle':h=v(0,.13*u,.99);s=add(h,v(0,.12*u,.52));feet=[v(-.17,0,.085),v(.17,0,.085)]
        if r.get('single'):feet[1]=add(feet[1],v(0,-.15,.17))
        if r.get('supported'):q.rail(-.48,.22)
        hands=[v(-.48,.30,1.1),add(s,v(.23,0,-.48))] if r.get('supported') else None
        if r.get('seated') and load=='db':hands=[add(h,v(i*.16,.33,.08)) for i in (-1,1)]
        if f=='ankle' and 'half-kneeling' in n:h=v(0,-.08,.57);s=add(h,v(0,.10*u,.52));feet=[v(-.17,.35,.085),v(.17,-.44,.085)]
        if f=='ankle' and 'circles' in n:feet=[v(-.16,0,.085),v(.16,.15,.23)];q.rail(-.48,.22)
        st(q,h,s,feet,hands);q.load(load)
        if f=='ankle' and 'circles' in n:q.pose['footdir']=v(.4*sin(2*pi*t),1,.4*cos(2*pi*t))
        if r.get('dorsi'):q.pose['footdir']=v(0,1,.85*u)
        elif f=='calf':q.pose['footdir']=v(0,1,-u*.75)
        if 'heel walk' in n:
            feet=[v(i*.16,.25*cos(2*pi*t+(pi if i==1 else 0)),.085+.095*max(0,sin(2*pi*t+(pi if i==1 else 0)))) for i in (-1,1)]
            st(q,h,s,feet);q.pose['footdir']=v(0,1,.6)
        if 'support' in n and not r.get('supported'):
            q.rail(-.48,.22);q.pose['hands'][0]=v(-.48,.32,1.1);q.pose['elbows'][0]=bend(q.pose['ss'][0],q.pose['hands'][0],.32,.29,v(-.5,-1,0))
    elif f in ('locomotion','carry'):
        run=a=='run';march=a=='march';stride=.42 if run else .27;h=v(0,0,.99+.045*cos(4*pi*t));s=add(h,v(0,.12 if run else .03,.52));feet=[];hands=[]
        if 'hold' in n:stride=0;h=v(0,0,.96+.03*min(1,t/.15));s=add(h,v(0,0,.52));q.caption='STAND TALL · HOLD'
        for i in (-1,1):
            ang=2*pi*t+(pi if i==1 else 0);dy=stride*cos(ang);z=.085+(0 if 'hold' in n else .38 if march else .24 if run else .12)*max(0,sin(ang));feet.append(v(i*.15,dy,z));hands.append(add(s,v(i*.24,-.30*cos(ang),-.43+.12*abs(cos(ang)))))
        if r.get('seated'):h=v(0,-.13,.54);s=add(h,v(0,0,.52));feet=[v(i*.16,.31,.085+.28*max(0,sin(2*pi*t+(pi if i==1 else 0)))) for i in (-1,1)];q.bench(-.42,.16,.48)
        if f=='carry':
            hands=rackhands(s,load);hands=[add(s,v(i*.24,0,-.53)) for i in (-1,1)] if load in ('db','db-one') else hands
            if 'single-arm front rack' in n:hands[0]=add(s,v(-.24,0,-.53));load='db-one'
        if 'wall drive' in n:q.wall(.56);hands=[v(i*.19,.52,1.49) for i in (-1,1)];s=add(s,v(0,.24,0))
        if r.get('supported'):q.rail(-.50,.12);hands[0]=v(-.50,.23,1.1)
        if r.get('treadmill'):
            z=.13;q.platform(-.50,.50,-.80,.84,z)
            if r.get('incline'):
                for xx in (-.44,.44):q.line(v(xx,-.76,.13),v(xx,.80,.30),.025,ORANGE)
            q.line(v(-.49,.67,z),v(-.49,.67,1.20),.032);q.line(v(.49,.67,z),v(.49,.67,1.20),.032);q.line(v(-.49,.67,1.20),v(.49,.67,1.20),.045);h=add(h,v(0,0,z));s=add(s,v(0,0,z));feet=[add(p,v(0,0,z+(.12*p[1] if r.get('incline') else 0))) for p in feet];hands=[add(p,v(0,0,z)) for p in hands]
        st(q,h,s,feet,hands);q.load(load)
    elif f=='bike':
        h=v(0,-.18,.97);s=add(h,v(0,.25,.45));hands=[v(i*.23,.35,1.21) for i in (-1,1)];feet=[v(i*.18,.05+.20*cos(2*pi*t+(pi if i==1 else 0)),.40+.20*sin(2*pi*t+(pi if i==1 else 0))) for i in (-1,1)];q.line(v(0,-.35,.12),v(0,.48,.12),.045);q.line(v(0,-.2,.12),v(0,-.18,.91),.045);q.line(v(-.17,-.31,.91),v(.17,-.31,.91),.075);q.line(v(0,.07,.40),v(0,.40,1.20),.040);q.line(v(-.30,.35,1.20),v(.30,.35,1.20),.024);q.ball(v(0,.09,.40),.22,(83,96,109));
        for p in feet:q.line(v(p[0],.05,.40),p,.022,ORANGE)
        st(q,h,s,feet,hands)
    elif f=='erg':
        h=v(0,.15-.57*u,.47);s=add(h,v(0,.24-.41*u,.47));feet=[v(i*.15,.62,.16) for i in (-1,1)];hands=[add(s,v(i*.13,.50-.32*u,-.18)) for i in (-1,1)];q.line(v(0,-.81,.32),v(0,.69,.32),.055);q.line(v(0,-.78,0),v(0,-.78,.32),.04);q.ball(v(0,.82,.48),.25,(80,94,108));q.line(v(0,.81,.58),mix(*hands,.5),.014);q.line(hands[0],hands[1],.025);q.box(add(h,v(-.22,-.17,-.08)),add(h,v(.22,.17,-.025)),(87,97,108));q.person(h,s,feet,hands);q.caption='LEGS · BODY · ARMS · RETURN'
    elif f in ('bridge','hamcurl'):
        if r.get('prone'):
            h=v(0,0,.19);s=v(0,.49,.20);feet=[v(i*.15,-.80+.23*u,.09+(.39*u if f=='hamcurl' else .055*u)) for i in (-1,1)];hands=[v(i*.25,.60,.09) for i in (-1,1)];knees=[v(i*.15,-.41,.11) for i in (-1,1)];q.person(h,s,feet,hands,knees=knees,head=v(0,.70,.24),footdir=v(0,-1,0));
            if r.get('band'):q.cable(v(0,-1.06,.12),mix(*feet,.5),True)
        elif r.get('nordic'):
            h=v(0,.39*u,.59-.26*u);s=add(h,v(0,.49*u,.52-.35*u));feet=[v(i*.15,-.45,.08) for i in (-1,1)];knees=[v(i*.15,0,.10) for i in (-1,1)];hands=[add(s,v(i*.22,.27,-.25)) for i in (-1,1)];q.person(h,s,feet,hands,knees=knees);q.line(v(-.37,-.41,.12),v(.37,-.41,.12),.075);q.caption='SLOW LOWER · CATCH'
        else:
            s=v(0,-.42,.57 if r.get('bench') else .19);h=v(0,.02,.19+(.18 if r.get('short') else .38)*u) if f=='bridge' else v(0,.02,.47);feet=[v(i*.17,.64-.34*u if f=='hamcurl' else .51,.085+(.38 if r.get('ball') else 0)) for i in (-1,1)];hands=[v(i*.34,-.11,.095) for i in (-1,1)];
            if r.get('walkout'):
                reach=.20 if 'short' in n else .37
                feet=[v(i*.17,.52+reach*max(0,min(1,u*2-(.5 if i==1 else 0))),.085+.045*abs(sin(4*pi*t+(pi if i==1 else 0)))) for i in (-1,1)]
            if r.get('single'):feet[1]=v(.17,.34,.53+.17*u)
            if 'frog' in n:feet=[v(i*.055,.41,.085) for i in (-1,1)]
            if 'staggered' in n:feet[1]=v(.17,.72,.085)
            if r.get('bench'):q.bench(-.70,-.23,.49)
            if r.get('ball'):q.ball(v(0,feet[0][1],.24),.24,(80,115,138))
            if r.get('slider'):q.box(v(-.23,feet[0][1]-.09,0),v(.23,feet[0][1]+.09,.035),(90,100,110))
            q.person(h,s,feet,hands,knees=[v(i*.34,.26,.35+.14*u) for i in (-1,1)] if 'frog' in n else None,head=add(s,v(0,-.21,.055)),footdir=v(0,1,0));
            if load=='bar':q.bar(add(h,v(-.3,0,.12)),add(h,v(.3,0,.12)))
    elif f=='core':
        if a in ('deadbug','kneetuck'):
            h=v(0,0,.18);s=v(0,-.49,.18);feet=[v(i*.15,.36+.41*u*(i==1),.60-.49*u*(i==1)) for i in (-1,1)];hands=[v(i*.20,-.49-.52*u*(i==-1),.68-.49*u*(i==-1)) for i in (-1,1)];knees=[v(i*.14,.16+.32*u*(i==1),.60-.25*u*(i==1)) for i in (-1,1)];
            if 'heel' in n or 'march' in n:hands=[v(i*.21,-.48,.67) for i in (-1,1)]
            if a=='kneetuck':feet=[v(i*.15,.75-.49*u,.13+.31*u) for i in (-1,1)];knees=[v(i*.15,.39-.22*u,.18+.43*u) for i in (-1,1)];hands=[v(i*.28,-.18,.08) for i in (-1,1)]
            if r.get('other_side'):
                feet=list(reversed([v(-p[0],p[1],p[2]) for p in feet]));hands=list(reversed([v(-p[0],p[1],p[2]) for p in hands]));knees=list(reversed([v(-p[0],p[1],p[2]) for p in knees]))
            if 'ball' in n:q.ball(v(0,-.13,.57),.22,(80,115,138))
            q.person(h,s,feet,hands,knees=knees,head=v(0,-.70,.22),footdir=v(0,1,0))
        elif a=='sideplank':
            base=.26 if 'elevated' in n else 0
            feet=[v(0,-.90,.085),v(.045,-.89,.19)]
            s=v(0,.44,.47+base);h=mix(mix(*feet,.5),s,.63);h=add(h,v(0,0,-.10*(1-min(1,t/.24))))
            hands=[v(0,.76,.075+base),v(0,.44,1.10+base)];elbows=[v(0,.45,.075+base),v(0,.44,.90+base)]
            knees=[mix(add(h,v(0,0,i*.14)),feet[j],.50) for j,i in enumerate((-1,1))]
            if 'bent-knee' in n:
                knees=[v(0,-.40,.10),v(0,-.40,.22)];feet=[v(0,-.64,.10),v(0,-.64,.22)];h=add(mix(mix(*knees,.5),s,.50),v(0,0,-.05*(1-min(1,t/.24))))
            if 'staggered' in n:feet[1]=v(.20,-.86,.085)
            if 'rotation' in n or 'reach-through' in n:hands[1]=v(-.42*u,.50,1.10-.80*u+base);elbows[1]=mix(add(s,v(0,0,.205)),hands[1],.5)
            if 'elevated' in n:q.platform(-.28,.28,.33,.94,base)
            q.person(h,s,feet,hands,knees=knees,elbows=elbows,head=add(s,v(0,.21,.07)),hipaxis=v(0,0,1),shoulderaxis=v(0,0,1));q.caption='LIFT · HOLD BODY IN LINE'
        elif a in ('plank','climber','quadruped','rollout','backextension','pronearm'):
            h=v(0,-.43,.46);s=v(0,.08,.49);feet=[v(i*.15,-.99,.085) for i in (-1,1)];hands=[v(i*.22,.12,.085) for i in (-1,1)];knees=None;elbows=None
            if a=='plank':
                s=v(0,.08,.43);feet=[v(i*.15,-1.15,.085) for i in (-1,1)];h=mix(mix(*feet,.5),s,.63);h=add(h,v(0,0,-.05*(1-min(1,t/.25))));hands=[v(i*.17,.39,.085) for i in (-1,1)];elbows=[v(i*.22,.08,.10) for i in (-1,1)];knees=[mix(add(h,v(i*.14,0,0)),feet[j],.5) for j,i in enumerate((-1,1))];q.caption='BRACE · HOLD'
            elif a=='climber':s=v(0,.08,.65);h=v(0,-.42,.57);feet=[v(i*.15,-.99+.70*max(0,i*sin(2*pi*t)),.085+.14*max(0,i*sin(2*pi*t))) for i in (-1,1)]
            elif a=='quadruped':
                h=v(0,-.30,.51);s=v(0,.22,.53);feet=[v(-.16,-.73,.08),v(.16,-.73-.25*u,.08+.48*u)];knees=[v(-.16,-.30,.085),v(.16,-.30-.40*u,.085+.42*u)];hands=[v(-.21,.23+.55*u,.085+.46*u),v(.21,.23,.085)]
                if 'reach-through' in n:feet[1]=v(.16,-.73,.085);knees[1]=v(.16,-.3,.085);hands[0]=v(-.21+.65*u,.25,.085+.10*u)
                if 'shoulder' in n:feet[1]=v(.16,-.73,.085);knees[1]=v(.16,-.3,.085);hands[0]=v(.15*u,.23,.085+.42*u)
                if 'bear' in n:knees=[v(i*.16,-.30+.18*sin(2*pi*t)*i,.17) for i in (-1,1)];feet=[v(i*.16,-.71+.18*sin(2*pi*t)*i,.085) for i in (-1,1)];hands=[v(i*.21,.23-.18*sin(2*pi*t)*i,.085) for i in (-1,1)]
            elif a=='rollout':h=v(0,-.45,.57-.14*u);s=v(0,.05+.27*u,.67-.19*u);feet=[v(i*.14,-.87,.085) for i in (-1,1)];knees=[v(i*.14,-.40,.085) for i in (-1,1)];hands=[v(i*.15,.45+.24*u,.47) for i in (-1,1)];q.ball(v(0,.48+.24*u,.26),.26,(82,113,135))
            elif a=='backextension':h=v(0,-.05,.46);s=v(0,.45,.22+.38*u);feet=[v(i*.17,-.84,.085) for i in (-1,1)];hands=[add(s,v(i*.23,.03,.06)) for i in (-1,1)];q.ball(v(0,-.04,.27),.27,(80,115,138))
            elif a=='pronearm':h=v(0,-.23,.15);s=v(0,.30,.19);feet=[v(i*.14,-1.06,.085) for i in (-1,1)];z=.10+.18*u
            if a=='pronearm':
                span=.53;dy=0
                if ' y ' in n:span=.35;dy=.43
                if ' w ' in n:span=.38;dy=.18
                if 'snow' in n:span=.46*sin(pi*u);dy=-.50+.99*u
                hands=[v(i*span,.30+dy,z if not ('single-arm' in n and i==-1) else .10) for i in (-1,1)]
            q.person(h,s,feet,hands,knees=knees,elbows=elbows,head=add(s,v(0,.20,.06)))
    elif f=='hip':
        if 'side-lying' in n or ('banded abduction' in n):
            h=v(0,0,.22);s=v(0,.49,.26);feet=[v(0,-.83,.09),v(0,-.81+.18*u,.23+.44*u)];hands=[v(0,.75,.095),v(.02,.15,.38)];q.person(h,s,feet,hands,head=v(0,.72,.26),hipaxis=v(0,0,1),shoulderaxis=v(0,0,1));
            if 'band' in n:q.line(q.pose['knees'][0],q.pose['knees'][1],.018,ORANGE)
        else:
            h=v(0,0,.99);s=add(h,v(0,.06,.52));ab='abduction' in n;feet=[v(-.16,0,.085),v(.16+.48*u if ab else .16,0 if ab else -.48*u,.085+.19*u)];hands=[v(-.35,.29,1.13),v(.24,-.01,1.04)];q.rail(-.38,.22);st(q,h,s,feet,hands)
            if 'cable' in n:q.cable(v(-.65,0,.11),feet[1])
    elif f=='rotate' or f=='mobility':
        h=v(0,0,.99);s=add(h,v(0,0,.52));ang=(2*u-1)*.85;axis=v(cos(ang),sin(ang),0);feet=[v(-.17,0,.085),v(.17,0,.085)]
        if r.get('kneeling'):h=v(0,0,.55);s=add(h,v(0,0,.52));feet=[v(-.17,.34,.085),v(.17,-.47,.085)]
        if 'split' in n:feet=[v(-.17,.25,.085),v(.17,-.32,.095)]
        hands=[add(s,v(i*.53*cos(ang),i*.53*sin(ang),-.07)) for i in (-1,1)];q.person(h,s,feet,hands,shoulderaxis=axis)
    elif f=='burpee':
        if t<.20:
            k=smooth(t/.20);h=v(0,-.20*k,.99-.45*k);s=add(h,v(0,.38*k,.52-.24*k));feet=[v(i*.16,0,.085) for i in (-1,1)];hands=[add(s,v(i*.23,.06,-.52)) for i in (-1,1)];st(q,h,s,feet,hands)
        elif t<.80:
            k=(t-.20)/.60;reach=smooth(min(1,k/.25))*smooth(min(1,(1-k)/.25))
            feet=[v(i*.16,-.95*max(0,min(1,reach*1.5-(.25 if r.get('step') and i==1 else 0))),.085) for i in (-1,1)]
            hand_y=.28 if not r.get('walkout') else .15+.82*reach
            if r.get('walkout'):feet=[v(i*.16,0,.085) for i in (-1,1)]
            hands=[v(i*.23,hand_y,.075) for i in (-1,1)]
            low=.32*wave((k-.25)/.50) if .25<k<.75 and (r.get('pushup') or r.get('jump')) else 0
            s=v(0,hand_y-.04,.61-low);h=mix(mix(*feet,.5),s,.63)
            if reach<.75:h=add(h,v(0,0,.25*(1-reach)))
            knees=[mix(add(h,v(i*.14,0,0)),feet[j],.50) for j,i in enumerate((-1,1))]
            q.person(h,s,feet,hands,knees=knees)
        else:
            k=smooth((t-.80)/.20);squat_pose(q,1-k,r,lift=.20*sin(pi*k) if r.get('jump') else 0)
        q.caption='DOWN · STEP BACK · PUSH-UP · STAND' if r.get('pushup') else 'WALK HANDS OUT · BACK · STAND' if r.get('walkout') else 'DOWN · BACK · PUSH-UP · JUMP'
    else:raise ValueError(f)
    return q
def expand(r):
    n=r['name'].lower();f=r['family']
    if f=='combo':
        return [(dict(name=r['name'],family=fam,**params),label) for (fam,params),label in zip(r['seq'],station_labels(r))]
    if f=='locomotion' and r.get('action') in ('walkjog','sprintwalk'):
        second='STEADY WALK' if r['action']=='sprintwalk' else 'JOG';first='SPRINT' if r['action']=='sprintwalk' else 'WALK'
        return [(dict(r,action='run' if first=='SPRINT' else 'walk',cadence='fast' if first=='SPRINT' else 'normal'),first),(dict(r,action='walk' if second=='STEADY WALK' else 'run',cadence='normal'),second)]
    if f in ('bike','erg') and '+ steady' in n:return [(dict(r,cadence='fast'),'SPRINT'),(dict(r,cadence='normal'),'STEADY RECOVERY')]
    if f=='core' and r.get('action')=='deadbug':return [(r,'FIRST SIDE'),(dict(r,other_side=True),'OTHER SIDE')]
    if f=='jump' and r.get('action')=='bandjump':return [(r,'BAND-ASSISTED VERTICAL JUMP'),(dict(r,action='pogo'),'LOW POGOS')]
    if f=='mobility':return [(dict(r,family='rotate'),'TRUNK ROTATION'),(dict(r,family='ankle'),'ANKLE ROCK'),(dict(r,family='hinge',load='body'),'HIP HINGE')]
    return [(r,'')]
def station_labels(r):
    labels={'squat':'BODYWEIGHT SQUAT','erg':'ROW','bike':'BIKE','locomotion':'WALK / RUN','carry':'CARRY','press':'DUMBBELL PRESS','lunge':'REVERSE LUNGE','throw':'WALL BALL','step':'STEP-UP','arm':'BAND PULL-APART','mobility':'MOBILITY'}
    result=[]
    for fam,p in r['seq']:
        label=labels[fam]
        if fam=='squat' and p.get('load')=='goblet':label='GOBLET SQUAT'
        if fam=='locomotion':label='RUN' if p.get('action')=='run' else 'INCLINE WALK' if p.get('incline') else 'WALK'
        if fam=='press':label='DUMBBELL THRUSTER' if p.get('thruster') else 'PUSH PRESS'
        if fam=='carry':label='SUITCASE CARRY' if p.get('load')=='db-one' else 'FARMER CARRY'
        if 'engine' in r['name'].lower() and fam in ('bike','erg','locomotion') and len(r['seq'])>2:label='ENGINE OPTION: '+label
        result.append(label)
    return result
def camera(points,angle):
    def raw(p):
        x,y,z=p;return (x*cos(angle)-y*sin(angle),z+.14*(x*sin(angle)+y*cos(angle)))
    p=[raw(x) for x in points];xx=[a[0] for a in p];yy=[a[1] for a in p]
    minx,maxx=min(xx),max(xx);miny,maxy=min(yy),max(yy)
    scale=min(154, (W-48)/(maxx-minx+.30), (H-69)/(maxy-miny+.28));cx=(maxx+minx)/2;cy=(maxy+miny)/2
    return lambda a:(int(W/2+(raw(a)[0]-cx)*scale),int(35+(H-64)/2-(raw(a)[1]-cy)*scale)),scale
def points(q):
    assert q.pose
    p=q.pose;out=[p['h'],p['s'],p['head']]
    for k in ('feet','hands','knees','elbows','hh','ss'):out+=p[k]
    for a,b,r,c in q.lines:out+= [a,b,add(a,v(r,0,r)),add(b,v(-r,0,-r))]
    for a,r,c in q.balls:out +=[add(a,v(r,0,r)),add(a,v(-r,0,-r))]
    for a,b,c in q.boxes:out += [v(x,y,z) for x in (a[0],b[0]) for y in (a[1],b[1]) for z in (a[2],b[2])]
    out +=[v(0,0,0)];return out
def font(size):
    # Pillow's embedded font is redistributable with Pillow; no external artwork.
    return ImageFont.load_default(size=size)
F12,F15,F17=font(12),font(15),font(17)
def render(q,project,scale,title,station,cad):
    im=Image.new('RGB',(W,H),BG);d=ImageDraw.Draw(im)
    def ball(a,r,c,shade=True):
        x,y=project(a);r=max(2,int(r*scale));d.ellipse((x-r-1,y-r-1,x+r+1,y+r+1),fill=DARK);d.ellipse((x-r,y-r,x+r,y+r),fill=c)
        if shade and r>5:
            hi=tuple(min(255,int(k*.90+27)) for k in c);r2=max(2,int(r*.61));d.ellipse((x-r2-1,y-r2-2,x+r2-1,y+r2-2),fill=hi)
    def tube(a,b,r,c,shade=True):
        A=project(a);B=project(b);rr=max(1,int(r*scale));d.line((A,B),fill=DARK,width=rr*2+3)
        for x,y in (A,B):d.ellipse((x-rr-1,y-rr-1,x+rr+1,y+rr+1),fill=DARK)
        d.line((A,B),fill=c,width=rr*2+1)
        for x,y in (A,B):d.ellipse((x-rr,y-rr,x+rr,y+rr),fill=c)
        if shade and rr>3:
            hi=tuple(min(255,int(k*.88+28)) for k in c);d.line((A,B),fill=hi,width=max(2,int(rr*.78)))
    def box(a,b,c):
        P=lambda i,j,k:project((a[0] if not i else b[0],a[1] if not j else b[1],a[2] if not k else b[2]))
        d.polygon([P(0,0,0),P(1,0,0),P(1,0,1),P(0,0,1)],fill=tuple(int(x*.68) for x in c),outline=DARK)
        d.polygon([P(0,0,0),P(0,1,0),P(0,1,1),P(0,0,1)],fill=tuple(int(x*.85) for x in c),outline=DARK)
        d.polygon([P(0,0,1),P(1,0,1),P(1,1,1),P(0,1,1)],fill=c,outline=DARK)
    # Subtle floor grid provides stable direction and contact reference.
    for i in range(-3,4):
        d.line((project(v(i*.35,-1.05,0)),project(v(i*.35,1.05,0))),fill=FLOOR,width=1)
        d.line((project(v(-1.05,i*.35,0)),project(v(1.05,i*.35,0))),fill=FLOOR,width=1)
    # Long support/cable elements behind the athlete; weights/handles above the hands.
    for a,b,c in q.boxes:box(a,b,c)
    for a,b,r,c in q.lines:
        if norm(sub(b,a))>.62:tube(a,b,r,c)
    for a,r,c in q.balls:
        if r>.19:ball(a,r,c)
    p=q.pose
    for i in (0,1):
        color=PANTS if i==0 else (77,88,108)
        tube(p['hh'][i],p['knees'][i],.088,color);tube(p['knees'][i],p['feet'][i],.061,color);ball(p['knees'][i],.064,color)
        foot=add(p['feet'][i],mul(unit(p['footdir']),.15));tube(p['feet'][i],foot,.051,(192,201,207));tube(add(p['feet'][i],v(0,0,-.035)),add(foot,v(0,0,-.035)),.025,(85,96,107))
    # Torso and shoulders with separate garment silhouette and visible joint axes.
    tube(p['hh'][0],p['hh'][1],.112,PANTS)
    tube(p['h'],p['s'],.133,SHIRT)
    d.polygon([project(p['hh'][0]),project(p['ss'][0]),project(p['ss'][1]),project(p['hh'][1])],fill=SHIRT)
    tube(p['ss'][0],p['ss'][1],.096,SHIRT)
    for i in (0,1):
        color=SKIN if i==1 else (183,130,96)
        tube(p['ss'][i],p['elbows'][i],.059,color);tube(p['elbows'][i],p['hands'][i],.045,color);ball(p['hands'][i],.048,color)
    tube(p['s'],mix(p['s'],p['head'],.65),.059,SKIN);ball(p['head'],.108,SKIN)
    hx,hy=project(p['head']);rr=int(.108*scale);d.arc((hx-rr,hy-rr,hx+rr,hy+rr),180,351,fill=(75,55,47),width=max(2,rr//4))
    for a,b,r,c in q.lines:
        if norm(sub(b,a))<=.62:tube(a,b,r,c)
    for a,r,c in q.balls:
        if r<=.19:ball(a,r,c)
    # Original and deliberately understated branding; no third-party marks.
    d.rectangle((0,0,W,31),fill=BG);d.text((10,8),'CGA ATHLETICS',font=F12,fill=ORANGE)
    d.rectangle((0,H-31,W,H),fill=BG)
    short=title if len(title)<=49 else title[:47]+'…'
    d.text((10,H-28),short,font=F15,fill=(232,237,242))
    subline=station or q.caption
    if cad=='tempo':subline='CONTROLLED LOWER · RETURN'
    elif cad=='pause':subline='LOWER · PAUSE · RETURN'
    d.text((10,H-12),subline,font=F12,fill=(169,185,198))
    return im
def make(item):
    i,r,out=item;name=r['name'];slug=f'g{i:03d}';file=out/(slug+'.gif');frames=[];durations=[];review=[]
    for variant,station in expand(r):
        cadence=variant.get('cadence','normal');count=24 if cadence in ('pause','tempo','negative') else 20
        # Continuous smooth trajectories sampled at every displayed frame.
        qs=[scene(variant,j/(count-1)) for j in range(count)]
        angle=.87 if variant['family'] not in ('hip','core','lunge','jump','step') else .63
        proj,scale=camera([p for q in qs for p in points(q)],angle)
        imgs=[render(q,proj,scale,name,station,cadence) for q in qs];frames.extend(imgs)
        period=2800 if cadence=='tempo' else 2500 if cadence=='pause' else 1300 if cadence=='fast' else 1900
        durations.extend([int(period/count)]*count);review.extend([imgs[0],imgs[count//4],imgs[count//2],imgs[3*count//4],imgs[-1]])
    # Fixed palette across all frames reduces flicker and network size.
    sheet=Image.new('RGB',(W,H*min(8,len(frames))),BG)
    for j in range(min(8,len(frames))):sheet.paste(frames[j*(len(frames)-1)//max(1,min(8,len(frames))-1)],(0,j*H))
    pal=sheet.quantize(colors=96,method=Image.Quantize.MEDIANCUT)
    indexed=[im.quantize(palette=pal,dither=Image.Dither.NONE) for im in frames]
    indexed[0].save(file,save_all=True,append_images=indexed[1:],duration=durations,loop=0,optimize=True,disposal=1)
    with Image.open(file) as gif:actual=gif.n_frames;assert actual>1 and gif.size==(W,H)
    # Review strips are derived from actual rendered animation frames.
    thumb=Image.new('RGB',(W//2*5,H//2*((len(review)+4)//5)),BG)
    for j,im in enumerate(review):thumb.paste(im.resize((W//2,H//2)),((j%5)*W//2,(j//5)*H//2))
    return dict(name=name,id=slug,path='/demos/'+slug+'.gif',family=r['family'],stations=[label for _,label in expand(r)],frames=actual,sha256=hashlib.sha256(file.read_bytes()).hexdigest(),bytes=file.stat().st_size),thumb
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',type=pathlib.Path,required=True);ap.add_argument('--review',type=pathlib.Path);ap.add_argument('--only',type=int);args=ap.parse_args();out=args.out/'demos';out.mkdir(parents=True,exist_ok=True)
    items=[(i,r,out) for i,r in enumerate(CAT.values(),1) if args.only is None or i<=args.only]
    result=[];strips=[]
    if args.review:args.review.mkdir(parents=True,exist_ok=True)
    with concurrent.futures.ProcessPoolExecutor(max_workers=min(8,os.cpu_count() or 1)) as pool:
        for entry,thumb in pool.map(make,items,chunksize=1):
            result.append(entry)
            if args.review:strips.append(thumb)
            if len(result)%25==0:print('Rendered',len(result),flush=True)
    if args.review:
        for start in range(0,len(strips),8):
            page=strips[start:start+8];sheet=Image.new('RGB',(max(p.width for p in page),sum(p.height for p in page)),BG);offset=0
            for p in page:sheet.paste(p,(0,offset));offset+=p.height
            sheet.save(args.review/f'{start+1:03}-{start+len(page):03}.jpg',quality=90)
    (args.out/'demo-manifest.json').write_text(json.dumps({'source':'CGA original procedural illustrations','count':len(result),'records':result},indent=2)+'\n')
    print('Rendered',len(result),'animations;',sum(x['bytes'] for x in result),'bytes')
if __name__=='__main__':main()
