import json,h3,numpy as np,shapely
from shapely.geometry import shape,box,mapping
from shapely.ops import unary_union
t=json.load(open('dl/wa/package/countries-10m.json'))
sc,tr=t['transform']['scale'],t['transform']['translate']
arcs=[(np.cumsum(np.array(a),0)*sc+tr) for a in t['arcs']]
def ring(ix):
    o=[]
    for i in ix:
        a=arcs[i] if i>=0 else arcs[~i][::-1]
        o.extend(a[1:] if o else a)
    return o
def geom(g):
    if g['type']=='Polygon': P=[g['arcs']]
    elif g['type']=='MultiPolygon': P=g['arcs']
    else: return None
    return unary_union([shapely.make_valid(shapely.Polygon(ring(p[0]),[ring(r) for r in p[1:] if len(ring(r))>3])) for p in P if len(ring(p[0]))>3])
EU="""Albania Andorra Austria Belgium Bulgaria Croatia Cyprus|N. Cyprus Czechia Denmark Estonia Finland France Germany Greece Hungary Iceland Ireland Italy Kosovo Latvia Liechtenstein Lithuania Luxembourg Malta Moldova Monaco Montenegro Netherlands Norway Poland Portugal Romania|San Marino Serbia Slovakia Slovenia Spain Sweden Switzerland Turkey|United Kingdom|Bosnia and Herz.|North Macedonia|Macedonia|Vatican|Faeroe Is.|Isle of Man|Jersey|Guernsey|Åland|Aland|Gibraltar""".replace('|','\n').split('\n')
names=set()
multi={'N. Cyprus','San Marino','United Kingdom','Bosnia and Herz.','North Macedonia','Faeroe Is.','Isle of Man'}
for l in EU:
    if l in multi: names.add(l)
    else:
        w=l.split(' ')
        s=l
        for m in multi:
            if m in s: names.add(m); s=s.replace(m,'')
        names|=set(s.split())
bb=box(-31.6,27.4,45,71.4)
allc={g['properties']['name']:geom(g) for g in t['objects']['countries']['geometries']}
inc={k:v.intersection(bb) for k,v in allc.items() if v is not None and k in names}
print(sorted(inc)); print('missing',names-set(inc))
cc={}
cells={}
for n,g in inc.items():
    for p in (g.geoms if hasattr(g,'geoms') else [g]):
        if p.geom_type!='Polygon' : continue
        for c in h3.h3shape_to_cells_experimental(h3.geo_to_h3shape(mapping(p)),5,'overlap'):
            cells.setdefault(c,set()).add(n)
import collections
out={}
ids=sorted(cells)
# land share and dominant country, equirect approx
trees=inc
land=[];dom=[]
for c in ids:
    b=shapely.Polygon([(x,y) for y,x in h3.cell_to_boundary(c)])
    a={n:inc[n].intersection(b).area/b.area for n in cells[c]}
    d=max(a,key=a.get); dom.append(d); land.append(sum(a.values()))
land=np.array(land); keep=land>0.03
ids=[c for c,k in zip(ids,keep) if k]; dom=[c for c,k in zip(dom,keep) if k]
np.savez('out/grid.npz',ids=np.array([int(c,16) for c in ids],dtype='u8'),land=land[keep].astype('f4'),dom=np.array(dom),lat=np.array([h3.cell_to_latlng(c)[0] for c in ids]),lon=np.array([h3.cell_to_latlng(c)[1] for c in ids]))
print(len(ids),len(keep),collections.Counter(dom).most_common(5))
import pickle; pickle.dump((inc,allc),open('out/countries.pkl','wb'))
