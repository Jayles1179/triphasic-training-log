"""Structured rig evidence only. This cannot inspect pixels or certify exercise form.
Coordinates: metres, X lateral (negative left), Y forward, Z up.
A=starting pose, B=finish. Geometry must be exporter-measured, not prompt claims.
Always require independent raster review; no auto-approval or image detector.
"""
import json,math,sys
def vector(v):
 if not isinstance(v,list) or len(v)!=3 or any(isinstance(x,bool) or not isinstance(x,(float,int)) or not math.isfinite(x) for x in v):raise ValueError('invalid vector')
 return v
def num(v):
 if isinstance(v,bool) or not isinstance(v,(float,int)) or not math.isfinite(v):raise ValueError('invalid number')
 return v
def diff(a,b):return [x-y for x,y in zip(vector(a),vector(b))]
def norm(a):return math.sqrt(sum(x*x for x in a))
def dot(a,b):return sum(x*y for x,y in zip(a,b))
def distance(a,b):return norm(diff(a,b))
def angle(a,b):
 a,b=vector(a),vector(b);d=norm(a)*norm(b)
 if d<1e-7:raise ValueError('degenerate vector')
 return math.degrees(math.acos(max(-1,min(1,dot(a,b)/d))))
def point(frame,k):return vector(frame['points'][k])
def item(frame,k):return frame['geometry'][k]
def near(a,b,t=.035):return distance(a,b)<=t
def require(v,name,fail):
 if not v:fail.append(name)
def row(a,b,fail):
 for phase,f in [('A',a),('B',b)]:
  seat=item(f,'seat');center=vector(seat['center']);half=vector(seat['half_extents'])
  if any(x<=0 for x in half):raise ValueError('invalid seat')
  p=point(f,'pelvis_contact')
  require(abs(p[0]-center[0])<=half[0] and abs(p[1]-center[1])<=half[1] and abs(p[2]-(center[2]+half[2]))<=.035,phase+':row_seat_contact',fail)
 for side in ('left','right'):
  k0=point(a,side+'_knee')
  require(angle(diff(point(a,side+'_hip'),k0),diff(point(a,side+'_ankle'),k0))<=130,'A:'+side+'_catch_knee_bent',fail)
  k=point(b,side+'_knee')
  require(angle(diff(point(b,side+'_hip'),k),diff(point(b,side+'_ankle'),k)) >=170,'B:'+side+'_knee_near_straight',fail)
def bike(a,b,fail):
 ext=[]
 for phase,f in [('A',a),('B',b)]:
  delta=[]
  for side in ('left','right'):
   handle=vector(item(f,side+'_moving_handle')['grip_center'])
   require(near(point(f,side+'_hand_contact'),handle),phase+':'+side+'_handle_contact',fail)
   require(handle[0]<-.04 if side=='left' else handle[0]>.04,phase+':'+side+'_handle_identity',fail)
   shoulder=point(f,side+'_shoulder')
   delta.append(handle[1]-shoulder[1])
  ext.append(delta)
 require((ext[0][0]-ext[0][1])*(ext[1][0]-ext[1][1])<0 and all(abs(x[0]-x[1])>=.08 for x in ext) and (ext[1][0]-ext[0][0])*(ext[1][1]-ext[0][1])<-.0025,'bike_opposite_phases',fail)
 for side in ('left','right'):
  require(distance(item(a,side+'_moving_handle')['grip_center'],item(b,side+'_moving_handle')['grip_center'])>=.05,side+'_handle_moves',fail)
def treadmill(a,b,fail):
 stance=[]
 for phase,f in [('A',a),('B',b)]:
  deck=item(f,'deck');origin=vector(deck['center']);incline=num(deck['incline_degrees']);halfwidth=num(deck['half_width']);halflength=num(deck['half_length'])
  axis=vector(deck['belt_forward_unit'])
  if min(halfwidth,halflength)<=0 or abs(norm(axis)-1)>.01 or abs(axis[0])>.01 or axis[1]<=0:raise ValueError('invalid belt')
  actual=math.degrees(math.atan2(axis[2],axis[1]))
  require(7<=incline<=9 and 7<=actual<=9 and abs(incline-actual)<=.25,phase+':declared_and_geometry_incline',fail)
  normal=[0,-axis[2],axis[1]]
  supporting=[]
  for side in ('left','right'):
   contacts=[]
   for part in ('heel','toe'):
    offset=diff(point(f,side+'_'+part),origin)
    require(abs(offset[0])<=halfwidth-.01 and abs(dot(offset,axis))<=halflength-.01,phase+':'+side+'_'+part+'_inside_belt',fail)
    height=dot(offset,normal)
    require(height>=-.025,phase+':'+side+'_'+part+'_not_through_belt',fail)
    contacts.append(abs(height)<=.035)
   if any(contacts):supporting.append(side)
  require(bool(supporting),phase+':stance_foot_contact',fail);stance.append(supporting)
 require(stance[0]!=stance[1],'treadmill_alternate_stance',fail)
def slider(a,b,fail):
 # Catalog A = bridge with knees bent, B = extend legs. Contact points
 # are skin/support points (as for row seat), not joint centres. The
 # shoulder/hip/knee body line uses separate bilateral joint centres.
 for phase,f in [('A',a),('B',b)]:
  for side in ('left','right'):
   disc=item(f,side+'_slider');center=vector(disc['center']);radius=num(disc['radius']);top=num(disc['top_z'])
   if radius<=0:raise ValueError('invalid disc')
   heel=point(f,side+'_heel')
   require(point(f,side+'_toe')[2]-heel[2]>=.025,phase+':'+side+'_toe_above_heel',fail)
   knee=point(f,side+'_knee'); bend=angle(diff(point(f,side+'_hip'),knee),diff(point(f,side+'_ankle'),knee))
   require(bend<=135 if phase=='A' else bend>=150,phase+':'+side+'_slider_knee_phase',fail)
   hip=point(f,side+'_hip');shoulder=point(f,side+'_shoulder')
   require(angle(diff(shoulder,hip),diff(knee,hip))>=160,phase+':'+side+'_bridge_body_line',fail)
   require(math.hypot(heel[0]-center[0],heel[1]-center[1])<=radius-.008 and abs(heel[2]-top)<=.025,phase+':'+side+'_heel_on_disc',fail)
  require(distance(item(f,'left_slider')['center'],item(f,'right_slider')['center'])>=num(item(f,'left_slider')['radius'])+num(item(f,'right_slider')['radius']),phase+':distinct_sliders',fail)
  floor=num(item(f,'floor')['surface_z'])
  pelvis=point(f,'pelvis_contact');shoulder=point(f,'shoulder_contact')
  require(abs(shoulder[2]-floor)<=.035,phase+':shoulder_floor_contact',fail)
  require(pelvis[2]-floor>=.04,phase+':hips_elevated',fail)
  for contact,joint in [(pelvis,'hip'),(shoulder,'shoulder')]:
   mid=[(x+y)/2 for x,y in zip(point(f,'left_'+joint),point(f,'right_'+joint))]
   require(math.hypot(contact[0]-mid[0],contact[1]-mid[1])<=.10 and 0<=mid[2]-contact[2]<=.20,phase+':'+joint+'_contact_consistency',fail)
 for side in ('left','right'):
  require(distance(point(b,side+'_heel'),point(b,'pelvis_contact'))-distance(point(a,side+'_heel'),point(a,'pelvis_contact'))>=.08,'B:'+side+'_heel_extended',fail)
def prone(a,b,fail):
 # Original reference reviewed at 19.0s lowered and 17.0s raised:
 # both movement phases use a near-straight T; the bent-elbow setup
 # at the start of the video is not a target exercise pose.
 for phase,f in [('A',a),('B',b)]:
  for side,sign in [('left',-1),('right',1)]:
   arm=diff(point(f,side+'_wrist'),point(f,side+'_shoulder'));thumb=diff(point(f,side+'_thumb_tip'),point(f,side+'_thumb_base'))
   require(angle(arm,[sign,0,0])<=25,phase+':'+side+'_arm_in_T',fail)
   require(angle(thumb,[0,0,1])<=35,phase+':'+side+'_thumb_up',fail)
   require(angle(diff(point(f,side+'_shoulder'),point(f,side+'_elbow')),diff(point(f,side+'_wrist'),point(f,side+'_elbow')))>=165,phase+':'+side+'_elbow_extended',fail)
 for side in ('left','right'):
  require(point(b,side+'_wrist')[2]-point(a,side+'_wrist')[2]>=.025,'B:'+side+'_raised_wrist',fail)
def wall(a,b,fail):
 for phase,f in [('A',a),('B',b)]:
  wall=num(item(f,'wall')['surface_y']);floor=num(item(f,'floor')['surface_z'])
  for side in ('left','right'):
   require(abs(point(f,side+'_palm_contact')[1]-wall)<=.025,phase+':'+side+'_wall_contact',fail)
   require(abs(point(f,side+'_sole_contact')[2]-floor)<=.025,phase+':'+side+'_floor_contact',fail)
   require(near(point(a,side+'_sole_contact'),point(b,side+'_sole_contact'),.025),side+'_fixed_feet',fail)
   require(near(point(a,side+'_palm_contact'),point(b,side+'_palm_contact'),.025),side+'_fixed_palms',fail)
   elbow=point(f,side+'_elbow');bend=angle(diff(point(f,side+'_shoulder'),elbow),diff(point(f,side+'_wrist'),elbow))
   require(bend>=155 if phase=='A' else 65<=bend<=120,phase+':'+side+'_elbow_angle',fail)
checks={'Easy row':row,'Steady row':row,'Alactic bike sprints':bike,'Alactic treadmill sprints':treadmill,'Slider hamstring curl':slider,'Prone T raise':prone,'Wall push-up':wall}
def evaluate(data):
 fail=[]
 try:
  key=data['exercise'];a,b=data['frames']
  if data.get('units')!='metres' or data.get('axes')!='X-lateral/Y-forward/Z-up':raise ValueError('coordinate system')
  if key not in checks:raise ValueError('unknown key')
  checks[key](a,b,fail)
  # Exact rig mesh attestation is metadata, NOT raster face detection.
  face=data.get('head_geometry',{})
  rig_blank=(face.get('kind')=='featureless_rig' and face.get('verified_mesh_sha256') and isinstance(face['verified_mesh_sha256'],str) and len(face['verified_mesh_sha256'])==64 and all(c in '0123456789abcdef' for c in face['verified_mesh_sha256']) and face.get('facial_features')==[] and face.get('hair') is False and face.get('ears') is False)
  if not rig_blank:fail.append('head_geometry_unknown_or_not_featureless')
  return {'exercise':key,'result':'hold' if fail else 'geometry_pass_review_required','failures':list(dict.fromkeys(fail)),'raster_face':'unknown_review_required','independent_review_required':True}
 except (KeyError,ValueError,TypeError,IndexError,AttributeError,OverflowError):return {'exercise':data.get('exercise') if isinstance(data,dict) else None,'result':'hold','failures':['missing_invalid_or_ambiguous_geometry'],'raster_face':'unknown_review_required','independent_review_required':True}
if __name__=='__main__':
 # Bound structured evidence. HOLD is an actionable non-zero exit, never
 # mistaken for approved geometry by a caller relying on process status.
 try:
  raw=sys.stdin.buffer.read(131073)
  data=json.loads(raw) if len(raw)<=131072 else None
 except (ValueError,TypeError,UnicodeError,RecursionError):data=None
 result=evaluate(data)
 print(json.dumps(result,sort_keys=True))
 sys.exit(0 if result['result']=='geometry_pass_review_required' else 2)
