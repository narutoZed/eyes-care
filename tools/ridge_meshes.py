"""Prepare sparse 4 m lidar mesh inserts for the visible cliff bands, welded to both base meshes."""
import base64,json,sys,io
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates
from lake_basin import INNER,SCALE,DATUM,sample,local,smooth

def decode(asset,key):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(asset[key].split(',')[1])))).astype('float32')

def main():
    raw,dest=map(Path,sys.argv[1:])
    lidar=np.asarray(Image.open(raw).convert('F'))
    def read(name):return json.loads((dest/name).read_text().split('=',1)[1].strip()[:-1])
    parents=[read('林岬地表.js'),read('提顿地形.js')]
    chunks=[]
    for layer,ground in enumerate(parents):
        comp=decode(ground,'dem');z=ground['elevationOffset']+(comp[:,:,0]*256+comp[:,:,1])*ground['elevationUnit']
        h,w=z.shape;step=ground['step']
        # Map the directly visible upper slopes into coarse rectangular patches.
        # Score by actual projected area so unseen backs are not loaded at zoom.
        bins={}
        for theta in np.linspace(-.78,.78,940):
            d=np.arange(65,1760,1.5);x=d*np.tan(theta)
            coords=[(d-ground['near'])/step,(x-ground['xmin'])/step]
            y=map_coordinates(z,coords,order=1,prefilter=False,mode='constant',cval=-40)
            slope=(y-1.68)/d;prior=np.r_[-1,np.maximum.accumulate(slope)[:-1]]
            for j in np.flatnonzero((slope>prior+.00035)&(y>48)&(d>225)):
                bx=int(np.floor(x[j]/32))*32;bd=int(d[j]//32)*32
                if layer and INNER[0]<=bx<INNER[1] and INNER[2]<=bd<INNER[3]:continue
                bins[bx,bd]=bins.get((bx,bd),0)+min(.013,slope[j]-prior[j])
        selection=[];sectors={}
        for (bx,bd),score in sorted(bins.items(),key=lambda it:-it[1]):
            az=int(np.floor(np.arctan2(bx+16,bd+16)/.11))
            if sectors.get(az,0)>=7:continue
            if bx<ground['xmin'] or bx+32>ground['xmax'] or bd<ground['near'] or bd+32>ground['far']:continue
            xx,dd,e,n=local((bx,bx+32,bd,bd+32),.5)
            measured=sample(lidar,e,n,-9999)
            if np.mean(measured>0)<.995:continue
            old=map_coordinates(z,[(dd-ground['near'])/step,(xx-ground['xmin'])/step],order=1,prefilter=False)
            fine=(measured-DATUM)*SCALE
            if np.percentile(abs(fine-old),95)>4:continue
            rim=np.minimum.reduce([xx-bx,bx+32-xx,dd-bd,bd+32-dd])
            fine=old+(fine-old)*smooth(.0,2.,rim)
            depth=np.int16(np.clip(np.rint((fine-old)*1536),-32768,32767))
            chunks.append({'range':bool(layer),'x':bx,'d':bd,
                'offsets':base64.b64encode(depth.astype('<i2').tobytes()).decode()})
            sectors[az]=sectors.get(az,0)+1;selection.append((bx,bd))
            if len(selection)>=60:break
    (dest/'精细岩脊.js').write_text('WangyuanAssets.ridgeTiles='+json.dumps(chunks,separators=(',',':'))+';\n')
    print('4 m cliff inserts',len(chunks),'near/far',sum(not t['range'] for t in chunks),sum(t['range'] for t in chunks))
if __name__=='__main__':main()
