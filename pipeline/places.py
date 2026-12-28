import json,sys,time,numpy as np;sys.path.insert(0,'..')
from seg import pf
import pyarrow as pa,pyarrow.compute as pc,h3.api.numpy_int as h3
from concurrent.futures import ProcessPoolExecutor,ThreadPoolExecutor
LOD=['hotel','motel','inn','bed_and_breakfast','guest_house','hostel','lodge','lodging','resort','beach_resort','country_house']
def one(a):
    k,g=a;t=pf(k).read_row_group(g,columns=['basic_category','taxonomy.primary','confidence','operating_status','bbox.xmin','bbox.ymin'],use_threads=False)
    b=pc.fill_null(pc.cast(t['basic_category'],pa.string()),'');p=pc.fill_null(pc.cast(pc.struct_field(t['taxonomy'],'primary'),pa.string()),'')
    s=pc.fill_null(pc.cast(t['operating_status'],pa.string()),'open')
    ok=pc.and_(pc.greater_equal(t['confidence'],.5),pc.not_equal(s,'permanently_closed')).to_numpy()
    h=pc.is_in(p,pa.array(LOD)).to_numpy();c=pc.equal(p,'campground').to_numpy();r=pc.is_in(b,pa.array(['restaurant','casual_eatery'])).to_numpy()
    bb=t['bbox'].combine_chunks();x=pc.struct_field(bb,'xmin').to_numpy(zero_copy_only=False);y=pc.struct_field(bb,'ymin').to_numpy(zero_copy_only=False)
    kind=np.where(h,1,np.where(c,2,np.where(r,3,0)));m=ok&(kind>0)
    ll=list(zip(y[m].astype(float),x[m].astype(float)))
    return np.array([[h3.latlng_to_cell(a,b,5),h3.latlng_to_cell(a,b,7)] for a,b in ll],'u8').reshape(-1,2),kind[m]
def many(l):
    with ThreadPoolExecutor(8) as ex:r=list(ex.map(one,l))
    return np.concatenate([a for a,_ in r]),np.concatenate([a for _,a in r])
if __name__=='__main__':
    t=time.time();I=[(k,g) for k,g,_ in json.load(open('out/idx_place.json'))]
    with ProcessPoolExecutor(2) as ex:r=list(ex.map(many,[I[i:i+64] for i in range(0,len(I),64)]))
    c=np.concatenate([a for a,_ in r]);k=np.concatenate([a for _,a in r]);np.savez('out/places.npz',c=c[:,0],c7=c[:,1],k=k);print('done',np.bincount(k),time.time()-t)
