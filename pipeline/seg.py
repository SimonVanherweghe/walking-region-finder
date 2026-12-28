import pyarrow.parquet as pq,pyarrow as pa,pyarrow.compute as pc,numpy as np,numba as nb,json,sys,time,pickle,os,fsspec,io,urllib.request
from concurrent.futures import ProcessPoolExecutor,ThreadPoolExecutor
import h3.api.numpy_int as h3
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
CL=['motorway','trunk','primary','secondary','tertiary','residential','living_street','unclassified','service','pedestrian','footway','steps','path','track','cycleway','bridleway','unknown','ferry']
COL=['id','subtype','class','subclass','connectors.list.element.connector_id','connectors.list.element.at','sources.list.element.record_id','geometry','bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax']
@nb.njit(cache=True)
def lens(buf,off):
    n=len(off)-1;L=np.zeros(n,'f4');k=np.pi/180
    for i in range(n):
        o=off[i]
        if off[i+1]-o<41 or buf[o+1]!=2:continue
        m=(off[i+1]-o-9)//16
        p=np.frombuffer(buf[o+9:o+9+m*16].copy(),np.float64)
        s=0.
        for j in range(1,m):
            dx=(p[2*j]-p[2*j-2])*np.cos(p[2*j+1]*k);dy=p[2*j+1]-p[2*j-1];s+=np.sqrt(dx*dx+dy*dy)
        L[i]=s*111195
    return L
@nb.njit(cache=True)
def hsh(buf,off):
    n=len(off)-1;H=np.zeros(n,np.uint64)
    for i in range(n):
        h=np.uint64(14695981039346656037)
        for j in range(off[i],off[i+1]):h=(h^np.uint64(buf[j]))*np.uint64(1099511628211)
        H[i]=h
    return H
@nb.njit(cache=True)
def nodes(buf,off,idx,co,at):
    # coords of each connector on the selected segments
    tot=0
    for i in idx:tot+=co[i+1]-co[i]
    X=np.zeros(tot,'f8');Y=np.zeros(tot,'f8');A=np.zeros(tot,'f8');q=0;k=np.pi/180
    for i in idx:
        o=off[i];m=(off[i+1]-o-9)//16;p=np.frombuffer(buf[o+9:o+9+m*16].copy(),np.float64)
        d=np.zeros(m)
        for j in range(1,m):
            dx=(p[2*j]-p[2*j-2])*np.cos(p[2*j+1]*k);dy=p[2*j+1]-p[2*j-1];d[j]=d[j-1]+np.sqrt(dx*dx+dy*dy)
        for c in range(co[i],co[i+1]):
            t=at[c]*d[-1];j=1
            while j<m-1 and d[j]<t:j+=1
            w=0. if d[j]==d[j-1] else (t-d[j-1])/(d[j]-d[j-1])
            X[q]=p[2*j-2]+w*(p[2*j]-p[2*j-2]);Y[q]=p[2*j-1]+w*(p[2*j+1]-p[2*j-1]);A[q]=at[c];q+=1
    return X,Y,A
def raw(a):
    b=a.buffers();off=np.frombuffer(b[1],'i4' if not pa.types.is_large_binary(a.type) and not pa.types.is_large_string(a.type) else 'i8',len(a)+1,a.offset*(4))
    return np.frombuffer(b[2],'u1') if b[2] is not None else np.zeros(0,'u1'),off.astype('i8')
def ch(c):return c.combine_chunks() if isinstance(c,pa.ChunkedArray) and c.num_chunks!=1 else (c.chunk(0) if isinstance(c,pa.ChunkedArray) else c)
class RF(io.RawIOBase):
    "range reader with retries"
    def __init__(s,u,size):s.u=u;s.p=0;s.n=size
    def readable(s):return True
    def seekable(s):return True
    def seek(s,o,w=0):s.p=o if w==0 else (s.p+o if w==1 else s.n+o);return s.p
    def tell(s):return s.p
    def read(s,n=-1):
        if n<0:n=s.n-s.p
        if n==0:return b''
        for t in range(6):
            try:
                d=urllib.request.urlopen(urllib.request.Request(s.u,headers={'Range':f'bytes={s.p}-{s.p+n-1}'}),timeout=60).read();s.p+=len(d);return d
            except Exception as e:err=e;time.sleep(1+t)
        raise err
    def readinto(s,b):d=s.read(len(b));b[:len(d)]=d;return len(d)
def pf(k):
    n=int(urllib.request.urlopen(urllib.request.Request(B+k,method='HEAD'),timeout=60).headers['Content-Length'])
    return pq.ParquetFile(pa.PythonFile(RF(B+k,n),'r'),pre_buffer=True)
MS=NS=SG=None
def group(f,g):
    global MS,NS,SG
    if MS is None:
        MS=np.load('out/marked.npy');NS=np.load('out/nodenet.npy');SG=np.load('out/signed.npy') # official trails, see signed.py
    t=f.read_row_group(g,columns=COL,use_threads=False)
    bb=ch(t['bbox']);v=lambda n:pc.struct_field(bb,n).to_numpy(zero_copy_only=False).astype('f8')
    lon=(v('xmin')+v('xmax'))/2;lat=(v('ymin')+v('ymax'))/2
    st=ch(t['subtype']).to_pylist() if False else np.asarray(ch(pc.cast(t['subtype'],pa.string())).to_numpy(zero_copy_only=False))
    cl=np.asarray(ch(pc.fill_null(pc.cast(t['class'],pa.string()),'unknown')).to_numpy(zero_copy_only=False));sb=np.asarray(ch(pc.fill_null(pc.cast(t['subclass'],pa.string()),'')).to_numpy(zero_copy_only=False))
    K=np.full(len(cl),16,'u1')
    for i,c in enumerate(CL):K[cl==c]=i
    K[st=='water']=17
    ok=((st=='road')|(st=='water'))&(lon>-31.6)&(lon<45)&(lat>27.4)&(lat<71.4)
    gb,go=raw(ch(pc.cast(t['geometry'],pa.binary())));L=lens(gb,go)
    c=ch(t['connectors']);co=c.offsets.to_numpy().astype('i8');e=c.values
    ib,io_=raw(pc.cast(pc.struct_field(e,'connector_id'),pa.string()));H=hsh(ib,io_);at=pc.struct_field(e,'at').to_numpy(zero_copy_only=False)
    s=ch(t['sources']);so=s.offsets.to_numpy();rec=pc.struct_field(s.values,'record_id')
    w=pc.fill_null(pc.struct_field(pc.extract_regex(pc.fill_null(rec,''),r'^w(?P<a>\d+)'),'a'),'0');w=pc.if_else(pc.equal(w,''),'0',w).cast(pa.int64()).to_numpy(zero_copy_only=False)
    def anyin(S):
        q=S[np.minimum(np.searchsorted(S,w),len(S)-1)]==w
        cs=np.concatenate([[0],np.cumsum(q)]);return cs[so[1:]]>cs[so[:-1]]
    ih=hsh(*raw(ch(pc.cast(t['id'],pa.string()))));mk=anyin(MS)|(SG[np.minimum(np.searchsorted(SG,ih),len(SG)-1)]==ih);nn=anyin(NS)
    c8=np.zeros(len(K),'u8');need=ok&(((K>=5)&(K<=16)&(K!=8)&(K!=16))|mk)
    c8[need]=[h3.latlng_to_cell(a,b,8) for a,b in zip(lat[need],lon[need])]
    side=np.isin(sb,['sidewalk','crosswalk','cycle_crossing'])
    out={}
    r=need&((K==5)|(K==6));out['res']=(c8[r],L[r])
    pl=need&np.isin(K,[10,11,12,13,15])&~side
    q=pl|(mk&need)
    ix=np.where(q)[0];cnt=(co[1:]-co[:-1])
    out['walk']=(c8[ix],L[ix],(pl[ix]*1+mk[ix]*2+nn[ix]*4).astype('u1'),cnt[ix].astype('u2'),np.concatenate([H[co[i]:co[i+1]] for i in ix]) if len(ix) else np.zeros(0,'u8'))
    rr=np.where(ok&((K<=4)|(K==17))&(cnt>=2))[0]
    X,Y,A=nodes(gb,go,rr,co,at)
    out['road']=(K[rr],L[rr],cnt[rr].astype('u2'),np.concatenate([H[co[i]:co[i+1]] for i in rr]) if len(rr) else np.zeros(0,'u8'),A.astype('f4'),X.astype('f4'),Y.astype('f4'))
    return out
def job(a):
    i,k,gs=a;p=f'out/seg/{i}.pkl'
    if os.path.exists(p):return 0
    with ThreadPoolExecutor(8) as ex:
        fs=[ex.submit(lambda g:group(pf(k),g),g) for g in gs];r=[f.result() for f in fs]
    o={n:[np.concatenate([x[n][j] for x in r]) for j in range(len(r[0][n]))] for n in r[0]}
    pickle.dump(o,open(p+'.tmp','wb'));os.rename(p+'.tmp',p);return len(gs)
if __name__=='__main__':
    os.makedirs('out/seg',exist_ok=True)
    R=pickle.load(open('out/routes_osm.pkl','rb'))
    m=set();n=set()
    for _,t,w in R:
        m.update(w)
        if t.get('network:type')=='node_network':n.update(w)
    np.save('out/marked.npy',np.array(sorted(m)));np.save('out/nodenet.npy',np.array(sorted(n)));print(len(R),'routes',len(m),'marked ways',len(n),'node-net ways',flush=True)
    I=json.load(open('out/idx_segment.json'));by={}
    for k,g,_ in I:by.setdefault(k,[]).append(g)
    J=[];
    for k,gs in sorted(by.items()):
        for z in range(0,len(gs),16):J.append((len(J),k,gs[z:z+16]))
    if sys.argv[1:]==['test']:
        f=pf(J[len(J)//2][1]);t=time.time();o=group(f,J[len(J)//2][2][0]);print('t',time.time()-t);t=time.time();o=group(f,J[len(J)//2][2][1]);print('t',time.time()-t)
        for k,v in o.items():print(k,[(x.dtype,len(x),x[:4]) for x in v])
        tt=f.read_row_group(J[len(J)//2][2][1],columns=['subtype','class','subclass','sources.list.element.record_id']);print(tt.slice(0,2).to_pylist());print(tt.group_by(['subtype','class','subclass']).aggregate([([],'count_all')]).to_pandas().to_string());sys.exit()
    t=time.time();d=0
    with ProcessPoolExecutor(5) as ex:
        for i,x in enumerate(ex.map(job,J)):
            d+=x
            if i%8==0:print(i,len(J),round(time.time()-t),flush=True)
    print('done',time.time()-t)
