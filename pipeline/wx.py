# ERA5 1990-2019 daily climatology (WeatherBench2) -> monthly means over Europe
import urllib.request,numcodecs,numpy as np,json,time
from concurrent.futures import ThreadPoolExecutor
B='https://storage.googleapis.com/weatherbench2/datasets/era5-hourly-climatology/1990-2019_6h_1440x721.zarr/'
def get(u):
    for t in range(6):
        try:return urllib.request.urlopen(B+u,timeout=90).read()
        except Exception as e:err=e;time.sleep(1+t)
    raise err
M=json.loads(get('.zmetadata'))['metadata']
def coord(n):
    z=M[n+'/.zarray'];return np.frombuffer(numcodecs.get_codec(z['compressor']).decode(get(n+'/0')),z['dtype'])
lat,lon=coord('latitude'),coord('longitude');print(lat[:3],lon[:3],coord('hour'),coord('dayofyear')[:3])
yi=np.where((lat>=26)&(lat<=73))[0];xi=np.concatenate([np.where(lon>=327)[0],np.where(lon<=46)[0]])
def ch(a):
    v,h,d=a;z=M[v+'/.zarray'];c=numcodecs.get_codec(z['compressor'])
    x=np.frombuffer(c.decode(get(f'{v}/{h}.{d}.0.0')),z['dtype']).reshape(z['chunks'])
    return x[:,:,yi][:,:,:,xi].copy()
V=[('2m_temperature',0),('2m_temperature',1),('total_cloud_cover',0),('total_cloud_cover',1),('total_precipitation_24hr_seeps_dry_fraction',0),('total_precipitation_24hr_seeps_threshold',0),('total_precipitation_24hr',0)]
D=list(range(0,122,3)); jobs=[(v,h,d) for v,h in V for d in D]
t=time.time()
with ThreadPoolExecutor(20) as ex:R=dict(zip(jobs,ex.map(ch,jobs)))
print('dl',time.time()-t)
import datetime
mon=np.array([(datetime.date(2020,1,1)+datetime.timedelta(int(i))).month-1 for i in range(366)])
out={}
days=np.concatenate([np.arange(d*3,d*3+3) for d in D])
def ser(v,h):return np.concatenate([R[(v,h,d)] for d in D],axis=1)
def mm(x):return np.stack([np.nanmean(x[mon[days]==m],0) for m in range(12)])
T=np.concatenate([ser('2m_temperature',0),ser('2m_temperature',1)[:1]]);C=np.concatenate([ser('total_cloud_cover',0),ser('total_cloud_cover',1)[:1]])
p=lambda n:ser(n,0)[0]
np.savez('out/wx.npz',lat=lat[yi],lon=(lon[xi]+180)%360-180,t=mm(T.mean(0))-273.15,t12=mm(T[2])-273.15,cc=mm(C.mean(0)),ccday=mm(C[1:3].mean(0)),
 dry=mm(p('total_precipitation_24hr_seeps_dry_fraction')),thr=mm(p('total_precipitation_24hr_seeps_threshold')),pr=mm(p('total_precipitation_24hr')))
print('ok',time.time()-t)
