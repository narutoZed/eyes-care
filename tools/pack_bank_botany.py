"""Pack the bank's local plant and terrain samples (Pillow, SciPy, NumPy).

Usage: python3 pack_bank_botany.py <input directory> <src/实景>
Inputs: the PNG depth slices and specimens.json from bake_bank_specimens.mjs;
Poly Haven 2k Diffuse, nor_gl and AO JPEGs named asset-map.jpg for grass_ground,
forrest_ground_03, sparse_grass and rocky_terrain_03; the original 8k tonemapped
Wildflower Field panorama as wildfield-original.jpg. The desktop app loads the
finished resources offline. See the scene credits for sources and authors.
"""
from pathlib import Path
import sys, io, base64, json
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

p, dest = map(Path,sys.argv[1:])
dest.mkdir(parents=True,exist_ok=True)
assets=p
info=json.loads((p/'specimens.json').read_text())[:12];cell=288;cols=6;rows=6
out=Image.new('RGBA',(cols*cell,rows*cell))
for i,v in enumerate(info):
 for j in range(3):
  im=Image.open(p/f'specimen-{i}-{j}.png').convert('RGBA')
  a=np.array(im.resize((cell-4,cell-4),Image.Resampling.LANCZOS))
  valid=a[:,:,3]>30
  if valid.any():
   ix=distance_transform_edt(~valid,return_distances=False,return_indices=True)
   a[:,:,:3]=np.where(valid[:,:,None],a[:,:,:3],a[:,:,:3][ix[0],ix[1]])
  out.paste(Image.fromarray(a),((i%cols)*cell+2,(i//cols*3+j)*cell+2))
f=io.BytesIO();out.save(f,'WEBP',quality=94,method=6,alpha_quality=100,exact=True)
data={'forms':info,'atlas':'data:image/webp;base64,'+base64.b64encode(f.getvalue()).decode()}
(dest/'林坡草木样本.js').write_text('WangyuanAssets.bankPlants='+json.dumps(data,separators=(',',':'))+';\n')

def uri(im,fmt='WEBP',**opts):
 f=io.BytesIO();im.save(f,fmt,**opts);return 'data:image/'+fmt.lower()+';base64,'+base64.b64encode(f.getvalue()).decode()
data={}
for n in ['grass_ground','forrest_ground_03','sparse_grass']:
 def plane(k):return np.array(Image.open(assets/(n+'-'+k+'.jpg')).convert('RGB').resize((1024,1024),Image.Resampling.LANCZOS))
 c=plane('Diffuse')/255.;nm=plane('nor_gl')/127.5-1;ao=plane('AO')[:,:,0]/255.
 # Keep the source albedo and relief separate: alpha carries local microrelief for the ground shader.
 surf=np.uint8(np.clip(c*(.72+.28*ao[:,:,None])*255,0,255))
 data[n]=uri(Image.fromarray(surf),quality=93)
 data[n+'Relief']=np.uint8(np.clip(.50+.44*(-nm[:,:,0]*.74+nm[:,:,1]*.56)+.28*(ao-.86),0,1)*255)
rel=np.stack([data.pop(k+'Relief') for k in ['grass_ground','forrest_ground_03','sparse_grass']],axis=2)
data['relief']=uri(Image.fromarray(rel),quality=94)


def encode_array(array):
    return uri(Image.fromarray(np.uint8(np.clip(array,0,255))),quality=94,method=5)

s=data
def tile(name):
 return np.asarray(Image.open(p/('rocky_terrain_03-'+name+'.jpg')).convert('RGB').resize((1536,1536),Image.Resampling.LANCZOS),dtype=np.float32)
raw=tile('Diffuse');norm=tile('nor_gl')/127.5-1;ao=tile('AO')[:,:,0]/255.
light=.81+.19*ao+.23*(-.74*norm[:,:,0]+.56*norm[:,:,1]);s['shelves']=encode_array(raw*light[:,:,None])
# An oblique tile of small, photographed stems for grazing-angle grass. Tile
# boundaries receive the same overlapping tufts as the interior.
N=1024;R=np.random.default_rng(50703)
base=np.asarray(Image.open(p/'grass_ground-Diffuse.jpg').resize((N,N)),dtype=float)
base=base*np.array([.86,1.04,.82])+[5,14,6]
surface=Image.fromarray(np.uint8(np.clip(base,0,255))).convert('RGBA')
stamps=[]
for id in [6,7,8,9,10,11]:
 plant=Image.new('RGBA',(320,320))
 for j in range(3):plant=Image.alpha_composite(plant,Image.open(p/f'specimen-{id}-{j}.png').convert('RGBA'))
 plant_pixels=np.array(plant);rgb=plant_pixels[:,:,:3].astype(float)/255
 # Dry glumes catch the sky; the bottom of the stand remains darker.
 gain=np.linspace(1.16,.81,320)[:,None,None]
 plant_pixels[:,:,:3]=np.uint8(np.clip((rgb**.75*np.array([.95,1.01,.76])+.044)*gain*255,0,255))
 stamps.append(Image.fromarray(plant_pixels))
field=gaussian_filter(R.random((N,N)).astype('float32'),25,mode='wrap');field=(field-field.min())/(field.max()-field.min())
points=[]
for j in range(12000):
 x,y=R.integers(0,N,2); th=field[y,x]
 if R.random()>.41+.64*th:continue
 ht=int(R.uniform(14,31)*(.73+.66*th));width=int(ht*R.uniform(1.14,1.98))
 idx=int(R.integers(0,3));idx=(3+int(R.integers(0,3))) if th>.74 and R.random()<.07 else idx
 for yy in [y-1024,y,y+1024]:
  if yy+5<0 or yy-ht>1023:continue
  points.append((yy,int(x),idx,width,ht,R.random()<.5))
for y,x,k,w,h,flip in sorted(points):
 im=stamps[k].resize((w,h),Image.Resampling.LANCZOS)
 if flip:im=im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
 for xx in [x-w//2,x-w//2-N,x-w//2+N]:
  if -w<xx<N:surface.alpha_composite(im,(xx,y-h))
s['sward']=encode_array(np.asarray(surface.convert('RGB')))

src=np.asarray(Image.open(p/'wildfield-original.jpg').convert('RGB'))
H,W=src.shape[:2]
def field(az,wide,near,far,size):
 x,z=np.meshgrid(np.linspace(-wide/2,wide/2,size),np.linspace(far,near,size))
 u=(az+np.arctan2(x,z)/(2*np.pi))%1;v=.50+np.arctan2(1.35,np.hypot(x,z))/np.pi
 rgb=np.stack([map_coordinates(src[:,:,k],[v*H,u*W],order=1,mode='nearest',prefilter=False) for k in range(3)],axis=-1).astype('float32')
 # Bring the photographed shadow into a diffuse-albedo range, retaining
 # natural leaf and blossom colour variation; illumination is applied on the hill.
 rgb=(rgb/255)**.77*np.array([1.15,1.04,.88])*255
 rgb+=np.array([3,5,1]);rgb-=.54*(gaussian_filter(rgb,(39,39,0))-rgb.mean(axis=(0,1)))
 for axis in [0,1]:
  rgb=np.swapaxes(rgb,0,axis)
  seam=.5*(rgb[0]-rgb[-1])
  for k in range(54):
   q=(1-k/54)**2;rgb[k]-=seam*q;rgb[-1-k]+=seam*q
  rgb=np.swapaxes(rgb,0,axis)
 im=Image.fromarray(np.uint8(np.clip(rgb,0,255)));f=io.BytesIO();im.save(f,'WEBP',quality=96,method=5)
 return 'data:image/webp;base64,'+base64.b64encode(f.getvalue()).decode()
a=data
a['clover']=field(.60,3.7,2.0,5.0,1200);a['grassSurvey']=field(.081,2.15,2.8,6.4,960)
(dest/'林地表层.js').write_text('WangyuanAssets.bankFloor='+json.dumps(a,separators=(',',':'))+';\n')
