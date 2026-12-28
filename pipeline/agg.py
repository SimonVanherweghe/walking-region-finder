# network metrics per hex: km and independent loops (E - V + C) for all paths and for marked routes
import pickle,glob,numpy as np,numba as nb,time,sys
from concurrent.futures import ThreadPoolExecutor
t=time.time()
FS=sorted(glob.glob('out/seg/*.pkl'))
def load(f):
    o=pickle.load(open(f,'rb'));return o['res'],o['walk']
with ThreadPoolExecutor(4) as ex:R=list(ex.map(load,FS))
p5=lambda c:(c&~np.uint64(0xF<<52))|np.uint64(5<<52)|np.uint64((1<<30)-1)
rc=np.concatenate([r[0][0] for r in R]);rl=np.concatenate([r[0][1] for r in R])
u,i=np.unique(rc,return_inverse=True);s=np.bincount(i,rl);urban=u[s>4000];print('urban r8',len(urban),'of',len(u),time.time()-t,flush=True)
c8,L,F,n=[np.concatenate([r[1][j] for r in R]) for j in range(4)];H=np.concatenate([r[1][4] for r in R]);del R
off=np.concatenate([[0],np.cumsum(n.astype('i8'))]);print(len(c8),'segs',len(H),'conn',time.time()-t,flush=True)
ub=urban[np.minimum(np.searchsorted(urban,c8),len(urban)-1)]==c8
g=np.load('out/grid.npz')['ids'];hx=p5(c8);ix=np.searchsorted(g,hx);ix=np.where((ix<len(g))&(g[np.minimum(ix,len(g)-1)]==hx),ix,-1)
@nb.njit
def loops(sel,off,H):
    m=0
    for s in sel:m+=off[s+1]-off[s]
    if m==0:return 0
    k=np.empty(m,np.uint64);q=0
    for s in sel:
        for j in range(off[s],off[s+1]):k[q]=H[j];q+=1
    u=np.unique(k);V=len(u);par=np.arange(V);E=0;C=V;q=0
    for s in sel:
        a=-1
        for j in range(off[s],off[s+1]):
            b=np.searchsorted(u,k[q]);q+=1
            if a>=0 and a!=b:
                E+=1;x=a;y=b
                while par[x]!=x:par[x]=par[par[x]];x=par[x]
                while par[y]!=y:par[y]=par[par[y]];y=par[y]
                if x!=y:par[x]=y;C-=1
            a=b
    return E-V+C
@nb.njit(parallel=True)
def run(order,st,off,H,F,ub,L,N):
    O=np.zeros((N,6),'f8')
    for h in nb.prange(N):
        s=order[st[h]:st[h+1]]
        A=s[((F[s]&1)>0)&~ub[s]];M=s[(F[s]&2)>0];K=s[(F[s]&4)>0]
        O[h,0]=L[A].sum()/1000;O[h,1]=loops(A,off,H);O[h,2]=L[M].sum()/1000;O[h,3]=loops(M,off,H);O[h,4]=L[K].sum()/1000;O[h,5]=loops(K,off,H)
    return O
N=len(g);order=np.argsort(ix,kind='stable');st=np.searchsorted(ix[order],np.arange(N+1))
O=run(order,st,off,H,F,ub,L,N);np.save('out/net.npy',O);print('done',time.time()-t,O.sum(0),np.percentile(O,[10,50,90,99],axis=0).round())
import h3.api.numpy_int as h3
for nme,a,b in[('Durbuy',50.35,5.45),('Eifel',50.6,6.4),('Limburg fietsknoop',51.0,5.5),('Zermatt',46.02,7.75),('Madeira',32.75,-16.95),('Lake District',54.45,-3.1),('Kempten Allgau',47.5,10.3),('Pfalzerwald',49.3,7.8),('Lapland',68,20),('Alentejo',38,-8),('Harz',51.75,10.7),('Tatra',49.25,20)]:
    j=np.searchsorted(g,h3.latlng_to_cell(a,b,5));print(nme,O[j].round())
