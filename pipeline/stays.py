# Cleans the hotels and restaurants, counts them, and writes the lists the app shows (public/data/places).
import sys;sys.path.insert(0,'..')
import numpy as np,json,re,unicodedata,time,gzip,os,shutil,finegrid,h3.api.numpy_int as h3,pyarrow.parquet as pq
from collections import defaultdict,Counter
from concurrent.futures import ProcessPoolExecutor
from scipy.spatial import cKDTree
NEAR=9 # km; src/places.ts uses the same
SHOPS={'bakery','ice_cream_shop','dessert_shop','delicatessen','candy_store','chocolatier','gelato_shop','cupcake_shop','bagel_shop','donut_shop','frozen_yogurt_shop','pie_shop'}
EAT=r'restaur|ristor|bistr|brasser|trattor|pizz|grill|taver|gasth|wirts|keuken|cuisine|kitchen|cucina|cocina'
NOFOOD=re.compile(r'pasticcer|gelater|panetter|panific|backerei|konditor|boulanger|patisser|chocolater|panader|pasteler|confiter|helader|pastelar|\bfirin|unlu mamul|pasta(ne|hane)|pekseg|cukraszd|cukiern|piekarn|pekar|cukrarn|bakker|bager|bageri|bakery|ice cream|eiscafe|eisdiele|supermark|catering')
BED=r'hotel|hostel|hostal|\binn\b|b ?& ?b|bed and|pension|guest|gasth'
NOBED=re.compile(r'residencia (de|para) |tercera edad|ancianos|geriatr|nursing|care home|(alten|pflege|senioren|alters)(wohn)?(heim|zentrum|residenz)|ehpad|maison de retraite|casa di riposo|\brsa\b|verzorgingshuis|woonzorg|inmobiliari|immobili|real estate|estate agent|letting agent|makler|nekretnin|emlak|golf ?club|club de golf|\bcamping|campsite|camp ?site|campingplatz|caravan|bakanlig|universit|hospital|ziekenhuis|krankenhaus|parking|property management')
GENERIC=set('''hotel hotels hotell hoteles otel hotelli hostal hostel motel inn pension pensione pensiune penzion pensjonat pousada parador posada albergue auberge ostello guesthouse guest house apartment apartments apartamento apartamentos appartement appartements appartamenti apartman apartmani apartamenty apart aparthotel apartahotel ferienwohnung ferienwohnungen ferienhaus gite gites chambres chambre hotes camere zimmer rooms room bed breakfast bnb casa case rural maison villa finca cortijo agriturismo landhaus resort spa suites suite residence restaurant restaurante restaurants ristorante restoran restauracja restaurace restauracia restauratie eetcafe bar cafe caffe cafeteria kafe pizzeria pizza bistro bistrot brasserie taverna taverne tavern trattoria osteria pub grill meson asador bodega gasthof gasthaus gaststatte wirtshaus landgasthof the le la les l el los las lo il i gli der die das den de het een du des del della di da do dos d en et y e und and of im am a au aux by sterne stars'''.split())
def flat(s):
    s=unicodedata.normalize('NFKD',s.lower()).replace('ß','ss').replace('ı','i').replace('ø','o').replace('ł','l')
    return ''.join(c for c in s if not unicodedata.combining(c))
def core(f):
    t=re.findall(r'\w+',f);return frozenset(x for x in t if x not in GENERIC) or frozenset(t)
def merge(a):
    "indexes to keep from one region: best listing first, later ones that look the same are dropped"
    ix,co,hotel,conf,xy,rare_=a;keep=[]
    for g in(True,False):
        q=[i for i in range(len(ix)) if hotel[i]==g];df=Counter(t for i in q for t in co[i])
        same,part=(1000,500) if g else (300,200);by=defaultdict(list)
        for i in sorted(q,key=lambda i:-conf[i]):
            c=co[i];rare=[t for t in c if df[t]<6];hit=False;j_=''.join(sorted(c))
            def far(k):return np.hypot((xy[i][0]-xy[k][0])*np.cos(np.radians(xy[i][1])),xy[i][1]-xy[k][1])*111195
            # a rare name may be the same place twice even when the source puts it kilometres apart
            wide=(4000 if g else 1500) if rare_[i] and len(by['='+j_])<3 else same
            for k in by['='+j_]:
                if far(k)<=wide:hit=True;break
            if not hit:
                for t in rare:
                    for k in by[t]:
                        s=co[k]
                        if (c<=s or s<=c) and any(df[x]<6 for x in c&s) and far(k)<=part:hit=True;break
                    if hit:break
            if hit:continue
            keep.append(ix[i]);by['='+j_].append(i)
            for t in rare:by[t].append(i)
    return keep
def many(l):return [k for a in l for k in merge(a)]
if __name__=='__main__':
    t0=time.time();T=pq.read_table('out/places_raw.parquet');name=T['name'].to_pylist();cat=T['cat'].to_pylist();basic=T['basic'].to_pylist();conf=T['conf'].to_numpy()
    X=np.round(T['x'].to_numpy()*1e4).astype('i8');Y=np.round(T['y'].to_numpy()*1e4).astype('i8');x=X/1e4;y=Y/1e4
    LOD={'hotel','motel','inn','bed_and_breakfast','guest_house','hostel','lodge','lodging','resort','beach_resort','country_house'}
    n=len(name);kind=np.zeros(n,'i1');F=[None]*n;why=Counter()
    for i in range(n):
        s=name[i].strip()
        if cat[i]=='campground':kind[i]=2;continue
        if not s:why['no name']+=1;continue
        if conf[i]<.6:why['low confidence']+=1;continue
        f=F[i]=flat(s)
        if cat[i] in LOD:
            if NOBED.search(f) and not re.search(BED,f):why['not a hotel']+=1;continue
            kind[i]=1
        else:
            if cat[i] in SHOPS or (NOFOOD.search(f) and not re.search(EAT,f)):why['bakery, sweets or shop']+=1;continue
            kind[i]=3
    ids=np.load('out/grid.npz')['ids'];w=np.where(kind>0)[0]
    c7=np.zeros(n,'u8');c7[w]=[h3.latlng_to_cell(a,b,7) for a,b in zip(y[w],x[w])]
    row=np.full(n,-1);row[w]=finegrid.index(ids,c7[w]);print('outside the grid',(row[w]<0).sum(),dict(why),time.time()-t0,flush=True)
    w=np.where((kind&1>0)&(row>=0))[0];w=w[np.argsort(row[w]//49,kind='stable')];CO={i:core(F[i]) for i in w};many_=Counter(CO.values());cut=np.flatnonzero(np.diff(row[w]//49))+1
    J=[(list(g),[CO[i] for i in g],[kind[i]==1 for i in g],conf[g],list(zip(x[g],y[g])),[many_[CO[i]]<60 for i in g]) for g in np.split(w,cut)]
    J.sort(key=lambda a:-len(a[0]))
    with ProcessPoolExecutor(4) as ex:keep=np.array(sorted(k for r in ex.map(many,[J[i::64] for i in range(64)]) for k in r))
    print('before merging',Counter(kind[w].tolist()),'after',Counter(kind[keep].tolist()),time.time()-t0,flush=True)
    use=np.concatenate([keep,np.where((kind==2)&(row>=0))[0]])
    np.savez('out/places.npz',c=np.array([h3.latlng_to_cell(a,b,5) for a,b in zip(y[use],x[use])],'u8'),k=kind[use])
    xyz=lambda la,lo:np.stack([np.cos(np.radians(la))*np.cos(np.radians(lo)),np.cos(np.radians(la))*np.sin(np.radians(lo)),np.sin(np.radians(la))],1)
    G=np.load('out/finegrid.npz');C=xyz(G['lat'],G['lon']);r=2*np.sin(NEAR/6371.007/2)
    np.save('out/near7.npy',np.stack([cKDTree(xyz(y[k],x[k])).query_ball_point(C,r,return_length=True,workers=4) for k in(keep[kind[keep]==1],keep[kind[keep]==3])],1))
    # lists: one file per resolution 4 cell, sorted by place so that neighbours compress well
    kinds=sorted({(int(kind[i]),cat[i]) for i in keep});kn={k:j for j,k in enumerate(kinds)};nice={'lodging':'Place to stay','restaurant':'Restaurant','texmex_restaurant':'Tex-Mex restaurant'}
    json.dump([[nice.get(c,c.replace('_',' ').capitalize()),'hotels' if k==1 else 'food'] for k,c in kinds],open('out/kinds.json','w'))
    O='../../public/data/places';shutil.rmtree(O,ignore_errors=True);os.makedirs(O)
    files={int(h3.cell_to_parent(c,4)):[] for c in ids}
    for i in keep:files[int(h3.cell_to_parent(c7[i],4))].append(i)
    size=[]
    for c,l in files.items():
        l.sort(key=lambda i:(kind[i],c7[i]));o={'n':[name[i].strip()[:90] for i in l],'k':[kn[(int(kind[i]),cat[i])] for i in l],'x':[int(X[i]) for i in l],'y':[int(Y[i]) for i in l]}
        z=gzip.compress(json.dumps(o,ensure_ascii=False,separators=(',',':')).encode(),9,mtime=0);size.append(len(z));open(f'{O}/{c:x}.bin','wb').write(z)
    print(len(size),'files',sum(size)/1e6,'MB, biggest',max(size)/1e3,'KB',time.time()-t0)
