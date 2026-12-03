"""Add terrain-registered buttress, gully and fractured-bedrock data to the ridge atlas.

Run after ridge_light.py and jenny_oblique.py:
    python3 tools/bedrock_relief.py dem.tif lidar4m.tif dark-rock src/实景
Inputs use the existing Jenny Lake survey extent. No additional runtime sampler.
Dark Rock by Amal Kumar / Poly Haven (CC0). Supply the 2k Diffuse, nor_gl,
AO, Rough and Displacement JPEGs named for their channels.
https://polyhaven.com/a/dark_rock
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, shift

from lake_basin import DATUM, SCALE, sample, smooth, encode


def load_asset(path):
    return json.loads(path.read_text().split('=',1)[1].strip().rstrip(';'))


def decode(uri):
    return Image.open(io.BytesIO(base64.b64decode(uri.split(',',1)[1]))).convert('RGB')


def fracture_relief(directory, side):
    """Encode slopes and sky occlusion from the scanned displacement, in UV space."""
    def field(name):
        image = Image.open(directory / (name + '.jpg')).convert('L')
        return np.asarray(image.resize((side, side), Image.Resampling.LANCZOS), dtype='float32') / 255

    # Convert normalized displacement to a fraction of the tile width. Removing
    # the broad tilt leaves the surveyed mountain in charge of the overall slope.
    height = gaussian_filter(field('Displacement'), 1.1, mode='wrap')
    height = .13 * (height - gaussian_filter(height, side / 4, mode='wrap'))
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * (side / 2)
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * (side / 2)
    # Encode (du,dv,up) as an upper-hemisphere octahedral normal. V points
    # up the image after upload, while image rows increase downward.
    denom = 1 + np.abs(dx) + np.abs(dy)
    normal_u, normal_v = -dx / denom, dy / denom

    blocked = np.zeros_like(height)
    for sx, sy in [(1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)]:
        tangent = np.zeros_like(height)
        for step in (3, 7, 15, 32, 64):
            neighbour = np.roll(height, (-sy * step, -sx * step), axis=(0,1))
            rise = (neighbour - height) * side / (step * np.hypot(sx, sy))
            np.maximum(tangent, rise, out=tangent)
        blocked += tangent**2 / (1 + tangent**2) / 8
    openness = np.sqrt(field('AO')) * (1 - blocked)
    channels = np.stack([.5 + .5 * normal_u, .5 + .5 * normal_v, openness], axis=-1)
    return np.uint8(np.rint(255 * np.clip(channels, 0, 1)))


def face_luminance(views,colour,visibility,x,d,height,aerial):
    """Estimate local reflectance from the two actual views of each ledge.

    A broad confidence feather excludes occluded faces and sky. An overhead
    sample supplies the low-frequency reference wherever both views are poor.
    """
    photo=np.asarray(colour,dtype='float32')/255
    light=.26*photo[:,:,0]+.62*photo[:,:,1]+.12*photo[:,:,2]
    depth=np.asarray(visibility,dtype='float32')
    depths=(256*depth[:,:,0]+depth[:,:,1])*.5
    quality=depth[:,:,2]/255
    h,w=light.shape;dh,dw=depths.shape
    result=aerial.copy()
    for j in range(0,height.shape[0],72):
        sl=np.s_[j:j+72,:];point=(x[sl],(height[sl]-DATUM)*SCALE,-d[sl])
        # Include a small contribution from the original registered orthophoto.
        combined=.19*aerial[sl];total=np.full_like(combined,.19)
        for view in views:
            ray=[sum(k*t for k,t in zip(axis,point))+off for axis,off in zip(view['rows'],view['translation'])]
            z=np.maximum(ray[2],1)
            u=.5+view['lens'][0]*ray[0]/z
            v=(.5+view['lens'][1]*ray[1]/z)*view['band'][0]+view['band'][1]
            coords=[(1-v)*(dh-1),u*(dw-1)]
            dist=map_coordinates(depths,coords,order=1,mode='nearest',prefilter=False)
            mask=map_coordinates(quality,coords,order=1,mode='nearest',prefilter=False)
            edge=np.minimum(np.minimum(u,1-u),np.minimum(v-view['limits'][0],view['limits'][1]-v))
            weight=mask*smooth(.003,.035,edge)*(1-smooth(145,440,abs(z-dist)))*(z>1500)
            sample_light=map_coordinates(light,[(1-v)*(h-1),u*(w-1)],order=1,mode='nearest',prefilter=False)
            combined+=weight*sample_light;total+=weight
        result[sl]=combined/total
    return result


def geology(dem,fine,bounds,shape,faces,photos,depth,aerial):
    x0,d0,span,reach=bounds
    w,h=shape
    # Work on a uniform 10 m physical grid for correct directional derivatives.
    step=1.28
    xs=np.arange(x0,x0+span+step*.6,step,dtype='float32')
    ds=np.arange(d0,d0+reach+step*.6,step,dtype='float32')
    from lake_basin import EYE_E,EYE_N,ANGLE
    x,d=np.meshgrid(xs,ds)
    e=EYE_E+(x*np.cos(ANGLE)+d*np.sin(ANGLE))/SCALE
    n=EYE_N+(-x*np.sin(ANGLE)+d*np.cos(ANGLE))/SCALE
    low=sample(dem,e,n,1800)
    z=sample(fine,e,n,-9999)
    z=np.where((z>0)&(abs(z-low)<65),z,low).astype('float32')
    metres=step/SCALE
    dz,dx=np.gradient(gaussian_filter(z,.65),metres)
    sky_loss=np.zeros_like(z)
    for a in np.arange(8)*np.pi/4:
        vx,vz=np.cos(a),np.sin(a)
        tangent=dx*vx+dz*vz
        horizon=tangent.copy()
        for radius in [20,45,85,155,265]:
            neighbour=shift(z,(-vz*radius/metres,-vx*radius/metres),order=1,mode='nearest',prefilter=False)
            horizon=np.maximum(horizon,(neighbour-z)/radius)
        sky_loss+=np.maximum(0,np.arctan(np.maximum(0,horizon))-np.arctan(np.maximum(0,tangent)))/8
    # Two physical scales preserve the drainage lines at full view and the
    # shelves within them at zoom. Positive values denote concave terrain.
    notch=gaussian_filter(z,2.4)-z
    cirque=gaussian_filter(z,9.)-z
    channel=np.clip(.5+.29*np.tanh(notch/4.2)+.21*np.tanh(cirque/17.),0,1)
    sheltered=1-np.exp(-4.6*sky_loss)
    colour=sample(aerial,e,n,0).astype('float32')/255
    raw=.26*colour[:,:,0]+.62*colour[:,:,1]+.12*colour[:,:,2]
    observed=face_luminance(faces,photos,depth,x,d,z,raw)
    # Log-domain separation leaves large exposure gradients to the renderer.
    # Preserve both the 10–35 m fracture group and the broader rock unit.
    signal=np.log(.055+observed)
    soft=gaussian_filter(signal,1.25)
    medium=gaussian_filter(signal,4.0)
    broad=gaussian_filter(signal,13.0)
    relief=np.clip(.5+.34*np.tanh((soft-medium)/.16)
                   +.21*np.tanh((medium-broad)/.20),0,1)
    result=np.uint8(np.rint(np.clip(np.stack([channel,sheltered,relief],axis=-1),0,1)*255))
    return np.asarray(Image.fromarray(result).resize((w,h),Image.Resampling.BILINEAR))


def packed_material(directory,size,fractures):
    def channel(name,mode='RGB'):
        return np.asarray(Image.open(directory/(name+'.jpg')).convert(mode).resize(size,Image.Resampling.LANCZOS),dtype='float32')/255
    rgb=channel('Diffuse')
    tone=.26*rgb[:,:,0]+.62*rgb[:,:,1]+.12*rgb[:,:,2]
    log_value=np.log(.028+tone)
    detail=log_value-.56*gaussian_filter(log_value,26,mode='wrap')-.44*np.mean(log_value)
    height=channel('Displacement','L')
    relief=height-gaussian_filter(height,14,mode='wrap')
    luminosity=np.clip(.46+.57*detail+.33*relief,0,1)
    oxide=np.clip(.30+4.25*(rgb[:,:,0]-rgb[:,:,2])+.22*detail,0,1)
    colour=np.stack([luminosity,oxide,channel('Rough','L')],axis=-1)
    # The measured normal map contains grain and splinters; displacement
    # supplies the larger bevels that vanish when that map is downsampled.
    normal = 2 * channel('nor_gl') - 1
    grain = normal[:,:,:2] / np.maximum(.23, normal[:,:,2:])
    grain -= .72 * gaussian_filter(grain, (3, 3, 0), mode='wrap')
    bevels = np.asarray(Image.fromarray(fractures).resize(size, Image.Resampling.LANCZOS), dtype='float32') / 255
    xy = 2 * bevels[:,:,:2] - 1
    bevel_slope = xy / np.maximum(.17, 1 - np.abs(xy).sum(axis=2, keepdims=True))
    slope = .90 * bevel_slope + 1.10 * grain
    encoded = slope / (1 + np.abs(slope).sum(axis=2, keepdims=True))
    openness = np.minimum(channel('AO','L'), bevels[:,:,2])
    surface = np.dstack([.5 + .5 * encoded, openness])
    return [np.uint8(np.rint(tile*255)) for tile in (colour,surface)]


def augment(ridge,atlas_size,dem,fine,material,dest):
    faces=load_asset(dest/'珍妮湖岩壁.js');photos=decode(faces['colour']);depth=decode(faces['visibility'])
    aerial=np.asarray(decode(load_asset(dest/'提顿地形.js')['ortho']))
    W,H=atlas_size;top=round(H*ridge['rows'])+16
    side=min(672,H-top-10)
    left=round((ridge['tile'][0]+ridge['tile'][2])*W)+24
    gw=W-left-2*side-64
    ox,oy=left-8,top-8
    patch=np.full((H-oy,W-ox,3),128,'uint8')
    shape=geology(dem,fine,ridge['bounds'],(gw,side),faces['views'],photos,depth,aerial)
    def install(data,x,wrap):
        h,w=data.shape[:2]
        patch[top-8-oy:top+h+8-oy,x-8-ox:x+w+8-ox]=np.pad(data,((8,8),(8,8),(0,0)),mode='wrap' if wrap else 'edge')
        return [(x+.5)/W,1-(top+h-.5)/H,(w-1)/W,(h-1)/H]
    ridge['gullies']=install(shape,left,False)
    if material is None:
        previous=load_asset(dest/'岩脊侧光.js')
        if 'fractures' not in previous:
            raise ValueError('The first build requires the Dark Rock source-map folder.')
        source=np.asarray(decode(previous['bedrockPatch']))
        px,py=previous['bedrockOrigin']
        def unpack(rect):
            u,v,w,h=rect
            x=round(u*W-.5)-px;y=round((1-v-h)*H-.5)-py
            return source[y:y+round(h*H)+1,x:x+round(w*W)+1]
        fractures, optical, physical = [unpack(previous[key]) for key in ('fractures', 'stoneColour', 'stoneBump')]
    else:
        fractures = fracture_relief(material, side)
        optical,physical=packed_material(material,(side,(side-24)//2),fractures)
    ridge.pop('walls', None)
    ridge['fractures'] = install(fractures, left + gw + 20, True)
    ridge['stoneColour']=install(optical,W-side-9,True)
    top+=optical.shape[0]+20
    ridge['stoneBump']=install(physical,W-side-9,True)
    ridge['bedrockOrigin']=[ox,oy]
    ridge['bedrockPatch']=encode(patch,'WEBP',lossless=True,method=4)
    return ridge


def main():
    demfile,detailfile,material,dest=map(Path,sys.argv[1:])
    path=dest/'岩脊侧光.js'
    ridge=load_asset(path)
    size=decode(ridge['atlas']).size
    augment(ridge,size,np.asarray(Image.open(demfile).convert('F')),
                        np.asarray(Image.open(detailfile).convert('F')),material,dest)
    path.write_text('WangyuanAssets.ridgeSun='+json.dumps(ridge,separators=(',',':'))+';\n')


if __name__=='__main__':main()
