"""Register the lake's two terrain resolutions to one USGS 3DEP/NAIP export.

Run after preparing the Teton rock-detail and wooded-bank ground materials:
python3 tools/lake_basin.py dem.tif aerial.jpg src/实景
The source pixel bounds are documented in teton_terrain.py. All heights below
are relative to Jenny Lake; the mesh and wet shore share the water plane at 0.
"""
import base64
import io
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, label, map_coordinates, shift

SCALE=.128
DATUM=2068.2
HEADING=259.
ANGLE=np.deg2rad(HEADING)
EYE_E=(-110.7190+110.7069)*111319.5*math.cos(math.radians(43.7832))
EYE_N=(43.7716-43.7832)*111319.5
OUTER=(-1920,1920,0,2040)
# Exactly on far-grid tile boundaries (24 cells x 4 world units).
INNER=(-576,576,96,576)
SUN_BEARING=-74.0  # left of the lake viewing axis
SUN_ELEVATION=8.5
SUN_AZ=math.radians(HEADING+SUN_BEARING)
SUN_ALT=math.radians(SUN_ELEVATION)


def smooth(a,b,v):
    f=np.clip((v-a)/(b-a),0,1)
    return f*f*(3-2*f)


def encode(data,fmt,**opts):
    stream=io.BytesIO()
    Image.fromarray(data).save(stream,fmt,**opts)
    return 'data:image/'+fmt.lower()+';base64,'+base64.b64encode(stream.getvalue()).decode()


def sample(img,e,n,fill):
    h,w=img.shape[:2]
    coords=[(8000-n)*h/20000-.5,(e+17000)*w/18000-.5]
    if img.ndim==2:
        return map_coordinates(img,coords,order=1,mode='constant',cval=fill,prefilter=False)
    return np.stack([map_coordinates(img[:,:,c],coords,order=1,mode='nearest',prefilter=False) for c in range(3)],axis=-1)


def local(bounds,step):
    x0,x1,d0,d1=bounds
    x,d=np.meshgrid(np.arange(x0,x1+.01,step),np.arange(d0,d1+.01,step))
    e=EYE_E+(x*math.cos(ANGLE)+d*math.sin(ANGLE))/SCALE
    n=EYE_N+(-x*math.sin(ANGLE)+d*math.cos(ANGLE))/SCALE
    return x,d,e,n


def solar(dem):
    ny,nx=dem.shape;highest=np.full_like(dem,-1.0)
    for r in np.geomspace(22,8000,56):
        other=shift(dem,(r*math.cos(SUN_AZ)*ny/20000,-r*math.sin(SUN_AZ)*nx/18000),
                    order=1,mode='nearest',prefilter=False)
        highest=np.maximum(highest,(other-dem)/r)
    return np.float32(1-smooth(math.tan(SUN_ALT)-.008,math.tan(SUN_ALT)+.014,highest))


def weld(field,x,d):
    # Edge samples lie on the same 8-unit chords at both LODs. This also
    # fixes the intermediate fine vertices along the denser bank perimeter.
    for xx in INNER[:2]:
        for dt in range(INNER[2],INNER[3],8):
            mask=(x==xx)&(d>=dt)&(d<=dt+8)
            if np.any(mask):
                yy=field[mask];field[mask]=np.linspace(yy[0],yy[-1],len(yy))
    for dd in INNER[2:]:
        for xt in range(INNER[0],INNER[1],8):
            mask=(d==dd)&(x>=xt)&(x<=xt+8)
            if np.any(mask):
                yy=field[mask];field[mask]=np.linspace(yy[0],yy[-1],len(yy))


def snow_storage(dem,photo,light):
    # Terrain curvature and shelter control where seasonal snow survives.
    # Bright aerial patches reinforce measured snow, but never seed a low forest.
    ny,nx=dem.shape
    raw=np.asarray(Image.fromarray(photo).resize((nx,ny),Image.Resampling.BILINEAR),dtype='float32')/255
    slope_n,slope_e=np.gradient(dem,-20000/ny,18000/nx)
    steep=np.hypot(slope_e,slope_n);up=1/np.sqrt(1+steep**2)
    trough=gaussian_filter(dem,4.2)-dem
    cirque=gaussian_filter(dem,15.)-dem
    lee=smooth(.1,.96,-slope_n*up+.33)
    pocket=smooth(1.8,14.,trough)*.58+smooth(3.,45.,cirque)*.42
    observed=smooth(.69,.91,raw.min(axis=2))*(1-smooth(.09,.21,raw.max(axis=2)-raw.min(axis=2)))
    alt=smooth(2690,3500,dem)
    snow=alt*(.78*pocket+.30*lee+.19*(1-light)+.22*alt)+.83*observed*smooth(2510,2920,dem)
    snow*=smooth(.29,.61,up)*(1-.28*smooth(1.45,2.2,steep))
    return gaussian_filter(np.clip(snow,0,1).astype('float32'),.78)


def outcrop_sites(bounds,step,x,d,h,sv,stone,snow):
    # Coherent belts along convex, exposed spurs, rather than a uniform scatter.
    rng=np.random.default_rng(7112);sd,sx=np.gradient(h,step,step)
    convex=h-gaussian_filter(h,3)
    eligible=(h>3)&(np.hypot(sx,sd)>.40)&(sd>.15)&(stone>.40)&(abs(x)<d*1.22)&(convex>.23)
    j,i=np.where(eligible)
    order=rng.permutation(len(j))
    sites=[];occupied=set()
    for k in order:
        r,c=j[k],i[k];xx,dd=float(x[r,c]),float(d[r,c])
        cell=(int(np.floor(xx/41)),int(dd/34))
        if cell in occupied:continue
        occupied.add(cell)
        # Retain cliffs visible from the eye, with their hidden rear and
        # open scan boundaries embedded in solid ground.
        t=np.linspace(.15,.96,23)
        ahead=map_coordinates(h,[(dd*t-bounds[2])/step,(xx*t-bounds[0])/step],order=1,mode='constant',cval=-5)
        if np.any(ahead>(h[r,c]+2)*t+1.68):continue
        nz=float(sd[r,c]);dx=float(-sx[r,c]);yaw=np.arctan2(dx,nz)
        for n in range(rng.integers(2,4)):
            off=(n-1)*rng.uniform(1.1,2.7)
            px=xx+off*np.cos(yaw);pd=dd+off*np.sin(yaw)
            if not(bounds[0]<px<bounds[1] and bounds[2]<pd<bounds[3]):continue
            height=float(map_coordinates(h,[[(pd-bounds[2])/step],[(px-bounds[0])/step]],order=1)[0])
            size=rng.uniform(1.0,3.4)*(1+.55*smooth(40.,130.,height))
            kind=2 if h[r,c]>22 and sv[r,c]>.22 and (r+3*c+n)%4==0 else int(n%2)
            sites.append([kind,*[round(float(v),4) for v in [px,pd,height,yaw+rng.uniform(-.26,.26),
                size,rng.uniform(.94,1.46),rng.uniform(.75,1.06),sv[r,c],snow[r,c],sx[r,c],sd[r,c]]]])
    return sites


def write_asset(dest,name,prop,values):
    (dest/name).write_text('WangyuanAssets.'+prop+'='+json.dumps(values,separators=(',',':'))+';\n')


def build(demfile,orthofile,dest,materials=None,lidar=None):
    dem=np.asarray(Image.open(demfile).convert('F'))
    fine=np.asarray(Image.open(lidar).convert('F')) if lidar is not None else None
    photo=np.asarray(Image.open(orthofile).convert('RGB'))
    # 3DEP carries a hydro-flattened lake, not bathymetry. Recess only its
    # connected water surface, leaving genuine low islands and bars in place.
    flat=np.abs(dem-DATUM)<.72
    components,_=label(flat)
    i=int((8000-EYE_N)/20000*dem.shape[0]);j=int((EYE_E+17000)/18000*dem.shape[1])
    water_id=components[i,j]
    if not water_id:raise ValueError('Observer does not lie on the surveyed lake level')
    wet=components==water_id
    distance=distance_transform_edt(wet,sampling=(20000/dem.shape[0],18000/dem.shape[1]))
    height=np.float32((dem-DATUM)*SCALE-np.minimum(distance*.032,4.2))
    illumination=solar(dem)
    snow=snow_storage(dem,photo,illumination)
    original=materials or json.loads((dest/'提顿地形.js').read_text().split('=',1)[1].strip()[:-1])
    bank=json.loads((dest/'林岬地表.js').read_text().split('=',1)[1].strip()[:-1])
    for bounds,step,near in [(INNER,2.,True),(OUTER,2.,False)]:
        x,d,e,n=local(bounds,step)
        h=sample(height,e,n,-10.)
        if fine is not None:
            detail=sample(fine,e,n,-9999)
            # Preserve the surveyed lake datum and the previously reconstructed
            # submerged floor; refine above-water rock with the D22 lidar.
            delta=(detail-DATUM)*SCALE-h
            valid=(detail>0)&(np.abs(delta)<9.)
            h+=np.where(valid,delta*smooth(.7,4.2,h),0.)
        weld(h,x,d)
        q=np.uint16(np.clip(np.rint((h+32)*128),0,65535))
        sun=sample(illumination,e,n,.5)
        packed=np.stack([q>>8,q&255,np.rint(255*sun)],axis=-1).astype('uint8')
        common=dict(xmin=bounds[0],xmax=bounds[1],near=bounds[2],far=bounds[3],step=step,
                    elevationOffset=-32,elevationUnit=1/128,dem=encode(packed,'PNG',optimize=True),
                    snow=encode(np.uint8(np.clip(sample(snow,e,n,0),0,1)*255),'PNG',optimize=True))
        if near:
            color=sample(photo,e,n,0).astype(float)/255
            leaf=smooth(.012,.096,color[:,:,1]-.52*color[:,:,0]-.48*color[:,:,2])
            lum=.25*color[:,:,0]+.62*color[:,:,1]+.13*color[:,:,2]
            # The measured pattern of conifers, gravel fans and ledges controls
            # the planting, including small openings inside the timber belt.
            sd,sx=np.gradient(h,step,step);slope=np.hypot(sd,sx)
            cover=np.clip(.12+.82*leaf+.26*(1-smooth(.18,.56,lum))-.35*smooth(.63,1.65,slope),0,1)
            cover*=smooth(.04,1.90,h)
            stone=np.clip(.10+.73*(1-leaf)*smooth(.20,.56,lum)+.45*smooth(.50,1.45,slope),0,1)
            warm=np.clip(.28+.38*leaf+.20*np.tanh(-sx*1.4)+.14*smooth(6,45,h),0,1)
            habitat=np.uint8(255*np.stack([cover,stone,warm],axis=-1))
            # Register native NAIP colour to the finer surface texture.
            _,_,te,tn=local(bounds,.375)
            survey=sample(photo,te,tn,0)
            common.update(surface=encode(survey,'WEBP',quality=91,method=4),
                          habitat=encode(habitat,'PNG',optimize=True),groundScan=bank['groundScan'])
            # Fetch and sunlight at the surface use the same measured shoreline
            # and horizon angles as the terrain. 0 means a sheltered land edge.
            _,_,we,wn=local((-672,672,0,672),4.)
            dist=sample(distance.astype('float32'),we,wn,0)*SCALE
            light=sample(illumination,we,wn,0)
            water_map=np.uint8(np.stack([np.clip(dist/120,0,1),light,np.zeros_like(light)],axis=-1)*255+.5)
            common['waterSurvey']=encode(water_map,'PNG',optimize=True)
            sites=[]
            for offset,landform in zip([-.44,-.37,-.30,.18,.28,.36],[(6,.52,1),(4,.66,2),(6,.45,0),(4,.55,3),(5,.63,1),(3,.52,2)]):
                depths=np.arange(40.,660.,.25)
                xe=EYE_E+depths*(np.tan(offset)*np.cos(ANGLE)+np.sin(ANGLE))/SCALE
                xn=EYE_N+depths*(-np.tan(offset)*np.sin(ANGLE)+np.cos(ANGLE))/SCALE
                hits=np.where(sample(height,xe,xn,-10)>.025)[0]
                if len(hits):
                    depth=float(depths[hits[0]]-.55)
                    sites.append([(.523-offset/(2*np.pi)-.33)/.4,depth,*landform])
            common['light']={'bearing':SUN_BEARING,'altitude':SUN_ELEVATION}
            common['rushSites']=sites
            common['outcrops']=outcrop_sites(bounds,step,x,d,h,sun,stone,sample(snow,e,n,0))
            write_asset(dest,'林岬地表.js','woodBank',common)
        else:
            common.update(heading=HEADING,eyeEast=EYE_E,eyeNorth=EYE_N,datum=DATUM,scale=SCALE,
                          west=-17000,north=8000,width=18000,height=20000,bank=list(INNER),
                          ortho=original['ortho'],cliff=original['cliff'])
            # A few higher cliff bands continue beyond the planting grid.
            # Choose convex fronts with rock exposed to the observer and
            # reject anything hidden by the nearer surveyed ridge.
            sd,sx=np.gradient(h,step,step);convex=h-gaussian_filter(h,3)
            visible=(h>80)&(d>INNER[3]+8)&(sd>.25)&(np.hypot(sd,sx)>.78)&(abs(x)<d*.96)&(convex>.60)
            r,c=np.where(visible);rng=np.random.default_rng(38395);groups=set();sites=[]
            weights=sample(snow,e,n,0)
            for k in rng.permutation(len(r)):
                j,i=r[k],c[k];xx=float(x[j,i]);dd=float(d[j,i]);key=(int(xx//65),int(dd//55))
                if key in groups:continue
                t=np.linspace(.12,.985,75)
                ridge=map_coordinates(h,[(dd*t-bounds[2])/step,(xx*t-bounds[0])/step],order=1,mode='nearest')
                if np.any(ridge>(h[j,i]+3)*t+1.68):continue
                groups.add(key);angle=float(np.arctan2(-sx[j,i],sd[j,i]))
                for m in range(2):
                    lateral=(m-.5)*rng.uniform(2,6)
                    px=xx+lateral*np.cos(angle);pd=dd+lateral*np.sin(angle)
                    z=map_coordinates(h,[[(pd-bounds[2])/step],[(px-bounds[0])/step]],order=1)[0]
                    kind=2 if (m==1 and (j+i)%3!=0) else m
                    sites.append([kind,*[round(float(v),4) for v in
                        [px,pd,z,angle+rng.uniform(-.17,.17),rng.uniform(2.5,6.6),rng.uniform(.95,1.48),.86,sun[j,i],weights[j,i],sx[j,i],sd[j,i]]]])
                if len(groups)>=64:break
            common['outcrops']=sites
            write_asset(dest,'提顿地形.js','teton',common)


if __name__=='__main__':
    from argparse import ArgumentParser
    cli=ArgumentParser(description=__doc__)
    for name in ['dem','ortho','dest']:cli.add_argument(name,type=Path)
    cli.add_argument('--lidar',type=Path,help='D22 elevation sampled on the same Mercator footprint')
    args=cli.parse_args();build(args.dem,args.ortho,args.dest,lidar=args.lidar)
