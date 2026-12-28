# Russia crosses the 180 degree meridian: unwrap its rings so it does not smear over the whole map
import json,numpy as np,shapely
from shapely.ops import unary_union
t=json.load(open('dl/wa/package/countries-10m.json'));sc,tr=t['transform']['scale'],t['transform']['translate']
arcs=[(np.cumsum(np.array(a),0)*sc+tr) for a in t['arcs']]
def ring(ix):
    p=np.concatenate([arcs[i] if i>=0 else arcs[~i][::-1] for i in ix])
    if np.ptp(p[:,0])>180:p=np.stack([np.where(p[:,0]<0,p[:,0]+360,p[:,0]),p[:,1]],1)
    return p
g=[x for x in t['objects']['countries']['geometries'] if x['properties']['name']=='Russia'][0]
russia=unary_union([shapely.make_valid(shapely.Polygon(ring(p[0]),[ring(r) for r in p[1:]])) for p in g['arcs'] if len(ring(p[0]))>3])
