# every place to stay or eat in the Overture files, as they are; stays.py cleans them
import json,sys,time,numpy as np;sys.path.insert(0,'..')
from seg import pf
import pyarrow as pa,pyarrow.compute as pc,pyarrow.parquet as pq
from concurrent.futures import ProcessPoolExecutor,ThreadPoolExecutor
LOD=['hotel','motel','inn','bed_and_breakfast','guest_house','hostel','lodge','lodging','resort','beach_resort','country_house']
def one(a):
    k,g=a
    for n in range(4):
        try:t=pf(k).read_row_group(g,columns=['names.primary','basic_category','taxonomy.primary','confidence','operating_status','bbox.xmin','bbox.ymin'],use_threads=False);break
        except Exception:
            if n==3:raise
            time.sleep(2)
    s=lambda c:pc.fill_null(pc.cast(c,pa.string()),'')
    b=s(t['basic_category']);p=s(pc.struct_field(t['taxonomy'],'primary'));bb=t['bbox'].combine_chunks()
    x=pc.struct_field(bb,'xmin');y=pc.struct_field(bb,'ymin')
    o=pa.table({'name':s(pc.struct_field(t['names'],'primary')),'basic':b,'cat':p,'conf':t['confidence'],'x':x,'y':y})
    ok=pc.and_(pc.not_equal(pc.fill_null(pc.cast(t['operating_status'],pa.string()),'open'),'permanently_closed'),pc.greater_equal(pc.fill_null(t['confidence'],0),.5))
    kind=pc.or_(pc.is_in(p,pa.array(LOD+['campground'])),pc.is_in(b,pa.array(['restaurant','casual_eatery'])))
    here=pc.and_(pc.and_(pc.greater(x,-32),pc.less(x,46)),pc.and_(pc.greater(y,27),pc.less(y,72)))
    return o.filter(pc.and_(pc.and_(ok,kind),here))
def many(l):
    with ThreadPoolExecutor(8) as ex:return pa.concat_tables(ex.map(one,l))
if __name__=='__main__':
    t=time.time();I=[(k,g) for k,g,_ in json.load(open('out/idx_place.json'))];r=[]
    with ProcessPoolExecutor(4) as ex:
        for n,x in enumerate(ex.map(many,[I[i:i+32] for i in range(0,len(I),32)])):
            r.append(x)
            if n%10==0:print(n,len(I)//32,round(time.time()-t),flush=True)
    T=pa.concat_tables(r);pq.write_table(T,'out/places_raw.parquet');print('done',len(T),time.time()-t)
