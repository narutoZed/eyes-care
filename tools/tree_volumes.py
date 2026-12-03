"""Reduce high-resolution botanical glTFs to directional 3D foliage volumes.

Usage: python3 tree_volumes.py <prepared model folders> <src/实景>
Inputs are the textured Poly Haven Fir Tree 01, Pine Sapling Medium and Tree
Small 02 glTFs prepared for this project. Each has tree.gltf, geometry.bin
and source textures including foliage.png with original leaf coverage.
"""
from pathlib import Path
import base64
import io
import json
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, shift

def branch_mesh(parts, budget):
    """Cluster the source wood triangles, retaining smaller forks at close range."""
    pos,norm,rgb,idx=map(np.concatenate,zip(*parts))
    for grid in [220,159,112,81,62,46,34,27,20,16,12]:
        cell=np.floor(pos*grid+.5).astype(int)
        _,remap=np.unique(cell,axis=0,return_inverse=True)
        tri=remap[idx]
        tri=tri[(tri[:,0]!=tri[:,1])&(tri[:,1]!=tri[:,2])&(tri[:,0]!=tri[:,2])]
        # Remove duplicate coincident triangles after merging branch seams.
        _,take=np.unique(np.sort(tri,axis=1),axis=0,return_index=True)
        tri=tri[take]
        if len(tri)<=budget:break
    used,index=np.unique(tri,return_inverse=True)
    count=np.bincount(remap)
    def mean(values):return np.column_stack([np.bincount(remap,weights=v)[used]/count[used] for v in values.T])
    xyz=mean(pos);nr=mean(norm);nr/=np.maximum(.01,np.linalg.norm(nr,axis=1,keepdims=True))
    enc=lambda a:base64.b64encode(a.tobytes()).decode()
    return {'p':enc(np.rint(xyz*16000).astype('<i2')), 'n':enc(np.rint(nr*127).astype('i1')),
            'rgb':enc(np.uint8(np.clip(mean(rgb),0,255))), 'idx':enc(index.astype('<u2'))}


def bake(folder,res,seed):
    doc=json.loads((folder/'tree.gltf').read_text())
    buffer=(folder/doc['buffers'][0]['uri']).read_bytes()
    def read(idx):
        a=doc['accessors'][idx];v=doc['bufferViews'][a['bufferView']]
        dtype=np.dtype({5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']])
        k={'VEC3':3,'VEC2':2,'SCALAR':1}[a['type']]
        return np.ndarray((a['count'],k),dtype,buffer,
                          v.get('byteOffset',0)+a.get('byteOffset',0),(v.get('byteStride',k*dtype.itemsize),dtype.itemsize))
    primitives=doc['meshes'][0]['primitives']
    lo=np.min([doc['accessors'][q['attributes']['POSITION']]['min'] for q in primitives],axis=0)
    hi=np.max([doc['accessors'][q['attributes']['POSITION']]['max'] for q in primitives],axis=0)
    voxel=(hi[1]-lo[1])/res;lo-=2*voxel
    nx,ny,nz=np.ceil((hi-lo)/voxel).astype(int)+2
    shape=(nz,ny,nx);n=nx*ny*nz
    mass=np.zeros(n,'float32');wood=np.zeros(n,'float32');colour=np.zeros((3,n),'float32')
    rng=np.random.default_rng(seed)
    wood_parts=[];vertex_offset=0
    for q in primitives:
        pos=read(q['attributes']['POSITION']);uv=read(q['attributes']['TEXCOORD_0']);indices=read(q['indices']).reshape(-1,3)
        tri=pos[indices]
        area=.5*np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]),axis=1)
        area=area.astype('float64');total=area.sum()
        if total<=0:continue
        material=doc['materials'][q['material']];is_leaf=material.get('alphaMode')=='MASK'
        texture_id=material['pbrMetallicRoughness']['baseColorTexture']['index']
        uri=doc['images'][doc['textures'][texture_id]['source']]['uri']
        tex=np.asarray(Image.open(folder/uri).convert('RGBA'));th,tw=tex.shape[:2]
        if not is_leaf:
            trunk_pos=(pos-np.array([0.,lo[1]+2*voxel,0.]))/(res*voxel)
            trunk_rgb=tex[(uv[:,1]*th).astype(int)%th,(uv[:,0]*tw).astype(int)%tw,:3]
            wood_parts.append((trunk_pos,read(q['attributes']['NORMAL']),trunk_rgb,indices.astype(np.int64)+vertex_offset))
            vertex_offset+=len(pos)
        count=min(3600000,max(60000,round(total/voxel**2*(38 if is_leaf else 55))))
        weight=total/count/voxel**2
        probability=area/total
        for start in range(0,count,230000):
            k=min(230000,count-start);part=rng.choice(len(area),size=k,p=probability)
            a=np.sqrt(rng.random(k));b=rng.random(k)
            bary=np.stack([1-a,a*(1-b),a*b],axis=1).astype('float32')
            points=np.einsum('ijk,ij->ik',tri[part],bary)
            st=np.einsum('ijk,ij->ik',uv[indices[part]],bary)
            rgba=tex[(st[:,1]*th).astype(int)%th,(st[:,0]*tw).astype(int)%tw]
            alpha=rgba[:,3]/255 if is_leaf else np.ones(k)
            xyz=np.floor((points-lo)/voxel).astype(int)
            ids=xyz[:,0]+nx*(xyz[:,1]+ny*xyz[:,2]);w=weight*alpha
            mass+=np.bincount(ids,weights=w,minlength=n).astype('float32')
            if not is_leaf:wood+=np.bincount(ids,weights=w,minlength=n).astype('float32')
            for ch in range(3):colour[ch]+=np.bincount(ids,weights=w*rgba[:,ch],minlength=n).astype('float32')
        del tri
    ratio=wood/np.maximum(mass,.00001)
    albedo=np.moveaxis((colour/np.maximum(mass,.00001)).reshape(3,*shape),0,-1)
    mass=mass.reshape(shape);ratio=ratio.reshape(shape)
    # A ray encounters only a fraction of the two-sided leaf area. Wood is
    # opaque; needles have open air between them even inside a single voxel.
    density=np.minimum(1.,1-np.exp(-mass*(1.09*(1-ratio)+.16*ratio)))
    coarse=gaussian_filter(density,1.7)
    dz,dy,dx=np.gradient(coarse);norm=np.sqrt(dx*dx+dy*dy+dz*dz+.0016)
    normals=np.stack([-dx/norm,-dy/norm,-dz/norm],axis=-1)
    shelter=np.zeros_like(density)
    for length in [2.,5.,10.,19.]:
        for x,z in [(-.48,.40),(.55,.32),(0,-.68)]:
            shelter+=shift(coarse,(-z*length,-.75*length,-x*length),order=1,prefilter=False,mode='constant')/12
    sky=np.clip(1-.91*shelter,.29,1)
    # Store density-weighted pigment and direction. This avoids colour fringes
    # when trilinear filtering interpolates between needles and clear air.
    a=density[:,:,:,None]
    colour_grid=np.concatenate([albedo*a,np.rint(255*a)],axis=-1)
    light_grid=np.concatenate([(normals*.5+.5)*a,(sky[:,:,:,None]*a)],axis=-1)*255
    # Sample exposed, real foliage cells for a thin outer layer of textured
    # sprays. It supplies distinct leaf edges once a crown is close enough.
    openness=(sky**2)*density*(1-ratio)
    openness*=np.clip((density-coarse)*3+.48,.025,1.35)
    flat=openness.flatten().astype(float);count=min(1400,np.count_nonzero(flat))
    selected=rng.choice(len(flat),size=count,replace=False,p=flat/flat.sum())
    iz,iy,ix=np.unravel_index(selected,shape)
    sites=np.column_stack([ix+.5,iy+.5,iz+.5])/res
    sites+=(lo-np.array([0.,lo[1]+2*voxel,0.]))/(res*voxel)
    # Packed centres are in normalised tree coordinates, including real crown lean.
    shoot_data=base64.b64encode(np.rint(sites*16000).astype('<i2').tobytes()).decode()
    light_data=base64.b64encode(np.uint8(sky[iz,iy,ix]*255).tobytes()).decode()
    broad='small_02' in folder.name
    source=(folder if broad else folder.parent/'fir_tree_011')/'foliage.png'
    sample=Image.open(source).convert('RGBA').crop((49,178,438,520) if broad else (313,404,652,805))
    f=io.BytesIO();sample.save(f,'WEBP',quality=96,method=4,exact=True)
    tips={'centres':shoot_data,'sky':light_data,'map':'data:image/webp;base64,'+base64.b64encode(f.getvalue()).decode()}
    def atlas(grid):
        columns=int(np.ceil(np.sqrt(nz*ny/nx)));rows=(nz+columns-1)//columns
        image=np.zeros((rows*ny,columns*nx,4),'uint8');g=np.uint8(np.clip(grid+.5,0,255))
        for z in range(nz):
            j,i=divmod(z,columns);image[j*ny:(j+1)*ny,i*nx:(i+1)*nx]=g[z]
        # Optical channels are data, so never put them in browser-premultiplied
        # alpha. Serialize as paired RGB PNG tiles with fully opaque alpha.
        rgb=np.concatenate([image[:,:,:3],np.repeat(image[:,:,3:4],3,axis=2)],axis=1)
        stream=io.BytesIO();Image.fromarray(rgb).save(stream,'PNG',optimize=True)
        return 'data:image/png;base64,'+base64.b64encode(stream.getvalue()).decode()
    root=np.array([0.,lo[1]+2*voxel,0.]) # glTF is authored about its trunk axis.
    return dict(tips=tips,branches=[branch_mesh(wood_parts,900),branch_mesh(wood_parts,4700)],
                size=[int(nx),int(ny),int(nz)],extent=(np.array([nx,ny,nz])/res).tolist(),
                origin=((lo-root)/voxel/res).tolist(),colour=atlas(colour_grid),light=atlas(light_grid))

if __name__=='__main__':
    root,dest=map(Path,sys.argv[1:])
    models=[]
    for i,(name,res) in enumerate([('fir_tree_011',144),('tree_small_02',124),('pine_sapling_medium2',124)]):
        model=bake(root/name,res,8141+i);models.append(model);print(name,model['size'],flush=True)
    (dest/'枝叶体积.js').write_text('WangyuanAssets.liveTrees='+json.dumps(models,separators=(',',':'))+';\n')
