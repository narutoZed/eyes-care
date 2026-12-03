"""Build the Jenny Lake vegetation detail from a north-up 1 m NAIP crop.

Usage: python slope_cover.py mosaic.jpg src/实景
Input: EPSG:3857 on the lake_basin datum, ground offsets (-6800,-5400) to
(-800,3000), 6000 x 8400 pixels. Near its footprint boundary the original
forest map takes over. The tile at the end holds the existing grass material.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from lake_basin import ANGLE, SCALE, EYE_E, EYE_N, encode, smooth


def main(source, dest):
    image=np.asarray(Image.open(source).convert('RGB'))
    if image.shape[:2]!=(8400,6000):
        raise ValueError('Expected 6000 x 8400 NAIP mosaic at 1 m ground spacing')
    left,near,right,far=-276,114,276,564
    step=.18
    xs=np.arange(left,right+.01,step,dtype='float32')
    ds=np.arange(near,far+.01,step,dtype='float32')
    field=np.empty((len(ds),len(xs),3),'float32')
    for j in range(0,len(ds),72):
        x=xs[None,:];d=ds[j:j+72,None]
        e=EYE_E+(x*np.cos(ANGLE)+d*np.sin(ANGLE))/SCALE
        n=EYE_N+(-x*np.sin(ANGLE)+d*np.cos(ANGLE))/SCALE
        coords=[3000-n-.5,e+6800-.5]
        for k in range(3):
            field[j:j+72,:,k]=map_coordinates(image[:,:,k],coords,order=1,mode='constant',cval=0,prefilter=False)/255.
    red,green,blue=field.transpose(2,0,1)
    lum=.26*red+.62*green+.12*blue
    broad=gaussian_filter(lum,9.)
    contrast=np.log(np.maximum(.03,lum)/np.maximum(.035,broad))
    live=(green-.54*red-.46*blue)/np.maximum(.13,lum)
    plant=smooth(.032,.207,live)*(1-.84*smooth(.47,.75,lum))
    # Dark, green patches in otherwise open sward are likely woody cover.
    woody=plant*smooth(-.11,.30,-contrast+.37*(.38-lum))
    tone=np.clip(.49+1.20*contrast+.25*(broad-.35),0,1)
    land=np.uint8(np.rint(255*np.stack([plant,woody,tone],axis=-1)))
    floor=json.loads((dest/'林地表层.js').read_text().split('=',1)[1].strip()[:-1])
    tile=np.asarray(Image.open(io.BytesIO(base64.b64decode(floor['grassSurvey'].split(',')[1]))).convert('RGB'))
    pad=8;h,w=land.shape[:2];th,tw=tile.shape[:2]
    atlas=np.empty((h+th+4*pad,w,3),'uint8');atlas[:h]=land
    atlas[h:]=128;atlas[h:h+pad]=land[-1:]
    atlas[h+pad:h+th+3*pad,:tw+2*pad]=np.pad(tile,((pad,pad),(pad,pad),(0,0)),mode='wrap')
    result=dict(bounds=[left,near,right-left,far-near],rows=h,portion=h/atlas.shape[0],
                tile=[pad/w,(h+2*pad)/atlas.shape[0],tw/w,th/atlas.shape[0]],
                atlas=encode(atlas,'WEBP',quality=87,method=4))
    (dest/'草坡植被分布.js').write_text('WangyuanAssets.slopeCover='+json.dumps(result,separators=(',',':'))+';\n')


if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
