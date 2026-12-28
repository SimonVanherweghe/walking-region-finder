# locate & scan the relation section of the planet file over HTTP ranges; keep walking routes
import urllib.request,re,zlib,struct,json,time,sys
from concurrent.futures import ProcessPoolExecutor
U='https://osm-planet-eu-central-1.s3.amazonaws.com/planet/pbf/2026/planet-261221.osm.pbf'
SZ=int(urllib.request.urlopen(urllib.request.Request(U,method='HEAD')).headers['Content-Length'])
def rd(a,b):
    for t in range(6):
        try: return urllib.request.urlopen(urllib.request.Request(U,headers={'Range':f'bytes={a}-{min(b,SZ)-1}'}),timeout=90).read()
        except Exception as e: err=e; time.sleep(1+t)
    raise err
def vi(b,p):
    r=s=0
    while 1:
        c=b[p];p+=1;r|=(c&127)<<s;s+=7
        if c<128:return r,p
def fields(b):
    p=0;n=len(b)
    while p<n:
        k,p=vi(b,p);w=k&7;k>>=3
        if w==0:v,p=vi(b,p)
        elif w==2:
            l,p=vi(b,p);v=b[p:p+l];p+=l
        elif w==5:v=b[p:p+4];p+=4
        else:v=b[p:p+8];p+=8
        yield k,v
def packed(b):
    p=0;o=[]
    while p<len(b):v,p=vi(b,p);o.append(v)
    return o
MK=b'\x0a\x07OSMData'
def blobs(buf,start=0):
    i=buf.find(MK,start)
    if i<4:return
    p=i-4
    while p+4<=len(buf):
        hl=struct.unpack('>I',buf[p:p+4])[0]
        if p+4+hl>len(buf):return
        h=dict(fields(buf[p+4:p+4+hl]));ds=h[3];q=p+4+hl
        if q+ds>len(buf):return
        yield p,buf[q:q+ds]; p=q+ds
def dec(bl):
    f=dict(fields(bl)); 
    if 3 in f:return zlib.decompress(f[3])
    if 1 in f:return f[1]
    raise Exception(f'compression {f.keys()}')
def kind(off):
    b=rd(off,off+40_000_000 if False else off+6_000_000)
    for p,bl in blobs(b):
        for k,v in fields(dec(bl)):
            if k==2:
                return next(fields(v))[0]
    return None
def scan(a):
    CH=64_000_000;b=rd(a,a+CH+34_000_000);out=[]
    for p,bl in blobs(b):
        if p>=CH:break
        raw=dec(bl)
        if b'hiking' not in raw and b'foot' not in raw and b'walking' not in raw: continue
        st=None;gs=[]
        for k,v in fields(raw):
            if k==1:st=[x for _,x in fields(v)]
            elif k==2:gs.append(v)
        W={i for i,s in enumerate(st) if s in(b'hiking',b'foot',b'walking')}
        R={i for i,s in enumerate(st) if s==b'route'}
        for g in gs:
            for k,v in fields(g):
                if k!=4:continue
                f=dict(fields(v)); ks=packed(f.get(2,b''));vs=packed(f.get(3,b''))
                if not any(x in R and y in W for x,y in zip(ks,vs)):continue
                tags={st[x].decode():st[y].decode() for x,y in zip(ks,vs) if st[x] in(b'type',b'route',b'network',b'name',b'network:type',b'ref')}
                if tags.get('type') not in('route',):continue
                m=0;ways=[]
                for d,t in zip(packed(f.get(9,b'')),packed(f.get(10,b''))):
                    m+=(d>>1)^-(d&1)
                    if t==1:ways.append(m)
                out.append((f[1],tags,ways))
    return out
if __name__=='__main__':
    lo,hi=int(SZ*.5),SZ
    while hi-lo>40_000_000:
        mid=(lo+hi)//2;k=kind(mid)
        if k==4:hi=mid
        else:lo=mid
    print('relations start ~',lo,'size GB',(SZ-lo)/1e9,flush=True)
    t=time.time();st=list(range(lo,SZ,64_000_000));res=[]
    with ProcessPoolExecutor(12) as ex:
        for i,r in enumerate(ex.map(scan,st)):
            res+=r
            if i%10==0:print(i,len(st),len(res),round(time.time()-t),flush=True)
    import pickle;pickle.dump(res,open('out/routes_osm.pkl','wb'));print('done',len(res),time.time()-t)
