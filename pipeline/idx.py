# index Overture row groups that intersect Europe (footers only)
import pyarrow.parquet as pq, sys, json, os
from concurrent.futures import ThreadPoolExecutor
import fsspec,aiohttp
H=fsspec.filesystem('https',client_kwargs={'trust_env':True})
import urllib.request,re
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
def ls(pre):
    x=urllib.request.urlopen(B+'?list-type=2&prefix='+pre).read().decode()
    return re.findall(r'<Key>([^<]+)</Key>',x)
W,Sx,E,N=-31.6,27.4,45,71.4
def one(k):
    md=pq.ParquetFile(H.open(B+k,block_size=2**20)).metadata
    out=[]
    names=[md.schema.column(i).path for i in range(md.num_columns)]
    ix={n:i for i,n in enumerate(names)}
    for g in range(md.num_row_groups):
        rg=md.row_group(g)
        st=lambda n:rg.column(ix[n]).statistics
        if st('bbox.xmin').min>E or st('bbox.xmax').max<W or st('bbox.ymin').min>N or st('bbox.ymax').max<Sx: continue
        out.append((k,g,rg.num_rows,{n:rg.column(i).total_compressed_size for n,i in ix.items()}))
    return out,names,md.num_row_groups
for th in sys.argv[1:]:
    ks=ls('release/2026-12-16.0/'+th)
    with ThreadPoolExecutor(16) as ex: r=list(ex.map(one,ks))
    sel=[a for x in r for a in x[0]]
    tot={}
    for a in sel:
        for n,s in a[3].items(): tot[n]=tot.get(n,0)+s
    print(th,len(ks),'files; rgs',sum(x[2] for x in r),'sel',len(sel),'rows',sum(a[2] for a in sel))
    print({n:round(s/1e6) for n,s in tot.items() if s>1e6})
    json.dump([a[:3] for a in sel],open('out/idx_'+th.split('=')[-1]+'.json','w'))
