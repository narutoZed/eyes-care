"""Bake high-resolution terrain normals and terrain-cast sunlight for the lake.
Usage: python ridge_light.py dem.tif lidar4m.tif src/实景 [dark-rock-maps]
First builds need the Dark Rock maps. Later builds can reuse the packaged sample.
Both rasters cover the 3DEP bounds in lake_basin.py; the second is a 4 m
resampling of USGS WY_GrandTetonNP_D22 1 m lidar tiles (NAD83 UTM zone 12).
No imagery is used to decide which facets receive direct sun.

Prepare the input with GDAL from the four USGS WY_GrandTetonNP_D22 1 m tiles
x51y485, x51y486, x52y485, x52y486, matching lake_basin.sample's extent:
    gdalwarp -t_srs EPSG:3857 -te -12347382.64367 5415331.60546 -12322450.62304 5443033.85061 -ts 4500 5000 -r bilinear -dstnodata -9999 USGS_1M_*.tif lidar4m.tif
Run lake_basin.py with --lidar lidar4m.tif, then run:
    python ridge_light.py dem.tif lidar4m.tif ../src/实景
    python ridge_meshes.py lidar4m.tif ../src/实景
"""
import base64, io, json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from lake_basin import DATUM, EYE_E, EYE_N, ANGLE, SCALE, SUN_ALT, SUN_AZ, sample, smooth, encode

def main():
    demfile,detailfile,dest=map(Path,sys.argv[1:4])
    stone_maps=Path(sys.argv[4]) if len(sys.argv)>4 else None
    coarse=np.asarray(Image.open(demfile).convert('F'))
    detail=np.asarray(Image.open(detailfile).convert('F'))
    left,right,near,far=-840,840,84,1460
    step=.5
    xs=np.arange(left,right+.01,step,dtype='float32');ds=np.arange(near,far+.01,step,dtype='float32')
    def coords(x,d):
        return EYE_E+(x*math.cos(ANGLE)+d*math.sin(ANGLE))/SCALE,EYE_N+(-x*math.sin(ANGLE)+d*math.cos(ANGLE))/SCALE
    def surface(e,n):
        base=sample(coarse,e,n,1800.);fine=sample(detail,e,n,-9999.)
        return np.where((fine>0)&(np.abs(fine-base)<65),fine,base).astype('float32')
    height=np.empty((len(ds),len(xs)),'float32');valid=0
    for j in range(0,len(ds),88):
        e,n=coords(xs[None,:],ds[j:j+88,None])
        fine=sample(detail,e,n,-9999);valid+=np.count_nonzero(fine>0)
        height[j:j+88]=surface(e,n)
    # Smooth only below the optical sample footprint; retain ledges and chutes.
    sd,sx=np.gradient(gaussian_filter(height,.48),step/SCALE,step/SCALE)
    den=1+np.abs(sd)+np.abs(sx)
    normal_x=-sx/den;normal_z=sd/den
    opt=np.empty((*height.shape,3),'uint8')
    opt[:,:,0]=np.uint8((.5+.5*normal_x)*255+.5);opt[:,:,1]=np.uint8((.5+.5*normal_z)*255+.5)
    # Short-range occlusion uses lidar. For the longer mountain shadow the
    # basin DEM spans the entire incoming ray, including the margin off screen.
    for j in range(0,len(ds),100):
        e,n=coords(xs[None,:],ds[j:j+100,None]);z=height[j:j+100]
        horizon=np.full(z.shape,-1.,'float32')
        for r in np.geomspace(9,10000,76):
            ee=e+r*math.sin(SUN_AZ);nn=n+r*math.cos(SUN_AZ)
            other=surface(ee,nn) if r<380 else sample(coarse,ee,nn,1800.)
            np.maximum(horizon,(other-z)/r,out=horizon)
        opt[j:j+100,:,2]=np.rint(255*(1-smooth(math.tan(SUN_ALT)-.008,math.tan(SUN_ALT)+.014,horizon))).astype('uint8')
    source=(dest/'扫描岩理.js').read_text();uri=json.loads(source.split('=',1)[1].strip()[:-1])
    stamp=np.asarray(Image.open(io.BytesIO(base64.b64decode(uri.split(',')[1]))).convert('RGB'))
    pad=8;h,w=stamp.shape[:2];H,W=opt.shape[:2]
    atlas=np.full((H+h+4*pad,W,3),128,'uint8');atlas[:H]=opt
    atlas[H+pad:H+h+3*pad,:w+2*pad]=np.pad(stamp,((pad,pad),(pad,pad),(0,0)),mode='wrap')
    result={'bounds':[left,near,right-left,far-near],'rows':H/atlas.shape[0],
            'tile':[pad/W,1-(H+2*pad+h)/atlas.shape[0],w/W,h/atlas.shape[0]]}
    from bedrock_relief import augment
    augment(result,(W,atlas.shape[0]),coarse,detail,stone_maps,dest)
    result['atlas']=encode(atlas,'WEBP',quality=97,method=4)
    (dest/'岩脊侧光.js').write_text('WangyuanAssets.ridgeSun='+json.dumps(result,separators=(',',':'))+';\n')
    print('Lidar coverage',valid/height.size,'facet atlas',W,H,'sun fraction',float(opt[:,:,2].mean()/255))

if __name__=='__main__':main()
