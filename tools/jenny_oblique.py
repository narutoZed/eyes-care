"""Bake colour, visibility and calibration of two oblique Teton surveys.
Usage: python3 jenny_oblique.py dem.tif flight.jpg range.jpg src/实景
Inputs are the original Carsten Steger 'Aerial image of Jenny Lake (view from
the east)' and Acroterion 'Symmetry St John Rockchuck GTNP1', CC BY-SA 4.0.
Camera poses fit the 3DEP skyline, and the lake outline in the aerial image.
"""
import json,sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, minimum_filter, median_filter
from lake_basin import EYE_E,EYE_N,HEADING,SCALE,DATUM,encode


def survey(dem,path,flight):
    img=Image.open(path).convert('RGB')
    w=850;h=535 if flight else 491
    if img.size!=((5400,3400) if flight else (3888,2245)):raise ValueError(str(path))
    if flight:
        origin=np.array([(-110.669730+110.7069)*111319.5*np.cos(np.radians(43.7832))-53.2615,
                         (43.777194-43.7832)*111319.5+125.7823,3294.6811])
        hd,pt,roll=np.radians([250.847736,-6.21764043,1.66820185]);f=1127.56144
        top,bottom=35,435
    else:
        origin=np.array([-539.208859,698.797551,2070.67399])
        hd,pt,roll=np.radians([249.113262,13.3764918,-.229459282]);f=650.188047
        top,bottom=180,398
    forward=np.array([np.sin(hd)*np.cos(pt),np.cos(hd)*np.cos(pt),np.sin(pt)])
    right=np.array([np.cos(hd),-np.sin(hd),0]);up=np.cross(right,forward)
    axes=np.array([right*np.cos(roll)-up*np.sin(roll),up*np.cos(roll)+right*np.sin(roll),forward])
    ny,nx=dem.shape;j,i=np.mgrid[:ny,:nx]
    e=(i+.5)*18000/nx-17000;n=8000-(j+.5)*20000/ny
    relative=[e-origin[0],n-origin[1],dem-origin[2]]
    xx,yy,zz=[sum(row[k]*relative[k] for k in range(3)) for row in axes]
    u=w/2+f*xx/zz;v=h/2-f*yy/zz
    # Compute depth in source-camera space before removing the source sky,
    # water and meadows in front of the mountain. Only surface samples survive.
    ww,hh=w*2,h*2;depth=np.full((hh,ww),np.inf,'float32')
    inside=(zz>1800)&(u>=0)&(u<w)&(v>=0)&(v<h)
    np.minimum.at(depth,((v[inside]*2).astype(int),(u[inside]*2).astype(int)),zz[inside])
    valid=np.isfinite(depth);ix=distance_transform_edt(~valid,return_distances=False,return_indices=True)
    depth=median_filter(depth[tuple(ix)],size=3)
    skyline=minimum_filter(np.argmax(valid,axis=0),size=5)
    Y,X=np.mgrid[:hh,:ww]
    if flight:
        edge=np.array([[0,354],[115,357],[149,385],[192,374],[300,371],[410,368],[485,365],[512,373],[568,368],[607,374],[630,384],[675,394],[735,407],[795,424],[849,438]])
    else:
        edge=np.array([[0,381],[180,387],[298,394],[427,394],[610,396],[849,389]])
    lower=np.interp(X[0]/2,edge[:,0],edge[:,1])*2
    mask=np.clip((Y-skyline-15)/28,0,1)*np.clip((lower-Y-12)/24,0,1)*np.clip((np.minimum(X,ww-1-X)-6)/54,0,1)
    q=np.uint16(np.clip(depth*2,0,65535));buf=np.stack([q>>8,q&255,np.uint8(255*mask)],axis=-1).astype('uint8')[2*top:2*bottom]
    crop=img.crop((0,round(top*img.height/h),img.width,round(bottom*img.height/h)))
    rgb=np.asarray(crop.resize((4096,round((bottom-top)*4096/w)),Image.Resampling.LANCZOS),dtype='float32')/255
    lum=.26*rgb[:,:,0]+.60*rgb[:,:,1]+.14*rgb[:,:,2]
    if flight:
        # Distant blue path radiance in the actual flight. Keep variations
        # between rock plates, but take the forest hue from the registered survey.
        rgb=rgb-np.array([.012,.055,.098]);rgb=np.maximum(.004,rgb)*1.04
        rgb=.55*rgb+.45*np.maximum(.005,lum[:,:,None]-.051)
    else:
        rgb=rgb*.91+np.array([.032,.043,.057])
        rgb=.69*rgb+.31*lum[:,:,None]
    heading=np.radians(HEADING)
    basis=np.array([[np.cos(heading),0,-np.sin(heading)],[-np.sin(heading),0,-np.cos(heading)],[0,1,0]])/SCALE
    off=np.array([EYE_E,EYE_N,DATUM])-origin
    info=dict(rows=(axes@basis).tolist(),translation=(axes@off).tolist(),lens=[f/w,f/h],h=h,top=top,bottom=bottom)
    return info,np.uint8(np.clip(rgb*255,0,255)),buf


def main():
    d,flight,rock,dest=map(Path,sys.argv[1:]);dem=np.asarray(Image.open(d).convert('F'))
    images=[survey(dem,flight,True),survey(dem,rock,False)]
    colour=np.concatenate([it[1] for it in images],axis=0);visibility=np.concatenate([it[2] for it in images],axis=0)
    height=sum(v['bottom']-v['top'] for v,_,_ in images);offset=0
    for info,_,_ in images:
        # Map the source's full upright UV into its cropped band in the atlas.
        info['band']=[info['h']/height,1-(offset+info['h']-info['top'])/height]
        length=info['bottom']-info['top'];info['limits']=[1-(offset+length)/height,1-offset/height];offset+=length
    data={'views':[it[0] for it in images],'colour':encode(colour,'WEBP',quality=94,method=5),'visibility':encode(visibility,'PNG',optimize=True)}
    (dest/'珍妮湖岩壁.js').write_text('WangyuanAssets.basinFaces='+json.dumps(data,separators=(',',':'))+';\n')


if __name__=='__main__':main()
