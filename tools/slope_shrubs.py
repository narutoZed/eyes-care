"""Prepare scaled, rooted Poly Haven Shrub 02/03 models and their optical overview.

Usage: python slope_shrubs.py <model-folders> <src/实景>
Each glTF model directory contains scene.gltf, its 1K dependencies and the
separate 1K Alpha PNG as alpha.png. Angled overview samples are generated from
the same surfaces in three depth intervals, with leaf colour and normals.
Finish with node compact_shrubs.mjs <meshoptimizer module> <generated JS asset>.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial.transform import Rotation


def encoded(data):
    return base64.b64encode(data.tobytes() if isinstance(data, np.ndarray) else data).decode()


def webp(array):
    stream = io.BytesIO()
    Image.fromarray(array).save(stream, 'WEBP', quality=94, method=4, exact=True)
    return 'data:image/webp;base64,' + encoded(stream.getvalue())


def read_model(folder):
    doc = json.loads((folder / 'scene.gltf').read_text())
    raw = (folder / doc['buffers'][0]['uri']).read_bytes()

    def accessor(idx):
        a = doc['accessors'][idx]
        v = doc['bufferViews'][a['bufferView']]
        width = {'VEC3': 3, 'VEC2': 2, 'SCALAR': 1}[a['type']]
        dtype = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(raw, dtype, count=a['count']*width,
                             offset=v.get('byteOffset', 0)+a.get('byteOffset', 0)).reshape(-1, width)

    textures = folder / 'textures'
    rgb = np.array(Image.open(next(textures.glob('*_diff_1k.jpg'))).convert('RGB'))
    alpha = np.array(Image.open(folder/'alpha.png').convert('L'))
    ao = np.array(Image.open(next(textures.glob('*_arm_1k.jpg'))).convert('RGB'))[:, :, 0]/255
    rgb = np.uint8(rgb*(.70+.30*ao[:, :, None]))
    rgba = np.dstack([rgb, alpha])
    models = []
    for node in doc['nodes'][:2]:
        prim = doc['meshes'][node['mesh']]['primitives'][0]
        attr = prim['attributes']
        rot = Rotation.from_quat(node.get('rotation', [0, 0, 0, 1]))
        xyz = rot.apply(accessor(attr['POSITION']))
        # glTF scene translations arrange the specimens for display.
        # The local origin of each rotated stem is its own planting point.
        height = np.max(xyz[:, 1])-np.min(xyz[:, 1])
        xyz[:, 1] -= np.min(xyz[:, 1])
        models.append((xyz/height, rot.apply(accessor(attr['NORMAL'])),
                       accessor(attr['TEXCOORD_0']), accessor(prim['indices']).reshape(-1, 3)))
    return rgba, models


def foliage_samples(model, rgba, rng):
    xyz, normals, uv, tri = model
    corners = xyz[tri]
    area = np.linalg.norm(np.cross(corners[:, 1]-corners[:, 0], corners[:, 2]-corners[:, 0]), axis=1)
    ids = tri[rng.choice(len(tri), 900000, p=area/area.sum())]
    a = np.sqrt(rng.random(len(ids))); b = rng.random(len(ids))
    weights = np.stack([1-a, a*(1-b), a*b], axis=1)
    def interpolate(attr):
        return np.einsum('ij,ijk->ik', weights, attr[ids])
    st = interpolate(uv)
    colour = rgba[(st[:, 1]*rgba.shape[0]).astype(int)%rgba.shape[0],
                  (st[:, 0]*rgba.shape[1]).astype(int)%rgba.shape[1]]
    valid = colour[:, 3] >= 108
    points = interpolate(xyz)[valid]
    n = interpolate(normals)[valid]
    n /= np.maximum(np.linalg.norm(n, axis=1)[:, None], .001)
    return points, n, colour[valid, :3]


SIZE = 96
VIEWS = 4
LAYERS = 3


def projections(model, rgba, rng):
    points, normals, colours = foliage_samples(model, rgba, rng)
    width = float(2*np.max(np.hypot(points[:, 0], points[:, 2]))*1.04)
    colours_out = np.zeros((SIZE*LAYERS, SIZE*VIEWS, 4), 'uint8')
    normals_out = np.zeros_like(colours_out[:, :, :3])
    for view in range(VIEWS):
        turn = Rotation.from_euler('y', view*360/VIEWS, degrees=True)
        p = turn.apply(points); n = turn.apply(normals)
        x = np.clip((.5+p[:, 0]/width)*(SIZE-4)+2, 0, SIZE-1).astype(int)
        y = np.clip((1-p[:, 1])*(SIZE-4)+2, 0, SIZE-1).astype(int)
        layer = np.clip(((p[:, 2]/width+.5)*LAYERS).astype(int), 0, LAYERS-1)
        # Approximate fractional pixel coverage at 2x2 subpixels, keeping the
        # frontmost actual leaf in every subpixel (no opaque rectangle).
        xx = (2*((.5+p[:, 0]/width)*(SIZE-4)+2)).astype(int)%2
        yy = (2*((1-p[:, 1])*(SIZE-4)+2)).astype(int)%2
        k = ((layer*SIZE+y)*SIZE+x)*4+yy*2+xx
        order = np.argsort(p[:, 2], kind='stable')
        visible = np.full(LAYERS*SIZE*SIZE*4, -1, dtype=int)
        visible[k[order]] = order
        for row, indices in enumerate(visible.reshape(LAYERS, SIZE, SIZE, 4)):
            valid = indices >= 0
            weight = np.maximum(valid.sum(axis=2), 1)[:, :, None]
            ids = np.maximum(indices, 0)
            colour = (colours[ids]*valid[:, :, :, None]).sum(axis=2)/weight
            normal = (n[ids]*valid[:, :, :, None]).sum(axis=2)/weight
            # Extend RGB into the transparent gutter before texture filtering.
            alpha = valid.mean(axis=2)
            nearest = tuple(distance_transform_edt(alpha==0, return_distances=False, return_indices=True))
            rect = np.s_[row*SIZE:(row+1)*SIZE, view*SIZE:(view+1)*SIZE]
            colours_out[rect] = np.dstack([colour[nearest], alpha*255]).round().astype('uint8')
            normals_out[rect] = np.uint8(np.clip(127.5+127.5*normal[nearest], 0, 255))
    return width, colours_out, normals_out


def main(root, dest):
    rng = np.random.default_rng(1724)
    forms, leaves, wide, light = [], [], [], []
    for key in ('shrub_02', 'shrub_03'):
        rgba, models = read_model(root/key)
        leaves.append(webp(rgba))
        for model in models:
            width, colour, normal = projections(model, rgba, rng)
            xyz, n, uv, tri = model
            forms.append(dict(width=round(width, 5), xyz=encoded(np.rint(xyz*12000).astype('<i2')),
                              normal=encoded(np.rint(n*127).astype('i1')), uv=encoded(np.rint(np.clip(uv,0,1)*65535).astype('<u2')),
                              indices=encoded(tri.astype('<u2'))))
            wide.append(colour);light.append(normal)
    result = dict(forms=forms, leaf=leaves, colour=webp(np.vstack(wide)), light=webp(np.vstack(light)))
    (dest/'山坡灌木样本.js').write_text('WangyuanAssets.shrubs='+json.dumps(result,separators=(',',':'))+';\n')


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
