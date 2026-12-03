"""Bake a front-facing material sample from Mountainside's actual UV-mapped triangles.
Usage: python3 tools/scan_relief.py <mountainside folder> <src/实景>
The near outcrops still load the actual scanned meshes in addition to this material.
"""
import json,sys,base64,io
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt,gaussian_filter,map_coordinates

def main():
    path,dest=map(Path,sys.argv[1:]);g=json.loads((path/'scene.gltf').read_text())
    buf=(path/g['buffers'][0]['uri']).read_bytes()
    def read(id):
        a=g['accessors'][id];v=g['bufferViews'][a['bufferView']]
        dtype={5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']];k={'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]
        return np.frombuffer(buf,dtype=dtype,count=a['count']*k,offset=v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,k)
    m=g['meshes'][0]['primitives'][0];verts=read(m['attributes']['POSITION']);uv=read(m['attributes']['TEXCOORD_0'])
    ids=read(m['indices']).reshape(-1,3);tri=verts[ids];cross=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    area=np.maximum(cross[:,2],0);rng=np.random.default_rng(9129);p=rng.choice(len(tri),size=1650000,p=area/area.sum())
    r=np.sqrt(rng.random(len(p)));s=rng.random(len(p));bw=np.stack([1-r,r*(1-s),r*s],axis=-1).astype('float32')
    pos=np.einsum('ijk,ij->ik',tri[p],bw);st=np.einsum('ijk,ij->ik',uv[ids[p]],bw)
    # Use only the central rock wall, away from the scan's unobserved boundary.
    size=704;u=(pos[:,0]+2.74)/5.4;v=(7.05-pos[:,1])/4.55;valid=(u>=0)&(u<1)&(v>=0)&(v<1)
    pix=(v[valid]*size).astype(int)*size+(u[valid]*size).astype(int);depth=pos[valid,2]
    order=np.lexsort((-depth,pix));px,first=np.unique(pix[order],return_index=True);take=order[first]
    z=np.zeros(size*size);z[px]=depth[take];coords=np.zeros((size*size,2));coords[px]=st[valid][take]
    missing=np.ones(size*size,bool);missing[px]=False
    nearest=distance_transform_edt(missing.reshape(size,size),return_distances=False,return_indices=True)
    z=z.reshape(size,size)[tuple(nearest)];coords=coords.reshape(size,size,2)[tuple(nearest)]
    im=np.asarray(Image.open(path/'colour.webp').convert('L'));h,w=im.shape
    tone=map_coordinates(im,[coords[:,:,1]*(h-1),coords[:,:,0]*(w-1)],order=1).astype(float)
    gx=np.gradient(gaussian_filter(z,1.65),5.4/size,axis=1);gy=np.gradient(gaussian_filter(z,1.65),4.55/size,axis=0)
    out=np.stack([.5+.012*(tone-gaussian_filter(tone,31)),.5+.34*np.tanh(gx),.5+.34*np.tanh(gy)],axis=-1)
    for axis in [0,1]:
        out=np.swapaxes(out,0,axis);rim=(out[0]-out[-1])*.5
        for i in range(39):out[i]-=rim*(1-i/39)**2;out[-1-i]+=rim*(1-i/39)**2
        out=np.swapaxes(out,0,axis)
    f=io.BytesIO();Image.fromarray(np.uint8(np.clip(out,0,1)*255)).save(f,'WEBP',quality=95,method=5)
    data='data:image/webp;base64,'+base64.b64encode(f.getvalue()).decode()
    (dest/'扫描岩理.js').write_text('WangyuanAssets.cliffRelief='+json.dumps(data)+';\n')

if __name__=='__main__':main()
