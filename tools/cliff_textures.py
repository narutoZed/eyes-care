"""Prepare the real cliff scans' albedo/AO and tangent normal maps (CC0)."""
from pathlib import Path
import sys,json
from scipy.spatial import cKDTree
import numpy as np
from PIL import Image

for name in ['mountainside','rock_face_01','rock_face_02']:
    base=Path(sys.argv[1])/name
    def read(role):
        return Image.open(next((base/'textures').glob('*_'+role+'_2k.jpg'))).convert('RGB').resize((1280,1280),Image.Resampling.LANCZOS)
    colour=np.asarray(read('diff'),dtype=float)
    ao=np.asarray(read('arm'),dtype=float)[:,:,0]/255
    Image.fromarray(np.uint8(np.clip(colour*(.70+.30*ao[:,:,None]),0,255))).save(base/'colour.webp',quality=92,method=5)
    read('nor_gl').save(base/'normal.webp',quality=95,method=5)

    # UV islands duplicate vertices at the same physical location. Weld them
    # only for the boundary calculation; keep every original UV in the model.
    g=json.loads((base/'scene.gltf').read_text());buf=(base/g['buffers'][0]['uri']).read_bytes()
    prim=g['meshes'][0]['primitives'][0]
    def accessor(idx):
        a=g['accessors'][idx];v=g['bufferViews'][a['bufferView']]
        dtype={5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']];k={'SCALAR':1,'VEC3':3}[a['type']]
        return np.frombuffer(buf,dtype=dtype,count=a['count']*k,offset=v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,k)
    pos=accessor(prim['attributes']['POSITION'])
    unique,remap=np.unique(np.rint(pos*10000).astype('int32'),axis=0,return_inverse=True)
    tris=remap[accessor(prim['indices']).reshape(-1,3)]
    edges=np.concatenate([tris[:,[0,1]],tris[:,[1,2]],tris[:,[2,0]]])
    edges,count=np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
    rim=np.unique(edges[count==1])
    if len(rim):
        dist=cKDTree(unique[rim]/10000.).query(pos)[0]
        t=np.clip(dist/(.145*np.ptp(pos[:,1])),0,1)
        amount=1-t*t*(3-2*t)
    else:amount=np.zeros(len(pos))
    (base/'rim.u8').write_bytes(np.uint8(np.rint(amount*255)).tobytes())
