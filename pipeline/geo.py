import sys;sys.path.insert(0,'..')
import pickle,json,numpy as np,shapely
from shapely.geometry import box,mapping
from shapely.ops import unary_union
from PIL import Image
inc,allc=pickle.load(open('out/countries.pkl','rb'))
import grid_geom
allc['Russia']=grid_geom.russia
OUT='../../public/data/'
W=box(-45,20,60,76);ib=box(-31.6,27.4,45,71.4)
def rd(g):
    m=mapping(shapely.set_precision(shapely.simplify(g,.006),.001));
    f=lambda c:[f(x) for x in c] if isinstance(c[0],(list,tuple)) else [round(c[0],3),round(c[1],3)]
    return {'type':m['type'],'coordinates':f(m['coordinates'])}
allg={k:v.intersection(W) for k,v in allc.items() if v is not None};land=unary_union([shapely.make_valid(v) for v in allg.values() if not v.is_empty])
cov=unary_union(list(inc.values()));off=land.difference(cov.buffer(1e-4))
sea=W.difference(land)
poly=lambda g:shapely.MultiPolygon([p for p in (g.geoms if hasattr(g,'geoms') else [g]) if p.geom_type=='Polygon' and p.area>1e-5])
# land borders between countries only (coast comes from the sea polygon)
t=json.load(open('dl/wa/package/countries-10m.json'));sc,tr=t['transform']['scale'],t['transform']['translate']
from collections import Counter
def fl(x):
    for i in x:
        if isinstance(i,list):yield from fl(i)
        else:yield i if i>=0 else ~i
use=Counter(a for g in t['objects']['countries']['geometries'] for a in set(fl(g.get('arcs',[]))))
bor=shapely.MultiLineString([shapely.LineString(np.cumsum(np.array(t['arcs'][a]),0)*sc+tr) for a,n in use.items() if n>1]).intersection(W)
bor=shapely.MultiLineString([l for l in bor.geoms if l.geom_type=='LineString'])
json.dump({'type':'FeatureCollection','features':[{'type':'Feature','properties':{'k':k},'geometry':rd(g)} for k,g in(('sea',poly(sea)),('off',poly(off)),('border',bor))]},open(OUT+'geo.json','w'),separators=(',',':'))
A,SH,_,_=pickle.load(open('out/dem.pkl','rb'))
i=np.array([s[0] for s in SH]);j=np.array([s[1] for s in SH]);i0,i1,j0,j1=i.min(),i.max()+1,j.min(),j.max()+1
E=np.zeros(((j1-j0)*16,(i1-i0)*16),'f4')
for a,b,e in SH:E[(b-j0)*16:(b-j0)*16+16,(a-i0)*16:(a-i0)*16+16]=np.maximum(e,0)
gy,gx=np.gradient(E);y=(j0*16+np.arange(E.shape[0])+.5)/16384;c=1/np.cosh(np.pi*(1-2*y));r=(40075016.7/16384*c)[:,None]
z=4.5;nx,ny=-gx/r*z,gy/r*z;nz=1/np.sqrt(nx**2+ny**2+1);az=np.radians(315);al=np.radians(48)
sh=nz*(np.sin(al)+np.cos(al)*(nx*np.sin(az)+ny*np.cos(az)))
v=np.clip(sh/np.sin(al),0,1.25);G=np.clip(150+(v-0.0)*88,120,255)
print(E.shape,G.min(),G.max(),E.max())
Image.fromarray(G.astype('u1')).save(OUT+'relief.webp',quality=55)
n2=2**10;ll=lambda x,y:[x/n2*360-180,float(np.degrees(np.arctan(np.sinh(np.pi*(1-2*y/n2)))))]
json.dump([ll(i0,j0),ll(i1,j0),ll(i1,j1),ll(i0,j1)],open('out/relief.json','w'),default=float);print(open('out/relief.json').read())
