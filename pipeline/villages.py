# Villages: local peaks in Kontur's 400 m population hexagons (H3 resolution 8) with 100 to 12,000 people in the
# seven hexagons around them. Counted per region, and within 9 km of every fine cell (a circle as large as a region).
import sys;sys.path.insert(0,'..')
import numpy as np,sqlite3,h3.api.numpy_int as h3,finegrid,time
from scipy.spatial import cKDTree
KM=9;t=time.time();ids=np.load('out/grid.npz')['ids'];G=np.load('out/finegrid.npz');A=[];P=[]
cur=sqlite3.connect('dl/k8').execute('select h3,population from population where population>=20')
while r:=cur.fetchmany(1_000_000):
    a=np.array([int(x,16) for x,_ in r],'u8');k=finegrid.index(ids,a)>=0;A.append(a[k]);P.append(np.array([y for _,y in r],'f8')[k])
A=np.concatenate(A);P=np.concatenate(P);D=dict(zip(A.tolist(),P.tolist()));V=[]
for a,p in D.items():
    if p<100:continue
    n=[(D.get(b,0),b) for b in h3.grid_disk(a,1).tolist() if b!=a]
    if (p,a)>max(n) and p+sum(x for x,_ in n)<=12000:V.append(a)
V=np.array(V,'u8');n=np.bincount(finegrid.index(ids,V)//finegrid.CH,minlength=len(ids))
def xyz(la,lo):la,lo=np.radians(la),np.radians(lo);return np.stack([np.cos(la)*np.cos(lo),np.cos(la)*np.sin(lo),np.sin(la)],-1)*6371
la,lo=np.array([h3.cell_to_latlng(c) for c in V]).T
near=cKDTree(xyz(la,lo)).query_ball_point(xyz(G['lat'],G['lon']),KM,return_length=True,workers=-1)
np.savez('out/villages.npz',region=n.astype('u2'),near=near.astype('u2'))
print(len(V),'villages; per region',np.percentile(n,[10,50,90,99,100]),'near',np.percentile(near,[10,50,90,99,100]),time.time()-t)
