import bpy, math, os, sys
from mathutils import Vector, Quaternion
from math import sin,cos,pi
ROOT=os.path.dirname(os.path.abspath(__file__))
exercise=sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='BLENDER_WORKBENCH'
scene.render.resolution_x=480;scene.render.resolution_y=270;scene.render.resolution_percentage=100
scene.render.fps=15;scene.render.image_settings.file_format='PNG'
scene.render.film_transparent=False
scene.display.shading.light='STUDIO'
scene.display.shading.studiolight_rotate_z=.45
scene.display.shading.color_type='MATERIAL'
scene.display.shading.show_shadows=True
scene.display.shading.show_cavity=True
scene.display.shading.cavity_type='BOTH'
scene.display.shading.curvature_ridge_factor=1.3
scene.display.shading.curvature_valley_factor=0.8
scene.display.shading.show_specular_highlight=True
scene.display.shading.background_type='WORLD'
scene.world=bpy.data.worlds.new('CGA studio')
scene.world.color=(.15,.17,.21)
def mat(name,col):
    m=bpy.data.materials.new(name); m.diffuse_color=(*col,1);return m
skin=mat('Warm skin',(.47,.29,.19));shirt=mat('Charcoal performance tee',(.13,.18,.23));shorts=mat('Midnight training shorts',(.075,.09,.13));sole=mat('Sole',(.78,.79,.79));shoe=mat('Training shoe',(.28,.32,.37));hair=mat('Hair',(.055,.04,.035));accent=mat('CGA orange accent',(.96,.26,.065))
floor=mat('Slate training surface',(.23,.27,.31));wall=mat('Neutral practice wall',(.3,.35,.41));line=mat('Floor markers',(.95,.39,.13))
def ell(name,ma):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12)
    o=bpy.context.object;o.name=name;o.data.materials.append(ma)
    for p in o.data.polygons:p.use_smooth=True
    return o
def box(name,loc,scale,ma):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object;o.name=name;o.dimensions=scale;o.data.materials.append(ma);return o
def setell(o,p,scale,rot=None):
    o.location=p;o.scale=scale;o.rotation_mode='QUATERNION';o.rotation_quaternion=rot or Quaternion((1,0,0,0))
def setseg(o,a,b,r1,r2,overlap=0.0):
    a,b=Vector(a),Vector(b);d=b-a
    setell(o,(a+b)/2,(r1,r2,d.length*.5+overlap),d.to_track_quat('Z','Y'))
def vr(p):return Vector(p)
def lerp(a,b,t):return vr(a).lerp(vr(b),t)
# Original articulated model. Clothing, rounded limb volumes, joint contours,
# hand, face, and shoe silhouettes are geometry, not external assets.
obj={}
for key,ma in [('pelvis',shorts),('torso',shirt),('waist',shirt),('neck',skin),('head',skin),('hair',hair),('nose',skin),('collar',accent)]:
    obj[key]=ell(key,ma)
for side in ['L','R']:
    for key,ma in [('shoulder',shirt),('upperarm',skin),('sleeve',shirt),('elbow',skin),('forearm',skin),('hand',skin),('thigh',skin),('short',shorts),('knee',skin),('calf',skin),('ankle',skin),('shoe',shoe),('sole',sole)]:
        obj[side+key]=ell(side+key,ma)
box('Floor',(0,0,-.04),(12,12,.08),floor)
if exercise=='wall-sit':box('Wall',(0,-.14,1.30),(3,.10,2.6),wall)
if exercise=='broad-jump':
    for y in [0,1.45]:box('Landing marker',(0,y,.002),(1.0,.025,.008),line)
# Pose: hip center, shoulders center, knee and ankles in y,z, elbows and wrists in y,z.
# Each side gets a fixed lateral offset, except Russian twist.
def pose(hip,sh,knee,ank,elbow,wrist,foot_angle=0):
    return {'hip':(0,*hip),'sh':(0,*sh),'knee':knee,'ank':ank,'elbow':elbow,'wrist':wrist,'foot_angle':foot_angle}
# Ground contacts: feet fixed at z .105; no heel drift on loading/landing.
stand=pose((0,1.01),(0,1.49),(.02,.57),(0,.11),(.012,1.20),(.05,.97))
# Broad jump uses forward travel; load behind toes, extend, flight, absorb with hips behind feet.
broad=[
(0,stand),(8,pose((-.19,.75),(.04,1.13),(.22,.51),(0,.11),(-.20,1.06),(-.44,.97))),
(13,pose((.14,1.13),(.36,1.55),(.14,.70),(.04,.18),(.62,1.48),(.86,1.58),-.20)),
(17,pose((.65,1.35),(.73,1.82),(.99,1.04),(.61,.84),(.97,1.65),(1.16,1.74),.12)),
(21,pose((1.11,1.02),(1.33,1.43),(1.52,.72),(1.49,.32),(1.56,1.35),(1.76,1.37))),
(25,pose((1.22,.75),(1.44,1.13),(1.66,.51),(1.45,.11),(1.66,1.08),(1.87,1.00))),
(36,pose((1.45,1.01),(1.45,1.49),(1.47,.57),(1.45,.11),(1.46,1.20),(1.50,.97))),(44,pose((1.45,1.01),(1.45,1.49),(1.47,.57),(1.45,.11),(1.46,1.20),(1.50,.97)))]
tuck=[
(0,stand),(8,pose((-.17,.77),(.015,1.17),(.20,.52),(0,.11),(-.25,1.06),(-.41,.98))),
(12,pose((0,1.16),(0,1.64),(0,.74),(0,.28),(.26,1.52),(.31,1.76),-.15)),
(17,pose((0,1.58),(.02,2.06),(.42,1.53),(.29,1.14),(.30,1.85),(.44,1.64),.15)),
(21,pose((0,1.23),(0,1.71),(.12,.80),(.03,.35),(.20,1.46),(.30,1.27))),
(26,pose((-.14,.78),(.06,1.19),(.21,.52),(0,.11),(.29,1.13),(.48,1.03))),
(34,stand),(42,stand)]
wallstart=pose((.025,.98),(.025,1.46),(.27,.55),(.49,.11),(.12,1.17),(.19,.96))
wallhold=pose((.025,.55),(.025,1.03),(.49,.55),(.49,.11),(.24,.84),(.27,1.03))
wallsit=[(0,wallstart),(12,wallhold),(45,wallhold),(58,wallstart)]
# Fixed seated lower body, visibly rotating rib cage and arms; feet remain on floor.
def twist(angle):
    hip=vr((0,.0,.105)); sh=vr((0,-.25,.54))
    return {'hip':hip,'sh':sh,'knee':(.36,.43),'ank':(.60,.11),'elbow':(.05,.49),'wrist':(.16,.45),'foot_angle':0,'twist':angle}
twists=[(0,twist(0)),(12,twist(-.95)),(24,twist(0)),(36,twist(.95)),(48,twist(0))]
sequences={'wall-sit':wallsit,'tuck-jump':tuck,'broad-jump':broad,'russian-twist':twists}
seq=sequences[exercise];scene.frame_end=seq[-1][0]
def interpolate(frame):
    for (a,p),(b,q) in zip(seq,seq[1:]):
        if a<=frame<=b:
            t=(frame-a)/(b-a);t=t*t*(3-2*t)
            return {k:(p[k]+(q[k]-p[k])*t if isinstance(p[k],(int,float)) else lerp(p[k],q[k],t)) for k in p}
    return seq[-1][1]
def draw(p):
    hip=vr(p['hip']);sh=vr(p['sh']);up=(sh-hip).normalized()
    angle=p.get('twist',0); lateral=vr((cos(angle),sin(angle),0)); forward=vr((-sin(angle),cos(angle),0))
    # orient chest to the rotating shoulder line; torso length and breadth constant
    q=up.to_track_quat('Z','Y') @ Quaternion((0,0,1),angle)
    setell(obj['pelvis'],hip+up*.035,(.158,.108,.13),up.to_track_quat('Z','Y'))
    setell(obj['waist'],hip+up*.145,(.135,.105,.20),q)
    setell(obj['torso'],hip+up*.32,(.205,.119,.238),q)
    setell(obj['collar'],sh-up*.025,(.112,.105,.027),q)
    neck=sh+up*.075;head=sh+up*.185
    setell(obj['neck'],neck,(.062,.063,.104),q)
    setell(obj['head'],head,(.092,.098,.128),q)
    setell(obj['hair'],head+up*.064-forward*.016,(.093,.102,.072),q)
    setell(obj['nose'],head+forward*.098-up*.005,(.024,.027,.027),q)
    for i,side in enumerate(['L','R']):
        s=-1 if i==0 else 1
        h=hip+vr((s*.105,0,0)); knee=vr((s*.136,*p['knee'])); ankle=vr((s*.138,*p['ank']))
        # Slightly separated thighs and parallel feet, never crossing.
        setseg(obj[side+'thigh'],h,knee,.108,.101,.055)
        setseg(obj[side+'short'],h,h.lerp(knee,.55),.118,.111,.060)
        setell(obj[side+'knee'],knee,(.072,.073,.072))
        setseg(obj[side+'calf'],knee,ankle,.072,.076,.045)
        setell(obj[side+'ankle'],ankle,(.049,.049,.059))
        footrot=Quaternion((1,0,0),float(p['foot_angle']))
        setell(obj[side+'shoe'],ankle+vr((0,.078,-.035)),(.067,.135,.064),footrot)
        setell(obj[side+'sole'],ankle+vr((0,.078,-.081)),(.071,.139,.025),footrot)
        shoulder=sh + lateral*s*.192
        if exercise=='russian-twist':
            # Hands travel together with trunk, hips stay centered and feet planted.
            elbow=sh+forward*.13 - up*.16 + lateral*s*.22
            wrist=sh+forward*.37 - up*.19 + lateral*s*.035
        else:
            elbow=vr((s*.221,*p['elbow']));wrist=vr((s*.218,*p['wrist']))
        setell(obj[side+'shoulder'],shoulder,(.098,.091,.105))
        setseg(obj[side+'upperarm'],shoulder,elbow,.054,.055,.035)
        setseg(obj[side+'sleeve'],shoulder,shoulder.lerp(elbow,.40),.080,.073,.04)
        setell(obj[side+'elbow'],elbow,(.048,.048,.048))
        setseg(obj[side+'forearm'],elbow,wrist,.047,.044,.030)
        hand=wrist+(wrist-elbow).normalized()*.05
        setell(obj[side+'hand'],hand,(.043,.025,.067),(wrist-elbow).to_track_quat('Z','Y'))
# Orthographic side/three-quarter view provides joint alignment and motion visibility.
target={'broad-jump':(0,.70,1.05),'tuck-jump':(0,0,1.13),'wall-sit':(0,.18,.86),'russian-twist':(0,.15,.42)}[exercise]
scene.camera=bpy.data.objects.new('Instruction camera',bpy.data.cameras.new('Camera'));scene.collection.objects.link(scene.camera)
camera=scene.camera;camera.location=vr(target)+vr((5.8, -3.0 if exercise=='russian-twist' else -1.7, 2.15 if exercise=='russian-twist' else 1.25))
# Russian twist viewed from front three-quarter so alternating rotations read clearly.
if exercise=='russian-twist':camera.location=vr(target)+vr((2.7,7.5,3.0))
if exercise=='wall-sit':camera.location=vr(target)+vr((5.8,2.0,1.25))
camera.rotation_euler=(vr(target)-camera.location).to_track_quat('-Z','Y').to_euler();camera.data.type='ORTHO';camera.data.ortho_scale={'broad-jump':4.4,'tuck-jump':4.6,'wall-sit':3.7,'russian-twist':2.8}[exercise]
out=os.path.join(ROOT,'frames',exercise);os.makedirs(out,exist_ok=True)
for frame in range(scene.frame_end+1):
    draw(interpolate(frame));scene.render.filepath=os.path.join(out,f'{frame:04d}.png');bpy.ops.render.render(write_still=True)
