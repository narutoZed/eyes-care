"""Build the overview vegetation from a georeferenced canopy height estimate.

Usage: python forest_stands.py chm.tif dem.tif aerial.jpg east-20k.jpg west-20k.jpg src/实景
Photographic sectors are the east and west crops of the Alps Field CC0 survey.
chm.tif is the Meta / WRI CHMv2 raster in metres, in EPSG:3857 (CC BY 4.0).
The prepared 3 m crop uses the same Mercator footprint as the 3DEP and NAIP
inputs in lake_basin.py. The four source quadkeys are 0213220300 through
0213220303 under s3://dataforgood-fb-data/forests/v2/global/dinov3_global_chm_v2_ml3/chm/.
Raster heights are estimates; species, stand exemplars and flowers are artistic.
The far-slope sites use the existing 提顿地形.js terrain to cull hidden crowns.
No network or Python dependencies are needed by the desktop app.
"""
import base64
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, maximum_filter

from lake_basin import EYE_E,EYE_N,SCALE,INNER,encode,local,sample,smooth

# The map covers the visible valley beyond the high-detail planting grid.
BOUNDS=(-1068,1068,60,1128)
STEP=.625
ORIGIN_X=-110.7069*np.pi/180*6378137
ORIGIN_Y=np.arcsinh(np.tan(43.7832*np.pi/180))*6378137
COS_LAT=np.cos(43.7832*np.pi/180)


def canopy(dataset,e,n):
    t=dataset.transform
    if dataset.crs.to_epsg()!=3857 or t.b or t.d:
        raise ValueError('Expected a north-up EPSG:3857 canopy-height crop.')
    x=(ORIGIN_X+e/COS_LAT-t.c)/t.a-.5
    y=(ORIGIN_Y+n/COS_LAT-t.f)/t.e-.5
    a=dataset.read(1,masked=True).filled(0).astype('float32')
    a[(a>75)|(a<0)]=0
    return map_coordinates(a,[y,x],order=1,mode='constant',cval=0,prefilter=False)


def photographed_stands(dest,x,d,height):
    """Recover stand luminance from the two already registered local photographs."""
    meta=json.loads((dest/'珍妮湖岩壁.js').read_text().split('=',1)[1].strip()[:-1])
    import io
    def read(key):
        return np.asarray(Image.open(io.BytesIO(base64.b64decode(meta[key].split(',')[1]))).convert('RGB'))
    photo=read('colour');zmap=read('visibility')
    light=np.zeros_like(x);confidence=np.zeros_like(x)
    for row in range(0,len(x),64):
        region=np.s_[row:row+64,:]
        points=(x[region],height[region],-d[region])
        for view in meta['views']:
            xyz=[sum(c*v for c,v in zip(axis,points))+t for axis,t in zip(view['rows'],view['translation'])]
            z=np.maximum(1,xyz[2])
            u=.5+view['lens'][0]*xyz[0]/z
            v=(.5+view['lens'][1]*xyz[1]/z)*view['band'][0]+view['band'][1]
            coords=lambda im: [(1-v)*(im.shape[0]-1),u*(im.shape[1]-1)]
            vis=[map_coordinates(zmap[:,:,i],coords(zmap),order=1,output='float32',mode='nearest',prefilter=False) for i in range(3)]
            edge=np.minimum(np.minimum(u,1-u),np.minimum(v-view['limits'][0],view['limits'][1]-v))
            weight=(1-smooth(120,420,np.abs((256*vis[0]+vis[1])*.5-z)))*smooth(.002,.035,edge)*vis[2]/255*(z>1500)
            luma=sum(k*map_coordinates(photo[:,:,i],coords(photo),order=1,output='float32',mode='nearest',prefilter=False) for i,k in enumerate([.26,.63,.11]))/255
            light[region]+=weight*luma;confidence[region]+=weight
    return light/np.maximum(confidence,1.e-6),np.clip(confidence,0,1)


def outer_crowns(field, dest):
    """Keep visible canopy-height maxima beyond the existing inner planting grid."""
    import io
    survey=json.loads((dest/'提顿地形.js').read_text().split('=',1)[1].strip()[:-1])
    image=Image.open(io.BytesIO(base64.b64decode(survey['dem'].split(',')[1])))
    rgb=np.asarray(image,dtype='float32')
    dem=survey['elevationOffset']+(256*rgb[:,:,0]+rgb[:,:,1])*survey['elevationUnit']
    closure=field[:,:,0].astype('float32')/255
    height=field[:,:,1].astype('float32')*(42/255)
    rng=np.random.default_rng(1758)
    rank=height+rng.uniform(0,.08,height.shape)
    rows,cols=np.where((rank==maximum_filter(rank,size=5))&(height>2.2)&(closure>.12))
    x=BOUNDS[0]+cols*STEP;d=BOUNDS[2]+rows*STEP
    outer=(x<INNER[0])|(x>INNER[1])|(d<INNER[2])|(d>INNER[3])
    keep=outer&(abs(x)<d*1.95)
    x,d,h=x[keep],d[keep],height[rows[keep],cols[keep]]
    def terrain(x,d):
        return map_coordinates(dem,[(d-survey['near'])/survey['step'],(x-survey['xmin'])/survey['step']],order=1,mode='nearest',prefilter=False)
    step=2.
    ds=np.arange(0,BOUNDS[3]+step,step)
    rays=np.linspace(-1.12,1.12,1901)
    horizon=terrain(np.tan(rays[:,None])*ds[None,:],np.broadcast_to(ds,(len(rays),len(ds))))
    # A raised eye and conservative intervening height include crowns seen in
    # both the reflection and the direct view, as well as the coarse terrain LOD.
    horizon=np.maximum.accumulate((horizon-3.8)/np.maximum(ds,1.),axis=1)
    az=np.rint((np.arctan2(x,d)-rays[0])/(rays[1]-rays[0])).astype(int).clip(1,len(rays)-2)
    col=np.maximum(0,np.floor((d-8)/step).astype(int))
    obscurer=np.minimum(horizon[az,col],np.minimum(horizon[az-1,col],horizon[az+1,col]))
    keep=(terrain(x,d)>1.5)&((terrain(x,d)+h*SCALE+1.)/d>=obscurer)
    # Centimetre heights and 1/16 scene-unit positions fit in 16 bits.
    data=np.stack([np.rint((x-BOUNDS[0])*16),np.rint((d-BOUNDS[2])*16),np.rint(h*100)],axis=1)
    return base64.b64encode(data[keep].astype('<u2').tobytes()).decode()


def main():
    chm,dem_file,ortho_file,east,west,dest=map(Path,sys.argv[1:])
    x,d,e,n=local(BOUNDS,STEP)
    x,d,e,n=[a.astype('float32') for a in (x,d,e,n)]
    dem=sample(np.array(Image.open(dem_file).convert('F')),e,n,1800)
    ortho=np.asarray(Image.open(ortho_file).convert('RGB'))
    colour=sample(ortho,e,n,0).astype('float32')/255
    with rasterio.open(chm) as ds:h=canopy(ds,e,n)
    sd,sx=np.gradient(dem,STEP/SCALE);tilt=np.hypot(sd,sx)
    # Tall predictions on pale, steep rock and hydro-flattened water do not
    # represent trees. Keep low gaps as well as the irregular timberline.
    green=colour[:,:,1]-.49*colour[:,:,0]-.51*colour[:,:,2]
    stone=smooth(.30,.68,colour.min(axis=2))*(1-smooth(.025,.096,green))
    grass=smooth(.008,.085,green)
    land=smooth(2068.48,2070.,dem)
    confidence=land*(1-.95*stone)*(1-.94*smooth(.92,1.8,tilt))*(1-smooth(2960,3180,dem))
    h=np.minimum(39,h)*confidence
    crown_fraction=smooth(1.8,6.8,h)
    closure=.47*gaussian_filter(crown_fraction,.80)+.38*gaussian_filter(crown_fraction,2.25)+.15*gaussian_filter(crown_fraction,5.0)
    dominant=.55*gaussian_filter(maximum_filter(h,3),.82)+.45*gaussian_filter(h,1.35)
    # Crown tops and the gaps between them catch different fractions of sky.
    # Shade is tied to the CHM and oriented toward the scene's sun to the left.
    soft=gaussian_filter(h,.62)
    dz,dx=np.gradient(soft,STEP/SCALE)
    prominence=(soft-gaussian_filter(soft,2.4))/7.5
    facing=np.tanh(.44*dx-.79*dz)
    aerial=np.einsum('ijk,k->ij',colour,np.array([.26,.62,.12],dtype='float32'))
    field_light,seen=photographed_stands(dest,x,d,(dem-2068.2)*SCALE+soft*SCALE*.68)
    stand_luma=aerial*(1-.73*seen)+field_light*(.73*seen)
    local_contrast=stand_luma-gaussian_filter(stand_luma,3.2)
    broad_contrast=gaussian_filter(stand_luma,2.1)-gaussian_filter(stand_luma,15.)
    # Relative height and photographed tonal variation describe actual groups.
    # Low gaps between crowns receive skylight, not the same light as their tops.
    grain=np.clip(.48+.26*facing+.24*np.tanh(prominence*1.45)+.18*(crown_fraction-closure)
                  +2.65*local_contrast+1.45*broad_contrast,.035,.965)
    meadow=land*grass*(1-smooth(.20,.69,closure))*(1-smooth(.41,1.07,tilt))*(1-smooth(2760,3100,dem))
    meadow=gaussian_filter(meadow,1.75)
    # Avoid transparent RGB data while packing the fourth field.
    packed=np.uint8(np.rint(255*np.stack([closure,np.clip(dominant/42,0,1),grain,.51+.49*meadow],axis=-1)))
    # One growth point per upper-crown maximum, with deterministic tie breaks.
    # A finer crop retains narrow rows of trees and low regrowth at clearing edges.
    nx,nd,ne,nn=local(INNER,.40)
    with rasterio.open(chm) as ds:peak_h=canopy(ds,ne.astype('float32'),nn.astype('float32'))
    rows=(nd-BOUNDS[2])/STEP;cols=(nx-BOUNDS[0])/STEP
    def near(a):return map_coordinates(a,[rows,cols],order=1,mode='nearest',prefilter=False)
    peak_h=np.minimum(39,peak_h)*near(confidence)
    rng=np.random.default_rng(81917)
    ranking=gaussian_filter(peak_h,.58)+rng.uniform(0,.035,peak_h.shape)
    peaks=(ranking==maximum_filter(ranking,5))&(peak_h>3.3)&(near(closure)>.09)
    rr,cc=np.where(peaks)
    # Retain a few intermediate crowns where a closed, even-aged stand has
    # no local maximum at this sampling scale.
    mid=(near(closure)>.55)&(peak_h>5)&(maximum_filter(peaks.astype('uint8'),7)==0)
    second=maximum_filter(ranking,3)==ranking
    jr,jc=np.where(mid&second&(rng.random(mid.shape)<.40))
    rr=np.r_[rr,jr];cc=np.r_[cc,jc]
    xx,zz=nx[rr,cc],nd[rr,cc];height=peak_h[rr,cc]
    sites=np.stack([np.uint16(np.rint(65535*(xx-INNER[0])/(INNER[1]-INNER[0]))),
                    np.uint16(np.rint(65535*(zz-INNER[2])/(INNER[3]-INNER[2]))),
                    np.uint16(np.rint(height*100))],axis=-1).astype('<u2')
    # Unresolved shrub islands and patches of flowering grass cover several
    # metres. Derive their spatial character from the registered aerial
    # reflectance, not from an enlarged single blossom or repeated decoration.
    local_tone=aerial-gaussian_filter(aerial,4.3)
    large_tone=gaussian_filter(aerial,2.0)-gaussian_filter(aerial,16.)
    scrub=np.clip(.14+.48*smooth(.5,4.2,soft)+.60*smooth(.002,.078,-local_tone-.60*large_tone),0,1)
    scrub*=land*(1-smooth(.22,.81,closure))*smooth(.015,.079,green)
    dry=np.clip(.47+2.7*large_tone+1.65*local_tone+2.15*(colour[:,:,0]-colour[:,:,2]-.067)
                +.14*np.tanh(.68*sx+.55*sd),0,1)
    # Recorded sward bands broad enough to survive a normal rest-window pixel.
    bloom=meadow*(1-.65*scrub)*smooth(.27,.73,dry+.13*np.tanh((1.3*sd-.23*sx)))
    optical=np.uint8(np.rint(255*np.stack([scrub,dry,bloom,np.ones_like(h)],axis=-1)))
    # Include measured stand and meadow material in the same texture so
    # rendering stays within the existing WebGL2 fragment-sampler budget.
    import io
    floor=json.loads((dest/'林地表层.js').read_text().split('=',1)[1].strip()[:-1])
    def decoded(key):
        return Image.open(io.BytesIO(base64.b64decode(floor[key].split(',')[1]))).convert('RGB')
    def part(path,box):
        image=Image.open(path);w,h=image.size
        return image.crop(tuple(round(value*(w if k%2==0 else h)) for k,value in enumerate(box))).convert('RGB')
    field_height,field_width=packed.shape[:2]
    tile_width=(field_width-16)//4
    tile_height=416;pad=4
    atlas=np.empty((2*field_height+2*pad+tile_height,field_width,4),'uint8')
    atlas[:field_height]=packed;atlas[field_height:2*field_height]=optical;atlas[2*field_height:]=[70,80,62,255]
    patches=[part(east,(.51,.47,.68,.69)),part(west,(.023,.47,.168,.69)),decoded('grassSurvey'),decoded('clover')]
    windows=[]
    for i,img in enumerate(patches):
        size=(tile_width-2*pad,tile_height-2*pad)
        tile=np.asarray(img.resize(size,Image.Resampling.LANCZOS),dtype='float32')
        # Remove the original broad lighting across the crop. Keep the
        # measured crown shapes, inter-tree shadows and individual grass heads.
        l=.26*tile[:,:,0]+.62*tile[:,:,1]+.12*tile[:,:,2]
        residual=l-gaussian_filter(l,21.)
        luma=np.clip(.49+residual/(max(6.,np.std(residual))*(4.5 if i<2 else 5.2)),0,1)
        colour=tile/(1+l[:,:,None])
        rgb=np.stack([luma,np.clip(.58+.75*(colour[:,:,1]-colour[:,:,2]),0,1),
                      np.clip(.5+1.8*(colour[:,:,0]-colour[:,:,2]),0,1)],axis=-1)
        tile=np.uint8(np.rint(rgb*255))
        left=i*tile_width+pad;top=2*field_height+pad
        atlas[top:top+tile_height,left:left+tile_width,:3]=np.pad(tile,((pad,pad),(pad,pad),(0,0)),mode='wrap')
        windows.append([(left+pad)/field_width,1-(top+tile_height-pad)/atlas.shape[0],
                        size[0]/field_width,size[1]/atlas.shape[0]])
    result=dict(bounds=BOUNDS,step=STEP,rows=field_height,windows=windows,
                field=encode(atlas,'WEBP',quality=95,alpha_quality=100,method=5,exact=True),
                sites=base64.b64encode(sites.tobytes()).decode(),rangeSites=outer_crowns(packed,dest))
    (dest/'林冠分布.js').write_text('WangyuanAssets.stands='+json.dumps(result,separators=(',',':'))+';\n')
    print('Upper-crown samples:',len(sites),'canopy cover:',round(float(closure.mean()),3))


if __name__=='__main__':
    main()
