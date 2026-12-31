"""Photographic registration of the WATERFORCE 32G retail sample.
Reading colour and geometry of source pixels only. No photographs or
electrical drawings are written to public assets.
"""
from pathlib import Path
import hashlib
import json
import math
import cv2 as cv
import numpy as np

here = Path(__file__).resolve().parent
source = here / '../../references/wbody-0.jpg'
public = here / '../../../packages/renderer/src/recipes/water-metric.ts'
# Control points: screw rings measured independently in a near-normal and
# an oblique view. The modified power connector from the normal view is
# deliberately excluded. The orthographic horizontal scale uses CN1.
assert hashlib.sha256(source.read_bytes()).hexdigest()=='df28070845d1f4314a8f7e4edf0802944f0a1313d5384c30966d35e44420a5d3'
R=cv.imread(str(source)); assert R.shape[:2]==(2252,4000);f=4000/1128
s=np.array([[95,47,215,62],[153,32,307,49],[297,45,523,67],[431,37,715,65],[524,43,847,73],[619,40,977,73],[619,113,1010,151],[59,117,133,141],[235,93,426,116],[392,91,667,119],[234,284,409,380],[394,283,708,377],[88,332,101,470],[299,334,531,466],[420,326,768,453],[555,311,1008,425],[61,360,26,523]],dtype=float)
pts=s[:,2:]*f
def seek(im,points):
 out=[]
 for u,v in points.astype(int):
  w=41
  win=im[v-w:v+w,u-w:u+w].astype(float)
  y,x=np.indices(win.shape[:2]);b,g,r=win.transpose(2,0,1)
  good=((x-w)**2+(y-w)**2<w*w)&(r>148)&(r-g>26)&(g-b>8)
  wx=x[good];wy=y[good]
  if len(wx)<135: out.append([u,v]);continue
  A=np.stack([wx,wy,np.ones_like(wx)],1)
  a,c,d=np.linalg.lstsq(A,wx**2+wy**2,rcond=None)[0]
  out.append([float(u-w+a/2),float(v-w+c/2)])
 return np.array(out)
src=seek(R,pts)
to=(s[:,:2]-[8,-2.32])/[2.62,2.615]
fit,mask=cv.findHomography(src,to,cv.RANSAC,.89)
def metric(uv):
 x=np.array(uv,dtype=float).reshape(-1,1,2)
 return cv.perspectiveTransform(x,fit).reshape(-1,2)
projected=metric(src)

err=np.linalg.norm(to-projected,axis=1)
assert np.max(err)<1.03 and np.mean(err)<.47
inverse=np.linalg.inv(fit)
holes=[[round(x,2),round(y,2),3.12 if i in range(8,12) else 2.99] for i,(x,y) in enumerate(to)]
parts=[]
numbers={}
def put(kind,x,y,w,h,code=''):
 it=[kind,round(float(x),2),round(float(y),2),w,h,code]
 parts.append(it)
 numbers[kind]=numbers.get(kind,0)+1
 return it
def add(kind,u,v,w,h,code=''):
 return put(kind,(u-8)/2.62,(v+2.32)/2.615,w,h,code)
def why(it):
 a,x,y,w,h,_=it
 for i,(u,v,r) in enumerate(holes):
  gap=math.hypot(max(0,abs(u-x)-w/2),max(0,abs(v-y)-h/2))-r
  if gap<-.001:return 'bore #%d'%i,round(-gap,2)
 for p in parts:
  if it is p: break
  a2,u,v,W,H,c=p
  penetration=min((W+w)/2-abs(u-x),(H+h)/2-abs(v-y))
  if penetration>0.002:return p,round(penetration,2)
 return None

# Unlike the smaller die on 5080, GB202 uses the large metal perimeter frame.
add('gpu',313.5,187,62.1,55.41,'GB202-300-A1')
# GDDR7 positions read in left-to-right and top-to-bottom order. The
# identifiers are corroborated by the 1.0 reference and memory sheets.
for i,m in enumerate([810,809,808,807]):
 add('ddr',260.18+35.09*i,93.8,12,14,'M'+str(m))
for u,row in [(205.96,[811,812,906,904,903]),(421.58,[805,801,802,803,804])]:
 for i,m in enumerate(row):
  add('ddr',u,118.14+34.69*i,14,12,'M'+str(m))
for u,m in [(263.46,902),(365.47,806)]:
 add('ddr',u,279,14,12,'M'+str(m))

# Audited source centroids and estimated package-height corrections.
# Re-run ../graphics/face-survey.py --snapshot against the pinned originals
# to reproduce the numeric table. No inferred phase counts or IC codes.
faces={
 17:(53.89,25.36),18:(44.4,26.57),19:(64.24,24.8),20:(53.74,33.37),21:(44.04,34.24),22:(64.0,32.85),
 23:(53.56,41.53),24:(43.82,42.08),25:(63.67,40.88),26:(53.22,49.42),27:(43.59,50.33),28:(63.43,50.0),
 29:(53.04,57.48),30:(43.51,58.31),31:(63.23,58.97),32:(52.88,65.67),33:(43.12,66.3),34:(63.18,67.21),
 35:(52.7,73.87),36:(43.34,74.64),37:(63.42,77.08),38:(52.52,82.02),39:(43.24,82.92),40:(63.09,85.58),
 41:(52.37,90.4),42:(43.16,91.17),43:(62.99,94.66),44:(52.25,98.77),45:(42.88,99.18),46:(62.88,103.54),
 47:(52.13,107.1),48:(42.58,107.53),49:(62.65,112.66),50:(52.07,115.72),51:(42.23,116.01),52:(62.69,121.76),
 53:(179.07,24.11),54:(188.99,24.95),55:(168.83,22.95),56:(179.64,32.28),57:(188.87,33.27),58:(168.96,32.58),
 59:(179.78,40.16),60:(189.1,41.36),61:(169.29,41.4),62:(180.02,48.47),63:(189.21,49.34),64:(169.3,50.42),
 65:(180.17,56.45),66:(189.59,57.63),67:(169.39,58.96),68:(180.49,64.7),69:(189.74,65.68),70:(169.43,67.48),
 71:(180.7,72.94),72:(190.17,74.23),73:(169.88,76.59),74:(180.91,81.22),75:(190.25,82.41),76:(169.74,85.3),
 77:(180.8,89.67),78:(190.6,90.18),79:(170.33,94.39),80:(181.38,97.97),81:(190.79,98.71),82:(170.6,102.99),
 83:(181.56,106.33),84:(190.89,107.19),85:(162.43,33.08),86:(181.77,114.89),87:(191.35,115.29),88:(170.38,112.95),
 89:(181.99,123.48),90:(191.36,123.94),91:(170.7,121.81),92:(77.94,32.83),93:(102.63,25.26),94:(129.89,24.66),
 95:(155.48,31.98),96:(77.27,113.79),97:(156.43,113.23),98:(85.36,29.69),99:(93.32,26.03),100:(139.59,25.43),
 101:(147.69,29.59),102:(85.07,117.1),103:(148.31,117.92),136:(24.55,26.3),139:(118.04,111.18),141:(209.36,34.74),
 142:(209.75,42.93),144:(69.94,120.15),145:(113.53,120.59),146:(127.33,121.02),149:(81.22,125.19),150:(107.01,121.03),
 151:(134.23,120.03),177:(69.82,110.8),178:(164.13,110.59),179:(163.96,120.9),181:(112.98,25.46),182:(119.97,25.41),
 183:(70.45,27.36),184:(85.08,125.68),
}
def measured(kind,w,h,code=''):
 return put(kind,*faces[len(parts)],w,h,code)
# Both columns have 12 black packages, despite different inductor counts.
# Index 85 is the extra body inboard at the upper right, not a 13th row.
image470={19,22,25,28,37,40,43,58,61,64,67,70,73,76,85,88,91}
for i in range(25):
 measured('choke',9.63,7.34,'R22' if i==20 else 'R10')
 measured('drmos',5,5)
 measured('poly',4.3,7.32,'470' if len(parts) in image470 else '')
for w,h in [(7.45,9.51),(9.48,7.39),(9.4,7.39),(7.39,9.51),(7.39,9.51),(7.39,9.51)]:
 measured('auxmem',w,h,'R22')
for i in range(6):measured('drmos',5,5)
# Side-wall parallax matters for tall components. The original sample has
# 12 + 15 + 2 + 2 visible cans. The first two left pitches are not uniform.
# Snapshot of ../graphics/cap-survey.py, validated by check-letters.mjs.
# Slot 104 was a spurious extra cylinder. Use the observed 4R7 by R005
# instead, preserving the other component indices for artwork consumers.
assert len(parts)==104
put('aux',49.47,123.86,6.45,6.51,'4R7')
cans=[
 (35.79,35.11),(35.65,44.25),(34.68,52.92),(34.54,59.79),(34.33,66.54),(34.18,73.25),
 (34.01,79.97),(33.73,86.91),(33.6,93.88),(33.39,100.67),(33.25,107.78),(33.09,114.85),
 (198.05,25.91),(198.26,32.75),(198.46,39.53),(198.56,46.34),(198.73,53.04),
 (199.03,59.87),(199.21,66.68),(199.37,73.65),(199.66,80.29),(199.87,87.22),
 (200.09,94.08),(200.35,101.02),(200.56,107.96),(200.76,115.02),(201.06,121.94),
 (85.9,19.47),(146.98,18.62),(91.25,123.43),(143.46,123.92)]
for i,(x,y) in enumerate(cans,105):
 # Second exposure confirms #134. The right edge of #135 remains cropped.
 put('can',x,y,6.3,6.3,'560' if i==112 else '270' if i<135 else '')
measured('pwm',7,7)
# Holtek 48-pin package, 7 mm body with nominal 9 mm gull-wing span.
put('mcu',214.92,77.72,9,9,'')
put('smt-dnp',232.38,72.84,7.42,8.52,'4')
measured('rom',5.77,4.71)
put('aux',71.32,17.17,6.43,6.55,'4R7')
for i in range(2):measured('aux',9.63,7.34,'R22')
put('aux',56.8,123.33,5.37,5.47,'R68')
# A rectangular black case with two end terminals. Use a shared body
# silhouette but leave the unconfirmed rating and manufacturer blank.
measured('poly',4.35,6.25)
measured('aux',6.78,6.78,'2R2')
measured('aux',5.51,5.51,'R68')
put('aux',226.92,83.65,6.51,6.51,'4R7')
put('tpair',78.67,20.20,4.63,2.12,'2')
measured('sot3',2.12,1.94)
measured('auxic',4.25,4.25)
measured('auxic',4.26,4.26)
put('auxic',212.95,53.81,4.05,4.05)
for x,y in [(207.13,93.02),(211.41,93.39),(214.55,108.64)]:
 put('sot3',x,y,3.01,2.78)
put('shunt',54.79,128.92,6.25,3.15,'R005')
put('smt-dnp',224.55,61.68,4.33,3.54,'3')
for i,y in enumerate([155.43,210.11,266.89,319.23]):
 add('port',60.94 if i<3 else 58.1,y,15.88 if i<3 else 15.14,17.97 if i<3 else 16.45,'DP' if i<3 else 'HDMI')
add('socket',577.63,44.22,18.99,12.74)
# Preserve both as-fitted fan headers from the independent oblique P6
# registration. Uncorrected board-plane projections collide with P6 sense.
put('header',220.79,96.62,9.31,3.9,'3')
put('header',220.7,106.23,3.9,9.31,'3')
put('wafer',231.35,128.90,15.48,6.26,'12')
# The optional right-angle connector in the mod article is not present on
# the original card. Only plated contacts and the blank courtyard remain.
add('dnp',614,290.12,11.4,18.91)
put('pads',214.57,127.49,13.74,5.61,'12')
put('pads',236.45,96.71,5.52,10.38,'4')
put('mixed-dnp',230.43,31.43,14.22,12.46,'4')
for x,y in [(101.05,19.02),(126.27,18.94),(136.57,18.94)]:
 put('pads',x,y,9.52,2.10,'4')
assert len(parts)==173
# Independent new indices, leaving all pre-existing anchors stable.
put('so8',234.90,83.61,3.15,3.66)
for x in (209.68,218.08):put('shunt',x,26.95,3.16,4.56)
put('pads',237.63,57.64,3.36,11.52,'5')
measured('poly',4.19,7.3)
measured('poly',4.26,7.3)
measured('poly',4.26,7.30)
put('tpair',153.33,19.35,4.63,2.12,'2')
measured('poly',4.14,7.29,'470')
measured('poly',4.14,7.29,'470')
measured('poly',4.11,7.13,'470')
measured('sot3',1.94,2.12)
assert len(parts)==185 and all(parts[i][1:3]==list(v) for i,v in faces.items())
# Pad data are registered in the component-side XY datum. A vacant SMT
# footprint has no conductive barrel and cannot be filled with an IC.
empty={
 138:dict(frame=[232.38,72.91,6.92,3.42],smd=[[x,69.92,1.48,2.21]for x in (230.10,232.38,234.66)]+[[232.38,75.98,3.78,2.09]]),
 157:dict(frame=[224.55,61.68,4.14,3.49],smd=[[223.51,61.68,1.21,.73],[225.57,60.76,1.21,.73],[225.57,62.60,1.21,.73]]),
 169:dict(frame=[230.43,31.43,14.05,8.36],smd=[[x,y,2.03,2.12]for x in (227.52,233.34)for y in (26.41,36.45)],holes=[[x,31.43,.86]for x in (228.24,232.62)])}
canTurns={i:(90 if i in (105,106,132,133) else 180 if i==112 or 117<=i<=131 else 0) for i in range(105,136)}
bad=[]
for it in parts:
 problem=why(it)
 if problem:bad.append([it[:3],*problem])
if bad:
 for p in bad:print(*p)
 raise ValueError('%d package and fastener conflicts'%len(bad))

# Optical candidates. A two-terminal part needs two distinct reflective
# contacts, a compatible pitch and a different intervening body. Single
# unpaired pads never become chips. This assigns no electrical values.
L=cv.cvtColor(R,cv.COLOR_BGR2GRAY)
imageH,imageW=R.shape[:2]
# A bright fleck on a cylindrical shoulder cannot qualify as a land on
# the PCB behind it. Project the occupied volume into the original camera.
# This is an exclusion test only. Heights are visual reconstruction bounds.
def exclusion():
 H=np.linalg.inv(cv.findHomography(src,np.round(to,2),0)[0])
 H/=H[2,2]
 A=H.copy()
 A[0]-=imageW*.5*H[2];A[1]-=imageH*.5*H[2]
 focal=math.sqrt((np.dot(A[:2,0],A[:2,0])-np.dot(A[:2,1],A[:2,1]))/(A[2,1]**2-A[2,0]**2))
 assert 3050<focal<3250
 K=np.array([[focal,0,imageW*.5],[0,focal,imageH*.5],[0,0,1.]])
 basis=np.linalg.inv(K)@H
 normal=K@np.cross(basis[:,0],basis[:,1])/np.linalg.norm(basis[:,:2],axis=0).mean()
 limits={'can':7.1,'aux':4.09,'auxmem':4.56,'choke':4.56,'poly':2.02,'header':5.97,'wafer':5.97,
         'drmos':1.16,'ddr':1.16,'auxic':1.16,'pwm':1.16,'mcu':1.5,'rom':1.42,'sot3':1.08,'so8':1.11,
         'shunt':.72,'gpu':1.64,'port':8.67,'socket':8.07}
 out=np.zeros((imageH,imageW),dtype=np.uint8)
 for kind,x,y,w,h,topmark in parts:
  if kind not in limits:continue
  margin=.42 if kind=='header' else .12
  if kind=='aux' and topmark=='R22': upper=4.556
  else: upper=limits[kind]
  footprint=np.array([[x+sx*(w/2+margin),y+sy*(h/2+margin),1] for sx in [-1,1] for sy in [-1,1]])
  base=footprint@H.T
  shell=np.vstack([base,base-upper*normal])
  px=np.rint(shell[:,:2]/shell[:,2:]).astype('int32')
  cv.fillConvexPoly(out,cv.convexHull(px),1)
 return out
occlusion=exclusion()
blocked=0
regions,values,stats,centers=cv.connectedComponentsWithStats((L>161).astype('uint8'))
def project(pixel):
 x,y=pixel
 f=inverse
 u=f[0,0]*x+f[0,1]*y+f[0,2]
 v=f[1,0]*x+f[1,1]*y+f[1,2]
 h=f[2,0]*x+f[2,1]*y+f[2,2]
 return int(round(u/h)),int(round(v/h))
def color(x,y):
 u,v=project((x,y))
 if not (3<u<imageW-3 and 3<v<imageH-3):return [0,0,0]
 return np.median(R[v-2:v+3,u-2:u+3],axis=(0,1))
contacts=[]
for i,(u,v,w,h,area) in enumerate(stats):
 if not (13<=area<=260 and .45<=area/(w*h) and 3<=w<=22 and 3<=h<=23):continue
 if np.any(occlusion[v:v+h,u:u+w]):
  blocked+=1
  continue
 x,y=centers[i]
 a,b=metric([[x,y],[x+w,y+h]])
 W,H=b-a
 x,y=a
 if not (18.61<x<238 and 10.5<y<132 and .12<W<1.59 and .15<H<1.56):continue
 if x<54 and y>127.83:continue
 if x>203 and y<23:continue
 if x>226.31 and y>90:continue
 if x>235 and y<60:continue
 if x>82 and x<150 and y>129:continue
 contacts.append((x,y,W,H,area))
contacts.sort()
optical=[]
for i,(x,y,w,h,a) in enumerate(contacts):
 for j in range(i+1,len(contacts)):
  u,v,W,H,A=contacts[j]
  if u-x>2.17:break
  if abs(v-y)>2.17:continue
  if max(A,a)/min(A,a)>1.76:continue
  if max(w,W)/min(w,W)>1.69 or max(h,H)/min(h,H)>1.64:continue
  dx,dy=abs(x-u),abs(y-v)
  if min(dx,dy)>.143:continue
  pitch=max(dx,dy)
  if pitch<.608:continue
  cross=((w+W) if dx<dy else (h+H))*.5
  length=((h+H) if dx<dy else (w+W))*.5
  if length>cross*.95 or length>pitch*.59:continue
  px,py=(x+u)/2,(y+v)/2
  size=min([[.774,1,.5],[1.298,1.6,.8],[1.7,2,1.25]],key=lambda s:abs(pitch-s[0])+.47*abs(cross-s[2]))
  pitchErr=abs(pitch-size[0])/size[0]
  sizeErr=abs(cross-size[2])/size[2]
  if pitchErr>.204 or sizeErr>.389:continue
  b0,g0,r0=color(px,py)
  if r0>211 or g0>171 or r0<24: continue
  kind='ml' if r0-b0>13 and g0-b0>6 and g0>61 else 'r'
  if kind=='r' and max(b0,r0)>119:continue
  # Do not bridge separate parts, lettering or the edge of a QFN.
  blue,green,red=color(px+(dy>dx)*size[2]*.73,py+(dy<dx)*size[2]*.73)
  if min(blue,green,red)>156:continue
  fitScore=pitchErr+sizeErr*.64+abs(a-A)/(a+A)+min(dx,dy)*2
  optical.append((fitScore,i,j,kind,float(px),float(py),*size[1:]))
# Vertical packages keep the same standard body dimensions.
used=set()
base=len(parts)
for score,i,j,kind,x,y,*dims in sorted(optical):
 if i in used or j in used:continue
 a,b=contacts[i],contacts[j]
 if abs(a[1]-b[1])>abs(a[0]-b[0]):
  dims=dims[::-1]
 it=[kind,round(x,2),round(y,2),*dims,'']
 if why(it):continue
 put(kind,x,y,*dims)
 used.update([i,j])
# Retain other distinctly visible but unclassified contacts only as lands.
fitted=len(parts)
for i,(x,y,w,h,a) in enumerate(contacts):
 if i in used or min(w,h)<.22 or max(w,h)>.88 or max(w,h)/min(w,h)>2.65:continue
 W,H=round(float(w)*.91,2),round(float(h)*.91,2)
 if not why(['land',round(float(x),2),round(float(y),2),W,H,'']):
  put('land',x,y,W,H)
assert not any(why(p) for p in parts)
print(json.dumps(dict(counts=numbers,body=base,optical=fitted-base,pads=len(parts)-fitted,residual=round(float(np.max(err)),3))))
assert numbers['ddr']==16 and numbers['drmos']==31 and numbers['choke']==25
assert numbers['can']==31 and parts[112][-1]=='560' and parts[156][-1]=='R005'
for i,site in empty.items():
 kind,x,y,w,h,n=parts[i]
 assert len(site['smd'])==int(n)
 assert all(abs(u-x)+a/2<=w/2 and abs(v-y)+b/2<=h/2 for u,v,a,b in site['smd'])
# Project the unoccupied PCB plane for the non-text component outlines.
# They are independent from top-cover lettering and from the solder mask.
projection=np.linalg.inv(cv.findHomography(src,np.round(to,2),0)[0])
projection/=projection[2,2]
def sample(x,y):
 n=np.stack([x,y,np.ones_like(x)],-1)@projection.T
 return cv.remap(L,np.float32(n[:,:,:2]/n[:,:,2:]),None,cv.INTER_LINEAR).astype(float)
# The measured white ink around the two power banks is distinct from
# pale copper and solder. No routed trace or serial is reconstructed.
def outlines(C):
 # Candidate lengths from the shared stencil at indices 38 and 77.
 # Only segments with actual optical support on the individual package
 # survive. The inner bank of R22s is checked separately.
 for i,(kind,x,y,w,h,label) in enumerate(C):
  if kind=='choke':
   # The long lugs are on the memory side of the power banks.
   side=1 if x<100 else -1
   for sign in [-1,1]:
    segments=[(4.920,3.397,5.521,3.397),(5.521,3.397,5.521,2.048),
              (4.920,2.876,5.521,2.876),(6.19,4.032,6.19,2.051)]
    if sign<0 or i in (50,89):segments.append((4.233,4.032,6.23,4.032))
    for j,(a,b,c,d) in enumerate(segments):
     yield i,'lug-'+str(j),[x+a*side,y+b*sign,x+c*side,y+d*sign]
  if kind=='poly':
   for sign in [-1,1]:
    for j,(a,b,c,d) in enumerate([(2.851,-3.293,2.851,2.671),(2.851,-3.293,2.249,-3.894),
                (2.851,2.671,2.263,2.671),(2.263,2.671,2.263,3.941),(2.263,3.941,1.693,3.941)]):
     yield i,'pole-'+str(j),[x+a*sign,y+b,x+c*sign,y+d]
  if kind=='auxmem' or i in (141,142):
   for sign in [-1,1]:
    if w>h:
     ends=[(w/2+1.08,1.974,w/2+1.08,h/2+.386),(w/2+.334,1.974,w/2+.334,h/2+.046),
           (w/2+1.08,h/2+.386,-w/2-1.08,h/2+.386),(w/2+.334,h/2+.046,-w/2-.334,h/2+.046)]
    else:
     ends=[(1.938,h/2+.74,w/2+.46,h/2+.74),(1.938,h/2+.27,w/2+.08,h/2+.27),
           (w/2+.46,h/2+.74,w/2+.46,-h/2-.74),(w/2+.08,h/2+.27,w/2+.08,-h/2-.27)]
    for j,(a,b,c,d) in enumerate(ends):
     yield i,'edge-'+str(j),[x+a*sign,y+b*sign,x+c*sign,y+d*sign]
def inspect(line):
 x,y,u,v=line
 span=np.hypot(u-x,v-y);n=max(10,round(span/.065))
 # Perpendicular samples give an ink response, requiring dark solder
 # mask on both sides. Occluded or burned-out strokes disappear.
 nx,ny=(v-y)/span,(x-u)/span
 s=np.arange(-.462,.463,.038)
 t=np.linspace(.07,.93,n)[None,:]
 X=x+t*(u-x)+nx*s[:,None]
 Y=y+t*(v-y)+ny*s[:,None]
 centre=sample(X,Y)
 a=sample(X+nx*.224,Y+ny*.224);b=sample(X-nx*.224,Y-ny*.224)
 score=((centre>143)&(centre>np.maximum(a,b)+29)&(centre>(a+b)*.5+59)).mean(axis=1)
 j=np.argmax(score-.21*np.abs(s))
 return score[j],s[j]
def screen(C,hardware,holes):
 # Prevent ink from crossing drill rings, the actual folded lugs, other
 # bodies or isolated lands. Use the assembled body dimensions here.
 exclusions=[]
 for k,(kind,x,y,w,h,code)in enumerate(hardware):
  if kind in ('auxmem','choke'):
   d=1 if kind=='auxmem' or x<100 else -1
   for j,length in enumerate((1.42,2.07)):
    r=d*(4.755+length*.5)*(2*j-1)
    if w>h:exclusions.append([x+r,y,length/2,1.73])
    else:exclusions.append([x,y+r,1.73,length/2])
  exclusions.append([x,y,w*.5,h*.5])
 exclusions.extend([x,y,r,r]for x,y,r in holes)
 block=np.asarray(exclusions)
 result=[];counts=[0,0,0];proof=[]
 for index,tag,line in outlines(C):
  counts[0]+=1
  score,corr=inspect(line)
  if score<.42:continue
  counts[1]+=1
  x,y,u,v=line
  thickness=.147 if tag.startswith('pole')else .127
  centre=np.array([(x+u)*.5,(y+v)*.5])
  span=np.abs(np.array([x-u,y-v]))*.5
  g=abs(centre-block[:,:2])-span-block[:,2:]
  if np.min(g.max(axis=1))<thickness/2+.006:continue
  counts[2]+=1
  result.append([*[round(c,3)for c in line],thickness])
  proof.append([index,tag,round(float(score),3),round(float(corr),3)])
 return result,counts,proof

ink,inkCounts,inkProof=screen(parts[:base],parts,holes)
assert len(ink)>=300 and inkCounts[2]<=inkCounts[1]<=inkCounts[0]
print('screen motifs, matched, unobstructed',inkCounts)
result=dict(outlines=ink,components=parts[:base],passives=parts[base:fitted],lands=[p[1:5] for p in parts[fitted:]],holes=holes,canTurns=canTurns,empty=empty)
public.write_text('// 32G retail assembly reconstructed by parts/water-layout.py\n// Logical board design alternatives are not fitted here.\nexport const waterLayout='+json.dumps(result,separators=(',',':')).replace('],["','],\n["')+'\n',encoding='utf-8')
(here/'water-checks.json').write_text(json.dumps(dict(landmarks=len(holes),maximum_mm=float(np.max(err)),mean_mm=float(np.mean(err)),counts=numbers,inkCandidates=inkCounts[0],inkMatched=inkCounts[1],inkClear=inkCounts[2],occluded_candidates=blocked,candidates=len(optical),applied=fitted-base,unclassified=len(parts)-fitted),indent=2),encoding='utf-8')

