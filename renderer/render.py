"""Render the authored two-phase CGA exercise guide inventory in deterministic batches.
Run with Blender: blender -b -t 2 -P renderer/render.py -- 1 16
Requires Blender's Python, ImageMagick, and the source manifest.
"""
import bpy, math, os, sys, json, hashlib, pathlib, subprocess, traceback
from mathutils import Vector, Quaternion
from math import sin,cos,pi
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'renderer'))
from poses import guide
manifest=json.loads((ROOT/'artifacts/missing-demos.json').read_text())
entries=manifest['entries']
for e in entries:e['_all']=entries
argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
first,last=(int(argv[0]),int(argv[1])) if len(argv)>=2 else (1,16)
out=ROOT/'production-source/media';out.mkdir(parents=True,exist_ok=True)
frames=ROOT/'renderer/frames-new';frames.mkdir(exist_ok=True)
logpath=ROOT/'artifacts'/os.environ.get('CGA_CHECKPOINT_FILE','render-checkpoint.json')
checkpoint=json.loads(logpath.read_text()) if logpath.exists() else {'complete':{},'failures':[]}
def checkpoint_write():
    tmp=logpath.with_suffix('.tmp');tmp.write_text(json.dumps(checkpoint,indent=2,ensure_ascii=False)+'\n');tmp.replace(logpath)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='BLENDER_WORKBENCH';scene.render.resolution_x=480;scene.render.resolution_y=640
scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG'
scene.display.shading.light='STUDIO';scene.display.shading.studiolight_rotate_z=.45
scene.display.shading.color_type='MATERIAL';scene.display.shading.show_shadows=True
scene.display.shading.show_cavity=True;scene.display.shading.cavity_type='BOTH'
scene.display.shading.curvature_ridge_factor=1.3;scene.display.shading.curvature_valley_factor=.8
scene.display.shading.show_specular_highlight=True;scene.display.shading.background_type='WORLD'
scene.world=bpy.data.worlds.new('CGA studio');scene.world.color=(.13,.16,.20)
def mat(name,col):
    m=bpy.data.materials.new(name);m.diffuse_color=(*col,1);return m
skin=mat('Warm skin',(.58,.37,.26));shirt=mat('Blue performance tee',(.08,.22,.33));shorts=mat('Midnight training shorts',(.063,.09,.13));sole=mat('Sole',(.78,.79,.79));shoe=mat('Training shoe',(.28,.32,.37));hair=mat('Hair',(.055,.04,.035));accent=mat('CGA orange accent',(.96,.26,.065))
floor=mat('Slate training surface',(.20,.23,.27));wall=mat('Practice wall',(.34,.38,.45));metal=mat('Brushed steel',(.43,.49,.54));rubber=mat('Matte rubber',(.10,.12,.15));pad=mat('Equipment padding',(.14,.18,.23));ball=mat('Training ball',(.62,.22,.08));wood=mat('Training box',(.45,.28,.16))
V=Vector
objects=[];geometry=[]
def ell(name,ma,p=(0,0,0),scale=(1,1,1),rot=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,location=p)
    o=bpy.context.object;o.name=name;o.data.materials.append(ma);o.scale=scale;o.rotation_mode='QUATERNION'
    if rot is not None:o.rotation_quaternion=rot
    for face in o.data.polygons:face.use_smooth=True
    objects.append(o);return o
def box(name,p,scale,ma,rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=p);o=bpy.context.object;o.name=name;o.dimensions=scale;o.data.materials.append(ma)
    if rot is not None:o.rotation_mode='QUATERNION';o.rotation_quaternion=rot
    objects.append(o);return o
def seg(name,a,b,r1,r2,ma,overlap=0):
    a,b=V(a),V(b);d=b-a
    return ell(name,ma,(a+b)/2,(r1,r2,d.length/2+overlap),d.to_track_quat('Z','Y') if d.length>1e-5 else None)
def rod(name,a,b,r,ma):
    a,b=V(a),V(b);d=b-a
    if d.length<1e-5:return None
    bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=r,depth=d.length,location=(a+b)/2)
    o=bpy.context.object;o.name=name;o.rotation_mode='QUATERNION';o.rotation_quaternion=d.to_track_quat('Z','Y');o.data.materials.append(ma);objects.append(o);return o
def bench(y=0,z=.46,length=1.0,x=0,angle=0):
    box('Padded bench',(x,y,z),(.39,length,.09),pad,Quaternion((1,0,0),angle))
    for yy in [y-length*.32,y+length*.32]:
        box('Bench stand',(x,yy,z/2),(.33,.08,z),metal);box('Bench foot',(x,yy,.035),(.52,.13,.07),metal)
def post(x,y,h=2.1):
    box('Gym upright',(x,y,h/2),(.065,.065,h),metal)
    box('Base foot',(x,y,.035),(.22,.43,.07),rubber)
def rail(x=.58,y=.32,z=1.2):
    post(x,y,z);rod('Support rail',(x-.10,y,z),(x+.10,y+.27,z),.028,metal)
def platebar(a,b,large=False):
    a,b=V(a),V(b);d=(b-a).normalized() if (b-a).length>.04 else V((1,0,0));c=(a+b)/2
    if abs(d.x)<.65:d=V((1,0,0))
    end=.84 if large else .76
    rod('Barbell shaft',c-d*end,c+d*end,.021,metal)
    for t in [-1,1]:
        pos=c+t*d*(end-.10);rod('Weight plate',pos-d*.055,pos+d*.055,.20 if large else .16,rubber)
def dumbbell(p,neutral=False):
    c=V(p);d=V((0,1,0)) if neutral else V((1,0,0))
    rod('Dumbbell handle',c-d*.135,c+d*.135,.024,metal)
    for s in [-1,1]:
        end=c+s*d*.115;rod('Dumbbell weight',end-d*.043,end+d*.043,.071,rubber)
def kettlebell(p):
    c=V(p);ell('Kettlebell',rubber,c+V((0,0,-.105)),(.105,.105,.11))
    for i in [-1,1]:rod('Kettlebell handle',c+V((i*.069,0,-.10)),c+V((i*.055,0,.03)),.018,metal)
    rod('Kettlebell grip',c+V((-.055,0,.03)),c+V((.055,0,.03)),.018,metal)
def ball_at(p,r=.14):ell('Medicine or stability ball',ball,p,(r,r,r))
def cable(anchor,points,band=False):
    if band:
        post(anchor[0],anchor[1],max(anchor[2]+.13,1.5))
        ell('Anchor loop',metal,anchor,(.035,.035,.035))
        rod('Resistance band',anchor,points[0],.010,accent)
        if len(points)>1:rod('Resistance band',anchor,points[1],.010,accent)
    else:
        for point in points:rod('Cable line',anchor,point,.009,accent)
        post(anchor[0],anchor[1],max(anchor[2]+.13,1.72));ell('Pulley housing',rubber,anchor,(.075,.075,.075))
def asset(p,desc):
    kind,*args=desc;hip=V(p['hip']);sh=V(p['sh']);W=[V(x) for x in p['w']];A=[V(x) for x in p['a']];K=[V(x) for x in p['k']];mid=(W[0]+W[1])/2
    if kind=='db':
        for w in W:dumbbell(w,p.get('neutral',False))
    elif kind=='dbOne':dumbbell(W[args[0]])
    elif kind=='dbSingle':dumbbell(mid)
    elif kind=='kbSingle':kettlebell(mid)
    elif kind=='kb':
        if (W[1]-W[0]).length<.22:kettlebell(mid)
        else:
            for w in W:kettlebell(w)
    elif kind=='gobletKB':kettlebell(mid+V((0,.055,-.015)))
    elif kind=='gobletDB':
        c=mid+V((0,.055,-.025));d=V((0,0,1));rod('Vertical dumbbell handle',c-d*.135,c+d*.135,.024,metal)
        for q in [-1,1]:
            end=c+q*d*.115;rod('Dumbbell weight',end-d*.043,end+d*.043,.071,rubber)
    elif kind=='bar':platebar(*W,large=mid.z<.66)
    elif kind=='ssb':
        c=sh+V((0,-.04,.05));rod('Safety bar crossbar',c+V((-.49,0,0)),c+V((.49,0,0)),.023,metal)
        box('Safety bar neck pad',c,(.38,.14,.12),pad)
        for s in [-1,1]:
            rod('Cambered bar section',c+V((s*.49,0,0)),c+V((s*.57,.06,-.14)),.028,metal);rod('Safety bar plate sleeve',c+V((s*.57,.06,-.14)),c+V((s*.82,.06,-.14)),.025,metal);rod('Safety bar plate',c+V((s*.66,.06,-.14)),c+V((s*.75,.06,-.14)),.18,rubber)
            rod('Forward safety bar handle',c+V((s*.15,0,0)),c+V((s*.15,.31,-.18)),.026,metal)
    elif kind=='trap':
        c=mid;pts=[c+V((-.46,-.28,0)),c+V((-.55,0,0)),c+V((-.46,.28,0)),c+V((.46,.28,0)),c+V((.55,0,0)),c+V((.46,-.28,0))]
        for v,w in zip(pts,pts[1:]+pts[:1]):rod('Trap bar hex frame',v,w,.024,metal)
        for s in [-1,1]:
            w=W[(s+1)//2];rod('Trap handle',w+V((0,-.105,0)),w+V((0,.105,0)),.023,metal);rod('Plate loading sleeve',c+V((s*.54,0,0)),c+V((s*.80,0,0)),.03,metal);rod('Weight plate',c+V((s*.67,0,0)),c+V((s*.77,0,0)),.19,rubber)
    elif kind=='sandbag':
        c=mid+V((0,.09,-.08));ell('Long fabric sandbag',wood,c,(.33,.14,.17));box('Sandbag strap',c,(.06,.29,.34),rubber)
        for s in [-1,1]:
            ell('Sealed bag end',wood,c+V((s*.23,0,0)),(.12,.13,.16));rod('Soft bag grip',c+V((s*.15,-.15,.02)),c+V((s*.15,.12,.02)),.016,rubber)
    elif kind=='medBall':ball_at(mid+V((0,.085,0)),.13)
    elif kind=='medBallRelease':ball_at(mid+V((0,.17 if args[0]<0 else .33,args[0])),.13)
    elif kind in ('benchFlat','seat','benchSupport','thrustBench','chestBench','inclineBench','ballBench'):
        if kind=='benchFlat':bench(y=-.14)
        elif kind=='seat':bench(y=-.10,z=.43,length=.4)
        elif kind=='benchSupport':bench(y=.43,z=.51,length=.72,x=-.34)
        elif kind=='thrustBench':bench(y=-.43,z=.43,length=.40)
        elif kind=='inclineBench':bench(y=.07,z=.48,length=.85,angle=-.80)
        elif kind=='chestBench':bench(y=-.03,z=.65,length=.86,angle=.70)
        elif kind=='ballBench':ball_at((0,-.08,.28),.28)
    elif kind=='benchBehind':bench(y=-.35,z=.45,length=.44)
    elif kind in ('boxBehind','rearBox','step','sideStep','pressBox','footBox','jumpBox','platform','blocks'):
        h=args[0] if args else .32
        x,y,dx,dy=0,0,.60,.55
        if kind=='boxBehind':y=-.35
        elif kind=='rearBox':y=-.51;h=.28
        elif kind=='step':y=.48;dy=.43
        elif kind=='sideStep':x=.55;dy=.62
        elif kind=='pressBox':y=.62;dy=.50
        elif kind=='footBox':y=-.89
        elif kind=='jumpBox':y=.78;dy=.65
        elif kind=='platform':dx=.64;dy=.70
        elif kind=='blocks':
            for xx in [-.73,.73]:box('Elevated barbell plate support',(xx,mid.y,h/2),(.25,.50,h),wood)
            return
        box('Stable exercise platform',(x,y,h/2),(dx,dy,h),wood)
    elif kind in ('wallFront','wallBack'):
        y=args[0] if args else -.16;box('Practice wall',(0,y,1.15),(1.85,.08,2.3),wall)
    elif kind in ('railFront','railSide'):
        if kind=='railFront':
            for x in [-.48,.48]:post(x,.57,1.20)
            rod('Front support rail',(-.49,.57,1.20),(.49,.57,1.20),.027,metal)
        else:rail()
    elif kind in ('pullupRack','invertedRack','ringRack','jumpAssist'):
        height=2.22 if kind!='invertedRack' else 1.18
        for x in [-.70,.70]:post(x,.0,height)
        rod('Pull-up crossbar',(-.70,0,height),(.70,0,height),.026,metal)
        if kind=='ringRack':
            for w in W:
                rod('Ring strap',(w.x,0,height),w+V((0,0,.09)),.015,accent);bpy.ops.mesh.primitive_torus_add(major_radius=.075,minor_radius=.015,major_segments=20,minor_segments=8,location=w);o=bpy.context.object;o.rotation_euler.x=pi/2;o.data.materials.append(wood);objects.append(o)
        if kind=='jumpAssist':
            for s in [-1,1]:rod('Assistance band',(s*.09,0,height),(s*.20,hip.y,hip.z),.014,accent)
        elif args and args[0]:
            # Visible loop attached to the crossbar and under one supported foot.
            foot=A[1]+V((0,.07,-.04))
            rod('Assistance band',(.07,0,height),foot+V((.07,0,0)),.015,accent)
            rod('Assistance band',(.19,0,height),foot+V((.16,0,0)),.015,accent)
            rod('Band under foot',foot+V((.07,0,0)),foot+V((.16,0,0)),.015,accent)
    elif kind=='dipRack':
        for s in [-1,1]:
            post(s*.40,-.32,1.04);rod('Dip handle',(s*.40,-.32,1.04),(s*.40,.32,1.04),.035,metal)
    elif kind=='pulldown':
        band,neutral,single=args;bench(y=-.1,z=.45,length=.4);cable((0,.13,2.05),[W[1]] if single else [mid],band)
        if not single:
            if neutral:
                for w in W:rod('Neutral grip',w+V((0,-.09,0)),w+V((0,.09,0)),.025,metal)
                rod('Pulldown handle',W[0],W[1],.023,metal)
            else:rod('Pulldown bar',W[0]+V((-.07,0,0)),W[1]+V((.07,0,0)),.023,metal)
    elif kind in ('frontCable','frontCableOne','backCable','backCableOne','sideCable','crossCable','cableBehind','ankleCable'):
        if kind=='ankleCable':
            anchor=(-.73,0,.14) if args[0]=='hip_abduction' else (0,.80,.14);cable(anchor,[A[1]])
        elif kind=='cableBehind':cable((0,-.85,.18),[mid],args[0])
        elif kind=='crossCable':
            h=args[0];cable((-.85,0,h),[W[1]]);cable((.85,0,h),[W[0]])
        elif kind=='sideCable':cable(((args[2] if len(args)>2 else -1)*.91,.03,args[0]),[mid],args[1])
        else:
            h=args[0];band=args[1] if len(args)>1 else False;sgn=-1 if kind.startswith('back') else 1
            if kind.endswith('One'):cable((.40,sgn*.94,h),[W[1]],band)
            else:
                cable((0,sgn*.94,h),W,band)
        for w in W:ell('Grip',rubber,w,(.03,.045,.035))
    elif kind=='handBand':rod('Stretch band',W[0],W[1],.013,accent)
    elif kind=='pushupBand':
        for w in W:rod('Resistance band',w,sh+V((0,0,.08)),.012,accent)
    elif kind=='legBand':rod('Loop band',A[0],A[1],.014,accent)
    elif kind=='landmine':
        anchor=(0,-.65,.08);rod('Landmine bar',anchor,mid,.025,metal);rod('Landmine weight',mid-V((0,.085,.08)),mid-V((0,.04,.04)),.12,rubber)
    elif kind=='boardChest':box('Press board',sh+V((0,.17,.12)),(.25,.20,.06),wood)
    elif kind in ('squatRack','pressRack'):
        for x in [-.65,.65]:
            post(x,0,1.75);rod('Safety pin',(x,-.45,.9),(x,.45,.9),.028,metal)
    elif kind=='rackPull':
        h=args[0]
        for x in [-.70,.70]:post(x,mid.y,h+1.05);rod('Rack safety support',(x,mid.y-.36,h),(x,mid.y+.36,h),.035,metal)
    elif kind=='gluteCue':
        for x in [-.09,.09]:ell('Glute contraction highlight',accent,hip+V((x,0,.09)),(.06,.08,.018))
    elif kind=='hipBar':platebar(hip+V((-.27,0,.13)),hip+V((.27,0,.13)))
    elif kind in ('hamBall','backBall','deadbugBall','rollBall'):
        loc={'hamBall':(0,(A[0].y+A[1].y)/2,.28),'backBall':(0,.0,.30),'deadbugBall':(0,-.02,.49),'rollBall':(0,(W[0].y+W[1].y)/2,.29)}[kind];ball_at(loc,.28 if kind!='deadbugBall' else .23)
    elif kind=='sliders':
        for a in A:box('Floor slider',(a.x,a.y,.022),(.19,.23,.03),accent)
    elif kind=='heelDig':
        for a in A:box('Heel contact mat',(a.x,a.y,.01),(.16,.23,.02),accent)
    elif kind=='ankleAnchor':
        for a in A:rod('Ankle anchor',(a.x-.25,a.y,a.z),(a.x+.25,a.y,a.z),.06,pad)
    elif kind=='curlBand':cable((0,-1.14,.10),A,True)
    elif kind=='legCurlMachine':
        bench(y=0,z=.38,length=1.20)
        for a in A:rod('Padded ankle roller',(a.x-.10,a.y,a.z+.06),(a.x+.1,a.y,a.z+.06),.06,pad)
    elif kind=='lineMark':box('Line on floor',(0,0,.01),(.025,1.05,.01),accent)
    elif kind=='jumpMarks':
        for y in [0,1.02]:box('Landing line',(0,y,.01),(.72,.025,.01),accent)
    elif kind=='treadmill':
        incline=args[0];rot=Quaternion((1,0,0),.04 if incline else 0);box('Treadmill belt',(0,0,.045),(.70,1.58,.085),rubber,rot)
        for x in [-.41,.41]:
            box('Treadmill deck rail',(x,0,.06),(.09,1.65,.12),metal,rot);post(x,.70,1.02)
        box('Console',(0,.71,1.09),(.64,.21,.12),pad);rod('Handrail',(-.42,.70,1.02),(.42,.70,1.02),.025,metal)
    elif kind=='bike':
        for y in [-.47,.47]:box('Bike foot',(0,y,.035),(.56,.1,.07),metal)
        rod('Seat mast',(0,-.10,.14),(0,-.10,.78),.045,metal);box('Saddle',(0,-.10,.82),(.20,.30,.10),pad)
        rod('Bike frame',(0,-.10,.16),(0,.45,.98),.05,metal);rod('Handlebar',(-.26,.58,1.13),(.26,.58,1.13),.028,metal)
        rod('Flywheel',(-.065,.34,.35),(.065,.34,.35),.30,rubber)
        for a in A:rod('Pedal crank',(0,.02,.53),(a.x,a.y,a.z-.04),.022,metal);box('Pedal',(a.x,a.y,a.z-.055),(.18,.16,.035),pad)
    elif kind=='rower':
        box('Rowing rail',(0,-.25,.17),(.14,1.70,.10),metal);box('Sliding row seat',(0,hip.y,.32),(.31,.34,.10),pad)
        for x in [-.25,.25]:box('Foot plate',(x,.64,.15),(.18,.24,.07),rubber)
        rod('Flywheel housing',(-.11,.98,.31),(.11,.98,.31),.28,pad);rod('Handle cord',(0,.91,.47),mid,.009,accent);rod('Handle',W[0],W[1],.02,metal)
    else:raise ValueError('Unknown equipment '+kind)

def body(p,offset=(0,0,0),scale=1):
    initial=len(objects)
    hip,sh=V(p['hip']),V(p['sh']);up=(sh-hip).normalized()
    yaw=p.get('yaw',0);lateral=V((cos(yaw),sin(yaw),0));lateral=(lateral-up*lateral.dot(up)).normalized()
    forward=up.cross(lateral).normalized()
    roll=p.get('roll',0)
    if roll:lateral=Quaternion(up,roll)@lateral;forward=up.cross(lateral).normalized()
    # Orthogonal torso rotation, preserving anatomical axes even when horizontal.
    from mathutils import Matrix
    q=Matrix((lateral,forward,up)).transposed().to_quaternion()
    ell('Pelvis',shorts,hip+up*.035,(.158,.108,.13),q)
    ell('Waist',shirt,hip+up*.145,(.135,.105,.20),q)
    ell('Torso',shirt,hip+up*.32,(.205,.119,.238),q)
    ell('Collar',accent,sh-up*.025,(.112,.105,.027),q)
    neck=sh+up*.075;head=sh+up*.185
    ell('Neck',skin,neck,(.062,.063,.104),q);ell('Head',skin,head,(.092,.098,.128),q)
    ell('Hair',hair,head+up*.064-forward*.016,(.093,.102,.072),q);ell('Nose',skin,head+forward*.098-up*.005,(.024,.027,.027),q)
    for i,s in enumerate([-1,1]):
        h=hip+lateral*s*.105;knee=V(p['k'][i]);ankle=V(p['a'][i]);shoulder=sh+lateral*s*.192;elbow=V(p['e'][i]);wrist=V(p['w'][i])
        seg('Thigh',h,knee,.108,.101,skin,.055);seg('Shorts',h,h.lerp(knee,.55),.118,.111,shorts,.060);ell('Knee',skin,knee,(.072,.073,.072));seg('Calf',knee,ankle,.072,.076,skin,.045);ell('Ankle',skin,ankle,(.049,.049,.059))
        fr=Quaternion((1,0,0),float(p['foot'][i]));ell('Training shoe',shoe,ankle+fr@V((0,.078,-.035)),(.067,.135,.064),fr);ell('Sole',sole,ankle+fr@V((0,.078,-.081)),(.071,.139,.025),fr)
        ell('Shoulder',shirt,shoulder,(.098,.091,.105));seg('Upper arm',shoulder,elbow,.054,.055,skin,.035);seg('Sleeve',shoulder,shoulder.lerp(elbow,.40),.080,.073,shirt,.04);ell('Elbow',skin,elbow,(.048,.048,.048));seg('Forearm',elbow,wrist,.047,.044,skin,.030)
        d=(wrist-elbow);d=d.normalized() if d.length>1e-5 else V((0,0,1));ell('Hand',skin,wrist+d*.035,(.043,.028,.057),d.to_track_quat('Z','Y'))
    for desc in p['props']:asset(p,desc)
    if offset!=(0,0,0) or scale!=1:
        for o in objects[initial:]:o.location=o.location*scale+V(offset);o.scale*=scale

def clear():
    for o in objects: bpy.data.objects.remove(o,do_unlink=True)
    objects.clear()
    # Remove orphan mesh objects to keep memory constant through all 788 frames.
    for mesh in list(bpy.data.meshes):
        if mesh.users==0:bpy.data.meshes.remove(mesh)
camera_data=bpy.data.cameras.new('Instruction camera');cam=bpy.data.objects.new('Instruction camera',camera_data);scene.collection.objects.link(cam);scene.camera=cam;cam.data.type='ORTHO'
def camera_params(p,q,f):
    pts=[]
    for r in (p,q):
        pts += [V(r['hip']),V(r['sh'])+V((0,0,.29))]
        for k in ('k','a','e','w'):pts += [V(x) for x in r[k]]
    limits=[(min(v[i] for v in pts),max(v[i] for v in pts)) for i in range(3)]
    # Camera uses anatomy-specific lateral or frontal 3/4 views.
    view=V((5.8,3.65,1.75)) if f in ('lateral_lunge','jump','stepstick','chop','lateral_raise','pallof','reverse_fly','hip_abduction','side_plank','russian_twist') else V((6,2.6,1.5))
    if f in ('prone_raise',):view=V((3.8,1.0,6.0))
    if f=='deadlift' and abs(p['a'][1][0]-p['a'][0][0])>.40:view=V((3.2,6.5,1.5))
    if f in ('carry','stepup'):view=V((4.5,5.0,1.5))
    if f in ('pushup','plank','bird_dog','bear_crawl','mountain_climber','bridge','deadbug','hamstring_curl','bench_press','pullover','triceps_extension','prone_raise','inverted_row'):view=V((5.0,2.6,2.9))
    if f=='prone_raise':view=V((2.0,1.5,6.0))
    target=V(((limits[0][0]+limits[0][1])/2,(limits[1][0]+limits[1][1])/2,(limits[2][1]+min(0,limits[2][0]))/2))
    # Include long equipment or multi-figure sequences in the framing.
    h=max(1.0,limits[2][1]);span=max(limits[0][1]-limits[0][0],limits[1][1]-limits[1][0])
    scale=max(h+.42,span*1.48+.75,2.41)
    if any(d[0]=='wallFront' for r in (p,q) for d in r['props']):view=V((6,-2.9,1.5))
    if any(d[0]=='wallBack' for r in (p,q) for d in r['props']):view=V((6,2.8,1.5))
    if f in ('pullup','hanging_knee','pulldown','snatch','overhead_press','medball'):scale=max(scale,2.85)
    if f in ('erg_row','tread_run','walk','bike','combo','jump','cable_press','pallof','face_pull','chop','pullthrough','lateral_raise','hip_abduction','hip_kickback','reverse_fly','pushdown','crunch','row','inverted_row'):scale=max(scale,2.80)
    if f=='erg_row':scale=max(scale,3.40)
    if any(d[0] in ('backCable','backCableOne') for r in (p,q) for d in r['props']):scale=max(scale,3.35)
    if 'extra' in p or 'extra' in q:scale=max(scale,3.35)
    return target,view,scale
def render(p,fn,target,view,scale):
    clear()
    if 'extra' in p:
        body(p,(.49,0,0),.74);body(p['extra'],(-.49,0,0),.74)
    else:body(p)
    box('Training floor',(0,0,-.04),(200,200,.08),floor)
    cam.location=target+view;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.ortho_scale=scale
    scene.render.filepath=str(fn);bpy.ops.render.render(write_still=True)
def main():
    for e in entries:
        if e.get("source") == "original AI-generated photorealistic two-phase exercise demonstration":continue
        if not first<=e['batch']<=last:continue
        if len(argv)>2 and e['id'] not in set(map(int,argv[2:])):continue
        name=e['exercise'];slug=e['slug'];dest=out/('cga-photo-'+slug+'.webp')
        try:
            old=checkpoint['complete'].get(slug)
            if len(argv)<=2 and old and dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest()==old['sha256']:continue
            a,b,labels,cue=guide(e)
            tar,view,scale=camera_params(a,b,e['family'])
            left,right=frames/(slug+'-a.png'),frames/(slug+'-b.png')
            render(a,left,tar,view,scale);render(b,right,tar,view,scale)
            subprocess.run(['magick',str(left),str(right),'+append','-strip','-quality','84',str(dest)],check=True)
            data=dest.read_bytes()
            checkpoint['complete'][slug]={'exercise':name,'id':e['id'],'batch':e['batch'],'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'left':labels[0],'right':labels[1],'cue':cue,'source':'original CGA articulated 3D illustration','status':'rendered-pending-visual-review'}
            checkpoint_write();print('GUIDE',e['id'],name,len(data),flush=True)
            left.unlink();right.unlink()
        except Exception as ex:
            checkpoint['failures'].append({'exercise':name,'id':e['id'],'batch':e['batch'],'error':str(ex)});checkpoint_write();traceback.print_exc();print('FAILED',e['id'],name,flush=True)
    print('GUIDES',len(checkpoint['complete']),'FAILURE EVENTS',len(checkpoint['failures']),flush=True)
main()
