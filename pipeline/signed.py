# Official signposted trails that OpenStreetMap does not have as a marked route: find the path segments they follow.
# Writes out/signed.npy (hashed ids of those segments), which seg.py treats like marked routes.
import json,sys,time,os,numpy as np,shapely,pyproj,pyarrow as pa,pyarrow.compute as pc
from concurrent.futures import ThreadPoolExecutor,ProcessPoolExecutor
import seg
NEAR=25 # metres a path may be from the official line
def trails():
    "Andalusia: signposted trails in the public-use network of its nature areas, CC BY 4.0"
    F=json.load(open('dl/signed/andalusia.json'))['features']
    F=[f for f in F if f['geometry'] and f['properties']['ofertado']=='S' and f['properties']['modalidad']=='Sendero señalizado']
    return [f['properties']['nombre'] for f in F],shapely.make_valid(shapely.force_2d(shapely.from_geojson([json.dumps(f['geometry']) for f in F])))
def flat(g,T):return shapely.transform(g,lambda p:np.column_stack(T.transform(p[:,0],p[:,1])))
def bounds(a):
    k,gs=a;m=seg.pf(k).metadata;ix={m.schema.column(i).path:i for i in range(m.num_columns)};o=[]
    for g in gs:
        s=lambda n:m.row_group(g).column(ix[n]).statistics
        o.append((k,g,s('bbox.xmin').min,s('bbox.ymin').min,s('bbox.xmax').max,s('bbox.ymax').max))
    return o
C=['id','subtype','class','subclass','sources.list.element.record_id','geometry','bbox.xmin','bbox.xmax','bbox.ymin','bbox.ymax']
def follow(a):
    "segments of one row group that run along an official trail"
    k,g,lines=a;t=seg.pf(k).read_row_group(g,columns=C,use_threads=False)
    s=lambda n:np.asarray(seg.ch(pc.fill_null(pc.cast(t[n],pa.string()),'')).to_numpy(zero_copy_only=False))
    bb=seg.ch(t['bbox']);v=lambda n:pc.struct_field(bb,n).to_numpy(zero_copy_only=False)
    x0,y0,x1,y1=shapely.total_bounds(lines)
    T=pyproj.Transformer.from_crs(4326,25830,always_xy=True);w=T.transform([x0],[y0],direction='INVERSE'),T.transform([x1],[y1],direction='INVERSE')
    i=np.where((s('subtype')=='road')&~np.isin(s('class'),['motorway','trunk'])&~np.isin(s('subclass'),['sidewalk','crosswalk','cycle_crossing'])&(v('xmax')>w[0][0][0]-.1)&(v('xmin')<w[1][0][0]+.1)&(v('ymax')>w[0][1][0]-.1)&(v('ymin')<w[1][1][0]+.1))[0]
    if not len(i):return [],[],[],[],[]
    G=flat(shapely.from_wkb(np.array(t['geometry'].take(pa.array(i)).to_pylist(),object)),T)
    tree=shapely.STRtree(lines);q,_=tree.query(G,predicate='dwithin',distance=NEAR);u=np.unique(q);i=i[u];G=G[u]
    if not len(i):return [],[],[],[],[]
    P=[shapely.line_interpolate_point(x,np.linspace(0,1,max(3,int(x.length/10)+1)),normalized=True) for x in G]
    n=np.array([len(p) for p in P]);A=np.concatenate(P);hit=np.zeros(len(A),bool);hit[np.unique(tree.query(A,predicate='dwithin',distance=NEAR)[0])]=True
    share=np.add.reduceat(hit,np.concatenate([[0],np.cumsum(n)[:-1]]))/n
    r=t['sources'].take(pa.array(i)).to_pylist();idc=t['id'].take(pa.array(i)).to_pylist()
    return idc,list(G),list(share),[[int(z['record_id'][1:].split('@')[0]) for z in y if (z['record_id'] or '').startswith('w')] for y in r],list(s('class')[i])
def segments(lines):
    I=json.load(open('out/idx_segment.json'));by={}
    for k,g,_ in I:by.setdefault(k,[]).append(g)
    with ThreadPoolExecutor(24) as ex:B=[b for r in ex.map(bounds,by.items()) for b in r]
    T=pyproj.Transformer.from_crs(25830,4326,always_xy=True);W=shapely.STRtree(flat(lines,T))
    J=[b[:2] for b in B if len(W.query(shapely.box(*b[2:])))]
    print(len(J),'of',len(B),'row groups',flush=True)
    with ProcessPoolExecutor(4) as ex:R=list(ex.map(follow,[(*j,lines) for j in J]))
    return J,[[x for r in R for x in r[q]] for q in range(5)]
if __name__=='__main__':
    t=time.time();n,L=trails();J,S=segments(L);ln=shapely.length(np.array(S[1],object))/1000
    ok=np.array(S[2])>=.8
    ids=pa.array([x for x,o in zip(S[0],ok) if o],pa.string());np.save('out/signed.npy',np.unique(seg.hsh(*seg.raw(ids))))
    json.dump(J,open('out/signed_groups.json','w'))
    print(len(n),'official trails',round(shapely.length(L).sum()/1000),'km, on',ok.sum(),'path segments of',round(ln[ok].sum()),'km',time.time()-t)
