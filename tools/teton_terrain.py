"""Build the lake's offline Teton terrain from co-registered USGS exports.

Inputs are a floating-point bare-earth DEM (metres) and an RGB NAIP orthophoto.
Use the same EPSG:3857 bounding box for both, relative to -110.7069, 43.7832:
local east [-17000, 1000], north [-12000, 8000] metres. Divide offsets by
cos(latitude) before adding them to the Mercator origin. Raster rows face north.
Example: python3 tools/teton_terrain.py dem.tif aerial.jpg diffuse.jpg normal.jpg turnout.jpg src/实景
Diffuse and OpenGL normals: Poly Haven Marble Cliff 02 (Amal Kumar, CC0).
Turnout panorama: Daniel Mayer / Hike395, CC BY-SA 3.0, Commons original
SHA-1 0f0cb8e073f2ee99802b20c8826d2911f144d896. See src/实景/来源.html.
DEM and color services are linked there as well. Requires Pillow, NumPy and SciPy. The desktop app reads only the built assets.
"""
import argparse
import base64
import io
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from lake_basin import build


def uri(image, fmt, **options):
    output = io.BytesIO()
    image.save(output, format=fmt, **options)
    return 'data:image/' + fmt.lower() + ';base64,' + base64.b64encode(output.getvalue()).decode()


def rock_face(pano, bounds):
    # Only interior rock faces enter the material. Remove the photographed
    # overall exposure and blend opposite edges before repeating in world space.
    img=pano.crop(bounds).convert('L').resize((768,768),Image.Resampling.LANCZOS)
    x=np.asarray(img,dtype=np.float32)
    signal=x-.66*gaussian_filter(x,30)-.34*gaussian_filter(x,82)
    signal=np.clip(.5+signal/(np.std(signal)*4.2),0,1)
    for axis in [0,1]:
        signal=np.swapaxes(signal,0,axis)
        rim=(signal[0]-signal[-1])*.5
        for i in range(42):
            w=(1-i/42)**2
            signal[i]-=rim*w;signal[-1-i]+=rim*w
        signal=np.swapaxes(signal,0,axis)
    return np.uint8(np.clip(signal,0,1)*255+.5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ['elevation','photo','diffuse','normal','turnout','dest']:
        parser.add_argument(arg,type=Path)
    args = parser.parse_args()
    image=Image.open(args.photo).convert('RGB')
    # Pack local surface contrast and the two tangent-space normal components
    # of Poly Haven Marble Cliff 02 into one mipmapped texture.
    plane = np.asarray(Image.open(args.diffuse).convert('L').resize((768,768)),dtype=np.float32)
    normal = np.asarray(Image.open(args.normal).convert('RGB').resize((768,768)))
    contrast = (plane-gaussian_filter(plane,22,mode='wrap'))*.011
    relief = (normal[:,:,0].astype(float)-128)*.0018-(normal[:,:,1].astype(float)-128)*.0012
    packed_rock = np.round(255*np.clip(.5+contrast+relief,0,1)).astype('uint8')
    pano=Image.open(args.turnout)
    if pano.size != (12836,1137):
        raise ValueError('Expected the full Cathedral Group Turnout panorama')
    face_a=rock_face(pano,(2390,433,2805,600))
    face_b=rock_face(pano,(5875,457,6320,611))
    rock=np.stack([packed_rock,face_a,face_b],axis=2)
    materials={'cliff':uri(Image.fromarray(rock),'WEBP',quality=94,method=5),
               'ortho':uri(image.resize((3780,4200),Image.Resampling.LANCZOS),'WEBP',quality=88,method=5)}
    build(args.elevation,args.photo,args.dest,materials)


if __name__ == '__main__':
    main()
