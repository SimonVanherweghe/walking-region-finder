# drive times: Dijkstra from every airport over motorway..tertiary + ferries, up to 4 h
import sys;sys.path.insert(0,'..')
import pickle,glob,numpy as np,numba as nb,time,json,csv,finegrid
from concurrent.futures import ThreadPoolExecutor
from scipy.spatial import cKDTree
import h3.api.numpy_int as h3
t=time.time();FS=sorted(glob.glob('out/seg/*.pkl'))
with ThreadPoolExecutor(4) as ex:R=list(ex.map(lambda f:pickle.load(open(f,'rb'))['road'],FS))
K,L,n,H,A,X,Y=[np.concatenate([r[j] for r in R]) for j in range(7)];del R
u,first,inv=np.unique(H,return_index=True,return_inverse=True);V=len(u);nx=X[first];ny=Y[first];print(V,'nodes',len(K),'segs',time.time()-t,flush=True)
SP=np.array([105,80,60,52,44]+[0]*12+[30],'f8')*1000/60 # m per min
off=np.concatenate([[0],np.cumsum(n.astype('i8'))])
seg=np.repeat(np.arange(len(K)),n);e=np.arange(len(H)-1);e=e[seg[e]==seg[e+1]]
a=inv[e];b=inv[e+1];ln=np.abs(A[e+1]-A[e]).astype('f8')*L[seg[e]];k=K[seg[e]];w=ln/SP[k]
fer=k==17
# ferries get their own node layer; +20 min at each end for boarding
fn=np.unique(np.concatenate([a[fer],b[fer]]));fa=np.searchsorted(fn,a[fer])+V;fb=np.searchsorted(fn,b[fer])+V
print('ferry edges',fer.sum())
a=np.concatenate([a[~fer],fa,fn]);b=np.concatenate([b[~fer],fb,np.arange(len(fn))+V]);w=np.concatenate([w[~fer],w[fer],np.full(len(fn),20.)]);ln=np.concatenate([ln[~fer],ln[fer],np.zeros(len(fn))])
T=V+len(fn)
m=a!=b;a,b,w,ln=a[m],b[m],w[m],ln[m]
@nb.njit
def comp(a,b,T):
    p=np.arange(T)
    for i in range(len(a)):
        x=a[i];y=b[i]
        while p[x]!=x:p[x]=p[p[x]];x=p[x]
        while p[y]!=y:p[y]=p[p[y]];y=p[y]
        if x!=y:p[x]=y
    for i in range(T):
        x=i
        while p[x]!=x:p[x]=p[p[x]];x=p[x]
        p[i]=x
    return p
# contract degree-2 chains, keeping `keep` nodes
@nb.njit
def contract(a,b,w,l,T,keep):
    deg=np.zeros(T+1,np.int64)
    for i in range(len(a)):deg[a[i]]+=1;deg[b[i]]+=1
    st=np.zeros(T+1,np.int64)
    for i in range(T):st[i+1]=st[i]+deg[i]
    pos=st[:-1].copy();ad=np.empty(2*len(a),np.int64)
    for i in range(len(a)):
        ad[pos[a[i]]]=i;pos[a[i]]+=1;ad[pos[b[i]]]=i;pos[b[i]]+=1
    isk=(deg[:T]!=2)|keep;ra=[];rb=[];rw=[];rl=[];used=np.zeros(len(a),np.bool_)
    for v in range(T):
        if not isk[v]:continue
        for q in range(st[v],st[v+1]):
            e=ad[q]
            if used[e]:continue
            used[e]=True;x=b[e] if a[e]==v else a[e];W=w[e];D=l[e]
            while not isk[x]:
                e2=ad[st[x]] if ad[st[x]]!=e else ad[st[x]+1]
                if used[e2]:break
                used[e2]=True;e=e2;x=b[e] if a[e]==x else a[e];W+=w[e];D+=l[e]
            if x!=v and isk[x]:ra.append(v);rb.append(x);rw.append(W);rl.append(D)
    return np.array(ra),np.array(rb),np.array(rw),np.array(rl)
cp=comp(a,b,T);cs=np.bincount(cp,minlength=T);ns=cs[cp[:V]];big=ns>=3000;small=(ns>=20)&~big;print('main comp share',cs.max()/T,time.time()-t,flush=True)
# sample points per hex
g=np.load('out/grid.npz');ids=g['ids'];rng=np.random.default_rng(1)
cand=np.where(big)[0];cand=np.concatenate([cand[rng.permutation(len(cand))][:4_000_000],np.where(small)[0]])
hc=np.array([h3.latlng_to_cell(y,x,5) for y,x in zip(ny[cand].astype(float),nx[cand].astype(float))],'u8');ix=np.searchsorted(ids,hc);ok=(ix<len(ids));ok[ok]=ids[ix[ok]]==hc[ok];cand=cand[ok];ix=ix[ok]
o=np.argsort(ix,kind='stable');cand=cand[o];ix=ix[o];st=np.searchsorted(ix,np.arange(len(ids)+1));S=7
smp=np.full((len(ids),S),-1,'i8');ex_=np.zeros(len(ids))
xyz=lambda la,lo:np.stack([np.cos(np.radians(la))*np.cos(np.radians(lo)),np.cos(np.radians(la))*np.sin(np.radians(lo)),np.sin(np.radians(la))],1)*6371
bi=np.where(big)[0];kd=cKDTree(xyz(ny[bi],nx[bi]))
d,j=kd.query(xyz(g['lat'],g['lon']))
for i in range(len(ids)):
    c=cand[st[i]:st[i+1]]
    if len(c) and big[c].any():c=c[big[c]]
    elif d[i]<12:c=c[:0] # car-free valley: drive to the nearest connected road
    c=c[:S]
    if len(c):smp[i,:len(c)]=c
    elif d[i]<30:smp[i,0]=bi[j[i]];ex_[i]=d[i]*1.3
# the same for the fine cells
G=np.load('out/finegrid.npz');N7=len(G['ids'])
def sample7(S):
    c7=np.array([h3.latlng_to_cell(y,x,7) for y,x in zip(ny[bi].astype(float),nx[bi].astype(float))],'u8');jx=finegrid.index(ids,c7)
    p=rng.permutation(len(bi));p=p[jx[p]>=0];p=p[np.argsort(jx[p],kind='stable')];s0=np.searchsorted(jx[p],np.arange(N7+1))
    o=np.full((N7,S),-1,'i8')
    for q in range(S):m=s0[:-1]+q<s0[1:];o[m,q]=bi[p[(s0[:-1]+q)[m]]]
    d,j=kd.query(xyz(G['lat'],G['lon']),workers=4);e=np.zeros(N7);m=(o[:,0]<0)&(d<30);o[m,0]=bi[j[m]];e[m]=d[m]*1.3
    return o,e
smp7,ex7=sample7(3);print('fine cells without road',(ex7>0).mean(),time.time()-t,flush=True)
print('hexes without road',(smp[:,0]<0).sum(),time.time()-t,flush=True)
r=json.load(open('dl/routes.json'));BAD=('RU','BY','UA','MA','DZ','TN','LY','EG','IL','JO','SY','LB','IQ','SA','GL','GE','AM','IR','PS')
ap=[q for q,v in r.items() if v['routes'] and v['latitude'] and 27.4<float(v['latitude'])<71.4 and -31.6<float(v['longitude'])<45 and v['country_code'] not in BAD]
oa={x['iata_code']:x for x in csv.DictReader(open('dl/airports.csv')) if x['iata_code']}
P=np.array([[float(r[q]['latitude']),float(r[q]['longitude'])] for q in ap]);ad_,aj=kd.query(xyz(P[:,0],P[:,1]));an=bi[aj];si=np.where(small)[0];d2,j2=cKDTree(xyz(ny[si],nx[si])).query(xyz(P[:,0],P[:,1]));us=(ad_>3)&(d2<ad_);an[us]=si[j2[us]];ad_=np.where(us,d2,ad_)
print('far-snapped airports',[(q,round(x,1)) for q,x in zip(ap,ad_) if x>4])
keep=np.zeros(T,bool);keep[smp[smp>=0]]=True;keep[smp7[smp7>=0]]=True;keep[an]=True;keep[V:]=True
a,b,w,ln=contract(a,b,w,ln,T,keep);un,ii=np.unique(np.concatenate([a,b]),return_inverse=True);M=len(un);a=ii[:len(a)];b=ii[len(a):];print('contracted',M,len(a),time.time()-t,flush=True)
mp=np.full(T+1,-1);mp[un]=np.arange(M);sm=mp[smp];sm7=mp[smp7];an=np.where(ad_>6,-1,mp[an])
s=np.concatenate([a,b]);q=np.concatenate([b,a]);o=np.argsort(s,kind='stable');adj=q[o];aw=np.concatenate([w,w])[o];al=np.concatenate([ln,ln])[o];ast=np.searchsorted(s[o],np.arange(M+1))
import heapq
@nb.njit
def dj(src,ast,adj,aw,al,M,cut):
    D=np.full(M,np.inf,np.float32);Q=np.zeros(M,np.float32);D[src]=0;h=[(0.0,src)]
    while h:
        d,v=heapq.heappop(h)
        if d>D[v]+1e-4:continue
        for i in range(ast[v],ast[v+1]):
            x=adj[i];nd=d+aw[i]
            if nd<cut and nd<D[x]-1e-4:D[x]=nd;Q[x]=Q[v]+al[i];heapq.heappush(h,(nd,x))
    return D,Q
@nb.njit(parallel=True)
def allair(an,ast,adj,aw,al,M,sm,ex):
    A=len(an);N=len(sm);T=np.full((A,N),np.inf,np.float32);KM=np.zeros((A,N),np.float32)
    for i in nb.prange(A):
        if an[i]<0:continue
        D,Q=dj(an[i],ast,adj,aw,al,M,240.)
        for h in range(N):
            k=sm[h];k=k[k>=0]
            if len(k)==0:continue
            v=D[k];o=np.argsort(v);j=k[o[(len(k)-1)//2]]
            T[i,h]=D[j]+5+ex[h]*2;KM[i,h]=Q[j]/1000+ex[h]
    return T,KM
TT,KM=allair(an,ast,adj,aw,al,M,sm,ex_)
TT[TT>240]=np.inf
# fine cells: minutes for each airport that serves the surrounding region, 255 = more than 4 hours
@nb.njit(parallel=True)
def fine(an,ast,adj,aw,al,M,sm,ex,TT):
    A=len(an);N=len(sm);O=np.full((A,N),255,np.uint8)
    for i in nb.prange(A):
        if an[i]<0:continue
        D,_=dj(an[i],ast,adj,aw,al,M,300.)
        for h in range(N):
            if not np.isfinite(TT[i,h//49]):continue
            k=sm[h];k=k[k>=0]
            if len(k)==0:continue
            v=np.sort(D[k])[(len(k)-1)//2]+5+ex[h]*2
            if v<=240:O[i,h]=np.uint8(round(v))
    return O
np.save('out/drive7.npy',fine(an,ast,adj,aw,al,M,sm7,ex7,TT));print('fine drive',time.time()-t,flush=True)
np.savez('out/drive.npz',T=TT,KM=KM,ap=np.array(ap));print('done',time.time()-t,'pairs',np.isfinite(TT).sum(),'hex with airport',np.isfinite(TT).any(0).mean())
for nme,y,x,L_ in[('Durbuy',50.35,5.45,['CRL','LGG','BRU','LUX']),('Zermatt',46.02,7.75,['GVA','ZRH','SIR']),('Chamonix',45.92,6.87,['GVA','LYS']),('Garmisch',47.49,11.09,['MUC','INN']),('Keswick',54.6,-3.13,['MAN','NCL','GLA']),('Zakopane',49.3,19.95,['KRK','TAT'])]:
    h=np.searchsorted(ids,h3.latlng_to_cell(y,x,5));print(nme,[(q,float(TT[ap.index(q),h].round()),float(KM[ap.index(q),h].round())) for q in L_ if q in ap])
