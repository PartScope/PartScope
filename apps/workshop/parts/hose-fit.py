"""Adjust display routing of both flexible hoses while keeping true length.
Coordinates represent a free standing studio pose, not a specified bend.
"""
import numpy as np
d=np.linspace(0,1,37)
w=1-d
basis=np.stack([w**3,3*d*w*w,3*d*d*w,d**3],axis=1)
def path(i,span,B=0,C=0,E=0,T=0,xB=0,ty=0,Z=-75.8,Y=-91.8):
 y=104.56+16*i;z=1.39;fy=Y+(1-2*i)*34.31
 ax,ay=285.7,fy
 a=[244.73,y,z]
 b=[301+span,(y+fy)*.5+12+ty,B]
 c=[ax+48,ay,C]
 e=[ax,ay,Z+6.91]
 p=basis@np.array([a,[311,y,z],[b[0],y-34+T,B+E],b])
 q=basis@np.array([b,[b[0],fy+28.32+xB,B-E],[c[0]+42,ay,C],c])
 r=basis@np.array([c,[ax+21.42,ay,C],[ax,ay,Z*.33],e])
 return np.r_[p,q[1:],r[1:]]
def project(p,A=.274,B=.406,C=.128):
 x,y,z=(p-[150,-13,-23]).T;y=-y
 a,b=x*np.cos(C)-y*np.sin(C),x*np.sin(C)+y*np.cos(C)
 X,D=np.cos(B)*a+np.sin(B)*z,np.cos(B)*z-np.sin(B)*a
 Y=np.cos(A)*b-np.sin(A)*D;Z=np.sin(A)*b+np.cos(A)*D
 return np.stack([X,Y],axis=1)/(1-Z[:,None]/1094)
def route(i,args):
 lo,hi=-5,226
 for j in range(17):
  mid=(lo+hi)*.5
  p=path(i,mid,*args)
  if np.linalg.norm(np.diff(p,axis=0),axis=-1).sum()<460:lo=mid
  else:hi=mid
 ds=np.diff(p,axis=0);v=ds/np.linalg.norm(ds,axis=-1,keepdims=True)
 radii=np.linalg.norm(ds[1:]+ds[:-1],axis=1)/2/np.maximum(np.linalg.norm(np.diff(v,axis=0),axis=1),1e-5)
 return p,round(np.min(radii),1),np.argmin(radii)
def probe(a,b):
 p,r,t=route(0,a);q,s,u=route(1,b)
 A,B=project(p),project(q)
 d0=np.linalg.norm(p[:,None,:]-q[None,:,:],axis=-1)
 d1=np.linalg.norm(A[:,None,:]-B[None,:,:],axis=-1)
 j=np.unravel_index(np.argmin(d0),d0.shape);l=np.unravel_index(np.argmin(d1),d1.shape)
 print('ext',np.round([p[:,0].max(),q[:,0].max()],1),'   R',r,s,t,u,'  D3/2',round(d0.min(),1),round(d1.min(),1),*j,*l)
if __name__=='__main__':
 for z in [-67,-50,-35,-20,0]:
  probe((z,10,0),(5,1,0))
