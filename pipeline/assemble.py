import numpy as np,json,pickle,csv,sqlite3,struct,h3
OUT='../../public/data/'
g=np.load('out/grid.npz');ids=g['ids'];N=len(ids);land=g['land'];lat,lon=g['lat'],g['lon']
sid=[h3.int_to_str(int(i)) for i in ids];area=np.array([h3.cell_area(c) for c in sid])*land
pos={int(c):i for i,c in enumerate(ids)}
F={}
# terrain
A,_,EB,SB=pickle.load(open('out/dem.pkl','rb'));em=(EB[1:]+EB[:-1])/2;sm=(SB[1:]+SB[:-1])/2
mean=np.zeros(N);hi=np.zeros(N);lo=np.zeros(N);sl=np.zeros(N);steep=np.zeros(N);modz=np.zeros(N)
def q(h,x,p):
    c=np.cumsum(h);return np.interp(p*c[-1],np.concatenate([[0],c]),x)
nod=0
for i,c in enumerate(ids):
    a=A.get(int(c))
    if a is None:nod+=1;continue
    mean[i]=a[3]/a[2];hi[i]=min(q(a[0],EB,.99),a[5]);lo[i]=max(q(a[0],EB,.05),0);sl[i]=a[4]/a[2];steep[i]=a[1][20:].sum()/a[2]*100
print('no dem',nod)
hi=np.maximum(hi,0);mean=np.maximum(mean,0)
F['top']=(hi,'u16',1);F['mean']=(mean,'u16',1);F['relief']=(np.maximum(hi-lo,0),'u16',1);F['slope']=(sl,'u16',.01);F['steep']=(steep,'u8',.5)
# weather: bilinear + lapse-rate correction to the hex's mean altitude
w=np.load('out/wx.npz');wl,wo=w['lat'],w['lon']
from scipy.ndimage import gaussian_filter,map_coordinates
yy=(wl[0]-lat)/.25;xx=(lon-wo[0])/.25
S=lambda a:np.stack([map_coordinates(a[m],[yy,xx],order=1,mode='nearest') for m in range(12)],1)
# altitude as the 0.25 degree model sees it: average of our hexes per model cell, smoothed
num=np.zeros((len(wl),len(wo)));den=np.zeros_like(num);iy,ix=np.round(yy).astype(int),np.round(xx).astype(int)
np.add.at(num,(iy,ix),mean*area);np.add.at(den,(iy,ix),350*0+area)
np.add.at(den,(iy,ix),np.where(land<.9,(1-land)*250*.5,0))
mo=gaussian_filter(num,.8)/np.maximum(gaussian_filter(den,.8),1e-6);mz=map_coordinates(mo,[yy,xx],order=1,mode='nearest')
adj=(-.006*(mean-mz))[:,None];print('lapse adj',np.percentile(adj,[1,50,99]))
O=np.array([.95,.85,.75,.65,.55,.45,.3,.15,0])
doy=15+30.4*np.arange(12);dec=.4093*np.sin(2*np.pi*(doy-81)/365)
dl=24/np.pi*np.arccos(np.clip(-np.tan(np.radians(lat))[:,None]*np.tan(dec),-1,1))
sun=np.interp(S(w['ccday'])*8,range(9),O)*dl
wet=1-S(w['dry']);sc=np.maximum(S(w['thr'])*1000-.25,.05)/np.log(3)**(1/.75);dm=np.array([31,28.25,31,30,31,30,31,31,30,31,30,31])
rain=wet*np.exp(-(.75/sc)**.75)*dm
for m in range(12):
    F[f't{m}']=((S(w['t'])+adj)[:,m],'i8',.5);F[f'd{m}']=((S(w['t12'])+adj)[:,m],'i8',.5);F[f's{m}']=(sun[:,m],'u8',.1);F[f'r{m}']=(rain[:,m],'u8',.125)
# networks per 100 km2 of land
n=np.load('out/net.npy');per=100/np.maximum(area,20)
F['pathkm']=(n[:,0]*per/100,'u16',.01);F['pathloops']=(n[:,1]*per,'u16',.1);F['markkm']=(n[:,2]*per/100,'u16',.01);F['markloops']=(n[:,3]*per,'u16',.1);F['nodeloops']=(n[:,5]*per,'u16',.1)
# places
p=np.load('out/places.npz');
for k,nm in((0,'hotels'),(1,'stays'),(2,'camps'),(3,'food')):
    v=np.zeros(N)
    u,c=np.unique(p['c'][p['real'] if k==0 else p['k']==k],return_counts=True)
    for a,b in zip(u,c):
        if int(a) in pos:v[pos[int(a)]]=b
    F[nm]=(v,'u16',1)
F['villages']=(np.load('out/villages.npz')['region'],'u16',1)
pop=np.zeros(N)
for a,b in sqlite3.connect('dl/k6').execute('select h3,population from population'):
    i=pos.get(h3.str_to_int(h3.cell_to_parent(a,5)))
    if i is not None:pop[i]+=b
F['pop']=(pop,'u32',1);F['popden']=(pop/np.maximum(area,20),'u16',.5);F['land']=(land*100,'u8',1)
# towns (GeoNames)
b=open('dl/atc/package/cities.pbf','rb').read();q_=0;C=[];la=lo_=0
def vi():
    global q_
    r=s=0
    while 1:
        c=b[q_];q_+=1;r|=(c&127)<<s;s+=7
        if c<128:return r
zz=lambda x:(x>>1)^-(x&1)
while q_<len(b):
    e=vi();e+=q_;r=['','',0,'']
    while q_<e:
        k=vi();t=k>>3
        if k&7==2:
            l=vi();s=b[q_:q_+l];q_+=l
            if t==2:r[0]=s.decode()
            elif t==3:r[1]=s.decode()
            elif t==7:r[3]=s.decode()
        else:
            v=vi()
            if t==9:r[2]=v
            elif t==10:lo_+=zz(v)
            elif t==11:la+=zz(v)
    C.append((r[0],r[1],r[2],la/1e5,lo_/1e5,r[3]))
cs=[c for c in C if 27<c[3]<72 and -32<c[4]<46 and c[2]>=1000 and c[5]!='PPLX' and c[1] not in('RU','BY','UA','MA','DZ','TN','LY','EG','SY','IQ','IR','GE','AM','LB','IL','PS','JO')]
import re;cs=[c for c in cs if not re.search(r' \d\d$|Arrondissement',c[0])]
cs.sort(key=lambda c:-c[2]);print(len(C),len(cs),cs[:3])
from scipy.spatial import cKDTree
xyz=lambda la,lo:np.stack([np.cos(np.radians(la))*np.cos(np.radians(lo)),np.cos(np.radians(la))*np.sin(np.radians(lo)),np.sin(np.radians(la))],-1)*6371
np.savez('out/towns.npz',p=[c[2] for c in cs],lat=[c[3] for c in cs],lon=[c[4] for c in cs])
T=xyz(np.array([c[3] for c in cs]),np.array([c[4] for c in cs]));kd=cKDTree(T);H=xyz(lat,lon)
near=kd.query_ball_point(H,25);bigi=np.array([min(x) if x else 65535 for x in near])
inh=kd.query_ball_point(H,9)
CC=dict(zip("Albania Andorra Austria Belgium Bulgaria Croatia Cyprus Czechia Denmark Estonia Finland France Germany Gibraltar Greece Guernsey Hungary Iceland Ireland Italy Jersey Kosovo Latvia Liechtenstein Lithuania Luxembourg Macedonia Malta Moldova Monaco Montenegro Netherlands Norway Poland Portugal Romania Serbia Slovakia Slovenia Spain Sweden Switzerland Turkey Vatican".split(),"AL AD AT BE BG HR CY CZ DK EE FI FR DE GI GR GG HU IS IE IT JE XK LV LI LT LU MK MT MD MC ME NL NO PL PT RO RS SK SI ES SE CH TR VA".split()))
CC.update({'N. Cyprus':'CY','San Marino':'SM','United Kingdom':'GB','Bosnia and Herz.':'BA','Faeroe Is.':'FO','Isle of Man':'IM','Åland':'AX'})
want=[CC[x] for x in g['dom']];nm=np.zeros(N,int);far=kd.query(H,60)[1]
for i in range(N):
    own=[k for k in inh[i] if cs[k][1]==want[i]]
    nm[i]=min(own) if own else next((k for k in far[i] if cs[k][1]==want[i]),far[i][0])
F['bigtown']=(np.array([cs[i][2] if i<65535 else 0 for i in bigi]),'u32',1)
used=sorted(set(bigi[bigi<65535])|set(nm)|{i for i,c in enumerate(cs) if c[2]>=20000});re={o:i for i,o in enumerate(used)}
F['bigidx']=(np.array([re.get(i,65535) for i in bigi]),'u16',1);F['name']=(np.array([re[i] for i in nm]),'u16',1)
json.dump({'n':[cs[i][0] for i in used],'c':''.join(cs[i][1] for i in used),'p':[cs[i][2] for i in used],'y':[round(cs[i][3],3) for i in used],'x':[round(cs[i][4],3) for i in used]},open(OUT+'towns.json','w'),ensure_ascii=False,separators=(',',':'))
cn={'Macedonia':'North Macedonia','Bosnia and Herz.':'Bosnia and Herzegovina','Faeroe Is.':'Faroe Islands','N. Cyprus':'Cyprus'}
dom=[cn.get(x,x) for x in g['dom']];ctr=sorted(set(dom));F['country']=(np.array([ctr.index(x) for x in dom]),'u8',1)
# airports + routes
d=np.load('out/drive.npz');TT,KM,ap=d['T'],d['KM'],list(d['ap'])
R=json.load(open('dl/routes.json'));oa={x['iata_code']:x for x in csv.DictReader(open('dl/airports.csv')) if x['iata_code']}
FAM={'Ryanair UK':'Ryanair','Malta Air':'Ryanair','Buzz':'Ryanair','Lauda Europe':'Ryanair','Wizz Air Malta':'Wizz Air','Wizz Air UK':'Wizz Air','easyJet Europe':'easyJet','easyJet Switzerland':'easyJet','Norwegian Air Sweden':'Norwegian','Norwegian Air Shuttle':'Norwegian','Transavia France':'Transavia','TUI fly Deutschland':'TUI fly','TUI fly Belgium':'TUI fly','TUIfly Netherlands':'TUI fly','TUIfly Nordic':'TUI fly','Eurowings Europe':'Eurowings','Lufthansa City Airlines':'Lufthansa','KM Malta Airlines':'KM Malta','LOT - Polish Airlines':'LOT','SWISS':'Swiss','Scandinavian Airlines':'SAS'}
order=list(ap);seen=set(ap);al={};rt=[]
for a in ap:
    l=[]
    for x in R[a]['routes']:
        k=x['iata']
        if k not in R:continue
        if k not in seen:seen.add(k);order.append(k)
        cc=sorted({al.setdefault(FAM.get(c['name'],c['name']),len(al)) for c in x['carriers']})
        l.append([order.index(k)]+cc)
    rt.append(l)
nmf=lambda a:(R[a]['name'] or a)
json.dump({'covered':len(ap),'iata':order,'name':[nmf(a) for a in order],'city':[R[a]['city_name'] or '' for a in order],'cc':[R[a]['country_code'] for a in order],'y':[round(float(R[a]['latitude'] or 0),3) for a in order],'x':[round(float(R[a]['longitude'] or 0),3) for a in order],'airlines':list(al),'routes':rt},open(OUT+'airports.json','w'),ensure_ascii=False,separators=(',',':'))
off=[0];ai=[];mi=[];km=[]
for h in range(N):
    k=np.where(np.isfinite(TT[:,h]))[0];k=k[np.argsort(TT[k,h])];ai+=list(k);mi+=list(np.round(TT[k,h]));km+=list(np.round(KM[k,h]));off.append(len(ai))
# binary: aligned columns
B=bytearray();ix={}
def put(n,a):
    while len(B)%8:B.append(0)
    ix[n]=[len(B),len(a),{'u1':'u8','i1':'i8','u2':'u16','u4':'u32','u8':'u64'}[a.dtype.str[1:]]]
    B.extend(a.tobytes())
put('ids',ids.astype('<u8'));meta={}
for n_,(v,t,s) in F.items():
    dt={'u8':'u1','i8':'i1','u16':'<u2','u32':'<u4'}[t];ii=np.iinfo(dt);x=np.clip(np.round(np.nan_to_num(v)/s),ii.min,ii.max).astype(dt)
    sat=(np.round(v/s)>ii.max).mean()
    if sat>0:print('SAT',n_,sat)
    put(n_,x);meta[n_]=s
put('apoff',np.array(off,'<u4'));put('apidx',np.array(ai,'<u2'));put('apkm',np.array(km,'<u2'));put('apmin',np.array(mi,'u1'))
open(OUT+'cells.bin','wb').write(B)
json.dump({'count':N,'columns':ix,'scale':meta,'countries':ctr,'relief':json.load(open('out/relief.json')),'released':{'overture':'2026-12-16','osm':'2026-12-21'}},open(OUT+'meta.json','w'),separators=(',',':'))
print(N,'hexes',len(B)/1e6,'MB; pairs',len(ai),len(order),'airports',len(al),'airlines',len(used),'towns')
for n_,(v,_,_) in F.items():
    if n_[1:].isdigit() and n_[1:]!='6':continue
    print(n_,np.percentile(v,[0,5,25,50,75,95,99,100]).round(2))
