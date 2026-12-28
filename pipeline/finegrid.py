# The fine grid: every region hexagon (H3 resolution 5) split in its 49 children of about 5 km2 (resolution 7).
# Child k of region i is row i*49+k, so no ids need to be stored or published.
import numpy as np
CH=49
def index(ids,c):
    "row of each resolution 7 (or finer) cell, -1 outside the grid"
    c=np.asarray(c,'u8')
    p=(c&~np.uint64(0xF<<52))|np.uint64(5<<52)|np.uint64((1<<30)-1)
    i=np.minimum(np.searchsorted(ids,p),len(ids)-1)
    k=((c>>np.uint64(27))&np.uint64(7)).astype('i8')*7+((c>>np.uint64(24))&np.uint64(7)).astype('i8')
    return np.where(ids[i]==p,i*CH+k,-1)
def _nb(a):
    import h3.api.numpy_int as h3
    ids,part=a;o1=np.full((len(part),7),-1,'i4');o3=np.full((len(part),37),-1,'i4')
    for r,c in enumerate(part):
        x=index(ids,h3.grid_disk(c,1));o1[r,:len(x)]=x
        x=index(ids,h3.grid_disk(c,3));o3[r,:len(x)]=x
    return o1,o3
def _land(a):
    import h3,shapely
    cs,polys=a;P=shapely.STRtree(polys);out=[]
    pol=lambda c:shapely.Polygon([(x,y) for y,x in h3.cell_to_boundary(c)])
    for c in cs:
        c=h3.int_to_str(int(c));b=pol(c).buffer(.03)
        l=shapely.unary_union([shapely.clip_by_rect(polys[j],*b.bounds).buffer(0) for j in P.query(b)])
        for k in sorted(h3.cell_to_children(c,7)):q=pol(k);out.append(l.intersection(q).area/q.area)
    return np.array(out,'f4')
if __name__=='__main__':
    import h3.api.numpy_int as h3,pickle,time
    from concurrent.futures import ProcessPoolExecutor
    t=time.time();g=np.load('out/grid.npz');ids=g['ids']
    f=np.concatenate([np.sort(np.array(h3.cell_to_children(c,7),'u8')) for c in ids])
    assert len(f)==len(ids)*CH and (index(ids,f)==np.arange(len(f))).all()
    inc=pickle.load(open('out/countries.pkl','rb'))[0]
    polys=[p for v in inc.values() for p in (v.geoms if hasattr(v,'geoms') else [v]) if p.geom_type=='Polygon']
    land=np.ones(len(f),'f4');part=np.where(g['land']<.9999)[0]
    with ProcessPoolExecutor(4) as ex:
        L=list(ex.map(_land,[(ids[x],polys) for x in np.array_split(part,40)]))
        N=list(ex.map(_nb,[(ids,x) for x in np.array_split(f,40)]))
    land.reshape(-1,CH)[part]=np.concatenate(L).reshape(-1,CH)
    lat,lon=np.array([h3.cell_to_latlng(c) for c in f]).T
    np.savez('out/finegrid.npz',ids=f,land=np.minimum(land,1),lat=lat,lon=lon,nb1=np.concatenate([x[0] for x in N]),nb3=np.concatenate([x[1] for x in N]))
    print(len(f),'fine cells, land share',land.mean(),'check vs regions',np.abs(land.reshape(-1,CH).mean(1)-g['land']).max(),time.time()-t)
