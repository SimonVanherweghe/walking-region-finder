# public/data/fine: one gzipped file per H3 resolution 3 cell, loaded when the map is zoomed in.
# A file holds the regions of that cell in the order of cells.bin, 49 fine cells each (see finegrid.py):
# the columns of COLS one after the other, then per region and per airport in its list 49 drive times.
import sys;sys.path.insert(0,'..')
import numpy as np,json,h3,h3.api.numpy_int as hn,sqlite3,gzip,os,shutil,time,finegrid
from scipy.spatial import cKDTree
t=time.time();OUT='../../public/data/';CH=finegrid.CH
g=np.load('out/grid.npz');ids=g['ids'];G=np.load('out/finegrid.npz');N=len(G['ids']);nb1,nb3=G['nb1'],G['nb3']
land=G['land'].astype('f8');area=np.array([hn.cell_area(c) for c in ids]).repeat(CH)/CH*land
def near(x,nb):
    "sum over the cell and its neighbours"
    x=np.append(x,0.);return np.concatenate([x[p].sum(1) for p in np.array_split(nb,50)])
# terrain; the climb is measured over the same 19 km wide circle as a region, the rest in the cell itself
H=np.load('out/dem7h.npy');S=np.load('out/dem7s.npy');EB=np.arange(-50,4801,25.)
def pct(h,p):
    c=np.cumsum(h,1,dtype='f8');n=c[:,-1:];k=np.minimum((c<p*n).sum(1),h.shape[1]-1);r=np.arange(len(h))
    b=np.where(k>0,c[r,k-1],0);return EB[k]+25*np.clip((p*n[:,0]-b)/np.maximum(h[r,k],1),0,1)
n=np.maximum(S[:,0],1);ok=S[:,0]>0;mean=np.maximum(np.where(ok,S[:,1]/n,0),0);slope=np.where(ok,S[:,2]/n,0)
top=np.maximum(np.where(ok,np.minimum(pct(H,.99),S[:,3]),0),0)
HX=np.vstack([H,np.zeros((1,H.shape[1]),'u2')]);mxx=np.append(S[:,3],-1e9);rel=np.zeros(N)
for p in np.array_split(np.arange(N),300):
    h=np.zeros((len(p),H.shape[1]),'u4')
    for q in range(nb3.shape[1]):h+=HX[nb3[p,q]]
    rel[p]=np.where(h.sum(1)>0,np.maximum(np.minimum(pct(h,.99),mxx[nb3[p]].max(1))-np.maximum(pct(h,.05),0),0),0)
print('terrain',time.time()-t,flush=True)
F=[('top',top,'<u2',1),('mean',mean,'<u2',1),('slope',slope,'<u2',.01),('relief',rel,'<u2',1)]
a1=np.maximum(near(area,nb1),10);O=np.load('out/net7.npy')
for k,nm in enumerate(('pathloops','markloops','nodeloops')):F.append((nm,O[:,k]/a1*100,'<u2',.1))
# hotels and restaurants within 9 km: a circle as large as an average region, so the slider means the same
Q=np.load('out/near7.npy')
for k,nm in enumerate(('hotels','stays','food')):F.append((nm,Q[:,k],'<u2',1))
F.append(('villages',np.load('out/villages.npz')['near'],'<u2',1))
# population: Kontur's 400 m hexagons
pop=np.zeros(N);cur=sqlite3.connect('dl/k8').execute('select h3,population from population')
while r:=cur.fetchmany(1_000_000):
    j=finegrid.index(ids,np.array([int(a,16) for a,_ in r],'u8'));m=j>=0;pop+=np.bincount(j[m],np.array([b for _,b in r],'f8')[m],N)
F.append(('popden',near(pop,nb1)/np.maximum(near(area,nb1),4),'<u2',.5));print('people',pop.sum()/1e6,'M',time.time()-t,flush=True)
# biggest town within 25 km
xyz=lambda la,lo:np.stack([np.cos(np.radians(la))*np.cos(np.radians(lo)),np.cos(np.radians(la))*np.sin(np.radians(lo)),np.sin(np.radians(la))],-1)*6371
C=np.load('out/towns.npz');kd=cKDTree(xyz(G['lat'],G['lon']));big=np.zeros(N)
for p_,q in zip(C['p'],xyz(C['lat'],C['lon'])): # largest first
    j=np.array(kd.query_ball_point(q,25),int);j=j[big[j]==0];big[j]=p_
F.append(('bigtown',big,'<u4',1));F.append(('land',np.where(land>.03,np.maximum(land*100,1),0),'u1',1))
TY={'<u2':'u16','<u4':'u32','u1':'u8'};order=sorted(range(len(F)),key=lambda i:-np.dtype(F[i][2]).itemsize);cols=[]
for i in order:
    nm,v,d,s=F[i];hi=np.iinfo(d).max;x=np.round(v/s);print(nm,np.percentile(v[land>.5],[0,5,25,50,75,95,99,100]).round(1),'saturated',(x>hi).mean());cols.append((nm,np.clip(x,0,hi).astype(d),s))
M=json.load(open(OUT+'meta.json'));B=open(OUT+'cells.bin','rb').read();col=lambda n,d:np.frombuffer(B,d,M['columns'][n][1],M['columns'][n][0])
apoff,apidx=col('apoff','<u4'),col('apidx','<u2');assert (col('ids','<u8')==ids).all()
D=np.load('out/drive7.npy',mmap_mode='r').reshape(-1,len(ids),CH)
d_=OUT+'fine';shutil.rmtree(d_,ignore_errors=True);os.makedirs(d_)
par=np.array([hn.cell_to_parent(c,3) for c in ids],'u8');size=0
for q in np.unique(par):
    w=np.where(par==q)[0];b=b''.join(x.reshape(-1,CH)[w].tobytes() for _,x,_ in cols)
    b+=b''.join(D[apidx[apoff[i]:apoff[i+1]].astype(int),i].tobytes() for i in w)
    z=gzip.compress(b,9,mtime=0);size+=len(z);open(f'{d_}/{h3.int_to_str(int(q))}.bin','wb').write(z)
M['fine']={'columns':[[n,TY[x.dtype.str if x.dtype.itemsize>1 else 'u1'],s] for n,x,s in cols]}
M['places']={'kinds':json.load(open('out/kinds.json'))}
json.dump(M,open(OUT+'meta.json','w'),separators=(',',':'));print(len(np.unique(par)),'files',size/1e6,'MB',time.time()-t)
