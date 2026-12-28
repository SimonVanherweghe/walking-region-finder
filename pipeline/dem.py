# terrain tiles z10 -> per-pixel elevation & slope -> per-hex histograms (regions and fine cells) + hillshade mosaic
import sys;sys.path.insert(0,'..')
import numpy as np,h3,h3.api.numpy_int as hn,finegrid,io,math,time,urllib.request
from PIL import Image
from concurrent.futures import ThreadPoolExecutor,ProcessPoolExecutor
Z=10;N=2**Z
g=np.load('out/grid.npz');ids=g['ids'];
def tx(lon):return (lon+180)/360*N
def ty(lat):r=np.radians(lat);return (1-np.arcsinh(np.tan(r))/np.pi)/2*N
S=set()
for c in ids:
    b=np.array(h3.cell_to_boundary(h3.int_to_str(int(c))))
    x=tx(b[:,1]);y=ty(b[:,0])
    for i in range(int(x.min()),int(x.max())+1):
        for j in range(int(y.min()),int(y.max())+1):S.add((i,j))
def fetch(a):
    i,j=a
    for t in range(6):
        try:
            d=urllib.request.urlopen(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{Z}/{i}/{j}.png',timeout=40).read()
            r=np.asarray(Image.open(io.BytesIO(d)).convert('RGB')).astype('f4')
            return r[...,0]*256+r[...,1]+r[...,2]/256-32768
        except Exception as e:time.sleep(1+t)
    return None
EB=np.arange(-50,4801,25);SB=np.arange(0,61,1)
def proc(tl):
    acc={};shade=[];bad=0;NB=len(EB)-1;FI=[];FH=[];FS=[]
    with ThreadPoolExecutor(12) as ex:
        for (i,j),e in zip(tl,ex.map(fetch,tl)):
            if e is None:bad+=1;continue
            px=(np.arange(256)+.5)/256
            lat=np.degrees(np.arctan(np.sinh(np.pi*(1-2*(j+px)/N))));lon=(i+px)/N*360-180
            res=40075016.7/N/256*np.cos(np.radians(lat))[:,None]
            gy,gx=np.gradient(e);gx=gx/res;gy=gy/res
            sl=np.degrees(np.arctan(np.hypot(gx,gy)))
            shade.append((i,j,e.reshape(16,16,16,16).mean((1,3)).astype('f4')))
            # assign 8x8 blocks to hexes (about 0.8 km)
            lab=np.empty((32,32),'u8')
            la=lat[4::8];lo=lon[4::8]
            for a in range(32):
                for b in range(32):lab[a,b]=h3.str_to_int(h3.latlng_to_cell(la[a],lo[b],5))
            L=np.repeat(np.repeat(lab,8,0),8,1)
            sea=e<=0
            # fine cells: 4x4 blocks (about 0.4 km)
            la=lat[2::4];lo=lon[2::4]
            f=finegrid.index(ids,[hn.latlng_to_cell(a,b,7) for a in la for b in lo]).reshape(64,64)
            f=np.repeat(np.repeat(f,4,0),4,1);m=(f>=0)&~sea
            if m.any():
                u,v=np.unique(f[m],return_inverse=True);n=len(u);v=v.ravel();ee=e[m]
                mx=np.full(n,-1e9);np.maximum.at(mx,v,ee);FI.append(u);FS.append(np.stack([np.bincount(v,minlength=n),np.bincount(v,ee,n),np.bincount(v,sl[m],n),mx],1))
                FH.append(np.bincount(v*NB+np.clip(((ee-EB[0])/25).astype(int),0,NB-1),minlength=n*NB).reshape(n,NB).astype('u2'))
            for c in np.unique(lab):
                m=(L==c)&~sea
                n=m.sum()
                if n==0:continue
                ee=e[m];ss=sl[m]
                q=acc.get(int(c))
                if q is None:q=acc[int(c)]=[np.zeros(len(EB)-1),np.zeros(len(SB)-1),0,0.,0.,-1e9,1e9]
                q[0]+=np.histogram(ee,EB)[0];q[1]+=np.histogram(np.minimum(ss,59.5),SB)[0]
                q[2]+=int(n);q[3]+=float(ee.sum());q[4]+=float(ss.sum());q[5]=max(q[5],float(ee.max()));q[6]=min(q[6],float(ee.min()))
    return acc,shade,bad,(np.concatenate(FI),np.concatenate(FH),np.concatenate(FS)) if FI else None
if __name__=='__main__':
    T=sorted(S);print(len(T),'tiles',flush=True);t=time.time()
    ch=[T[i:i+150] for i in range(0,len(T),150)];A={};SH=[];bad=0
    NF=len(ids)*finegrid.CH;H7=np.zeros((NF,len(EB)-1),'u2');S7=np.zeros((NF,4));S7[:,3]=-1e9
    with ProcessPoolExecutor(4) as ex:
        for k,(a,s,b,f) in enumerate(ex.map(proc,ch)):
            bad+=b;SH+=s
            if f:np.add.at(S7[:,:3],f[0],f[2][:,:3]);np.maximum.at(S7[:,3],f[0],f[2][:,3]);np.add.at(H7,f[0],f[1])
            for c,q in a.items():
                p=A.get(c)
                if p is None:A[c]=q
                else:
                    for z in(0,1,2,3,4):p[z]=p[z]+q[z]
                    p[5]=max(p[5],q[5]);p[6]=min(p[6],q[6])
            if k%20==0:print(k,len(ch),round(time.time()-t),flush=True)
    import pickle;pickle.dump((A,SH,EB,SB),open('out/dem.pkl','wb'));np.save('out/dem7h.npy',H7);np.save('out/dem7s.npy',S7);print('done bad',bad,time.time()-t)
