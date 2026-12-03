"""Bake directional fur on the models' UVs and package the animated glTF assets.

After convert.mjs, run:
    python3 groom.py <extracted-model-dir> <scratch-dir> <output-script.js>
Requires NumPy, SciPy and Pillow with WebP support. The renderers only need
the resulting asset script, which contains geometry, animations and textures.
"""

from pathlib import Path
from io import BytesIO
import json, struct, base64, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter


def unit(a):
    return a / np.maximum(1e-12, np.linalg.norm(a, axis=-1, keepdims=True))


def normal_mix(normal, detail):
    n = unit(normal)
    t = n + np.array([0, 0, 1])
    u = detail * np.array([-1.0, -1.0, 1.0])
    return unit(t * (t * u).sum(-1, keepdims=True) / np.maximum(t[:, :, 2:], 0.05) - u)


def sample_surface(desc, number, rng, kind):
    xyz, n, uv = np.array(desc["xyz"]), np.array(desc["nrm"]), np.array(desc["uv"])
    tri = np.array(desc["indices"]).reshape(-1, 3)
    points = xyz[tri]
    delta = points[:, 1:] - points[:, :1]
    area = np.linalg.norm(np.cross(delta[:, 0], delta[:, 1]), axis=1)
    chosen = rng.choice(len(tri), number, p=area / area.sum())
    ids = tri[chosen]
    a = np.sqrt(rng.random(number))
    b = rng.random(number)
    w = np.column_stack([1 - a, a * (1 - b), a * b])

    def interp(values):
        return (values[ids] * w[:, :, None]).sum(axis=1)

    pos = interp(xyz)
    normal = unit(interp(n))
    x, y, z = pos.T
    deer = kind != "Rabbit"
    h = np.clip((y - (0.12 if deer else 0.03)) / (0.46 if deer else 0.15), 0, 1)
    chest = np.exp(-(((z - (0.40 if deer else 0.22)) / (0.25 if deer else 0.13)) ** 2))
    muzzle = np.clip(((1.05 if deer else 0.56) - z) / (0.18 if deer else 0.09), 0, 1)
    tilt = np.sin(16 * z + 4 * y) * 0.13 + rng.normal(0, 0.12, number)
    direction = np.column_stack(
        (
            0.12 * np.sign(x) + 0.09 * np.sin(z * 23),
            -(0.37 + 0.70 * chest + 0.9 * (1 - h)),
            -(0.88 + 0.17 * np.cos(7 * y)) * h,
        )
    )
    direction = unit(direction - normal * (normal * direction).sum(1, keepdims=True))
    cross = unit(np.cross(normal, direction))
    direction = unit(direction + tilt[:, None] * cross)
    cross = unit(np.cross(normal, direction))
    fur = (
        (0.65 + 0.46 * chest + 0.19 * (1 - normal[:, 1]))
        * (0.32 + 0.68 * muzzle)
        * (0.48 + 0.52 * h)
    )
    if kind == "Head":
        fur *= 0.52
    length = (0.030 if deer else 0.017) * fur * rng.uniform(0.58, 1.30, number)
    du, dv = np.transpose(delta[chosen], (1, 0, 2))
    duv = uv[ids[:, 1:]] - uv[ids[:, :1]]
    uu = (du * du).sum(1)
    uvv = (du * dv).sum(1)
    vv = (dv * dv).sum(1)
    det = np.maximum(uu * vv - uvv**2, 1e-15)

    def to_uv(d):
        aa = (du * d).sum(1)
        bb = (dv * d).sum(1)
        return (
            duv[:, 0] * (vv * aa - uvv * bb)[:, None]
            + duv[:, 1] * (uu * bb - uvv * aa)[:, None]
        ) / det[:, None]

    return (
        ids,
        w,
        pos,
        normal,
        direction,
        cross,
        interp(uv),
        to_uv(direction),
        to_uv(cross),
        length,
    )


def groom(src, desc, name, seed, model_root):
    rng = np.random.default_rng(seed)
    size = 1536 if name in ("Body", "Rabbit") else 1024
    rgba = np.asarray(
        src.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    count = {"Body": 34000, "Head": 9000, "Rabbit": 23000}[name]
    _, _, _, _, _, _, root, t, cross, l = sample_surface(desc, count, rng, name)
    q = root * size
    span = t * (l * size)[:, None]
    bend = cross * (rng.normal(0, 0.10, count) * l * size)[:, None]
    width = np.clip(
        np.linalg.norm(cross * (l * 0.14 * size)[:, None], axis=1), 0.6, 6.5
    )
    layer = Image.new("L", (size, size), 128)
    pen = ImageDraw.Draw(layer)
    for i in range(count):
        if not (1.6 < np.linalg.norm(span[i]) < 42):
            continue
        start = q[i]
        end = start + span[i]
        mid = start + 0.55 * span[i] + bend[i]
        pts = [tuple(start), tuple(mid), tuple(end)]
        shade = int(rng.uniform(66, 115))
        tip = int(rng.uniform(148, 223))
        pen.line(pts, fill=shade, width=max(1, round(width[i] * 1.40)))
        pen.line(
            [tuple(start + 0.22 * span[i]), tuple(mid), tuple(start + 0.91 * span[i])],
            fill=tip,
            width=max(1, round(width[i] * 0.69)),
        )
        if name == "Rabbit":
            pen.line(
                [tuple(start + 0.69 * span[i] + 0.35 * bend[i]), tuple(end)],
                fill=int(rng.uniform(70, 124)),
                width=1,
            )
    field = np.asarray(layer, dtype=np.float32) / 255 - 0.5
    mass = gaussian_filter(field, 1.25)
    rel = 0.78 * field + 0.54 * mass - 0.34 * gaussian_filter(field, 8.0)
    rgb = rgba[:, :, :3] / 255
    # Preserve facial markings, the wet nose and the iris atlas.
    valid = np.clip((rgb.max(axis=2) - 0.07) / 0.20, 0, 1) * rgba[:, :, 3] / 255
    if name == "Head":
        h, w = valid.shape
        yy, xx = np.mgrid[:h, :w]
        valid *= 1 - ((yy < 0.253 * h) & (xx < 0.43 * w))
    if name in ("Body", "Head"):
        # Warm the source's cool magenta shadows while preserving the muzzle,
        # pale throat, rump patch and the separate glossy eye material.
        warm = np.maximum(0, rgb[:, :, 0] - rgb[:, :, 1])
        rgb[:, :, 0] -= 0.11 * warm * valid
        rgb[:, :, 1] += 0.23 * warm * valid
        rgb[:, :, 2] -= 0.035 * warm * valid
    colour = np.clip(rgb * (1 + (0.85 * rel * valid)[:, :, None]), 0, 1)
    # Keep opacity and edge padding consistent with the author's UV islands.
    dy, dx = np.gradient(gaussian_filter(field, 0.65))
    detail = unit(
        np.stack([-dx * 2.65, dy * 2.65, np.ones_like(dx)], axis=-1)
        * np.dstack([valid, valid, np.ones_like(valid)])
    )
    if name == "Rabbit":
        source = (
            np.asarray(
                Image.open(model_root / "rabbit/texture/rabbit-NORM.png")
                .convert("RGB")
                .resize((size, size), Image.Resampling.LANCZOS),
                float,
            )
            / 127.5
            - 1
        )
        detail = normal_mix(source, detail)
    out = Image.fromarray(np.uint8(colour * 255 + 0.5))
    if name == "Rabbit":
        out.putalpha(Image.fromarray(np.uint8(rgba[:, :, 3])))
    return out, Image.fromarray(np.uint8(np.clip((detail + 1) * 127.5, 0, 255) + 0.5))


def pack(species, model_root, scratch):
    raw = (scratch / f"{species}.base.glb").read_bytes()
    jl = struct.unpack_from("<I", raw, 12)[0]
    j = json.loads(raw[20 : 20 + jl])
    buf = bytearray(raw[28 + jl :])
    geom = json.loads((scratch / f"{species}-surface.json").read_text())

    def view(data):
        buf.extend(bytes((-len(buf)) % 4))
        off = len(buf)
        buf.extend(data)
        out = len(j["bufferViews"])
        j["bufferViews"].append(
            {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        )
        return out

    def texture(im):
        b = BytesIO()
        im.save(b, "WEBP", quality=94, method=5)
        images = j.setdefault("images", [])
        idx = len(images)
        images.append({"bufferView": view(b.getvalue()), "mimeType": "image/webp"})
        tex = j.setdefault("textures", [])
        tex.append({"extensions": {"EXT_texture_webp": {"source": idx}}})
        return {"index": len(tex) - 1}

    root = model_root / species
    files = {
        "Body": "doe-body.png",
        "Head": "doe-head.png",
        "Rabbit": "texture/rabbit-skinn.png",
        "Fur": "texture/Fur-skin.png",
    }
    materials = {m["name"]: m for m in j["materials"]}
    for i, (k, m) in enumerate(materials.items()):
        if k == "Eyes":
            continue
        src = Image.open(root / files[k])
        if k in geom:
            im, n = groom(src, geom[k], k, 812 + 31 * i, model_root)
            m["normalTexture"] = {**texture(n), "scale": 0.82}
        else:
            im = src
        tex = texture(im)
        m["pbrMetallicRoughness"]["baseColorTexture"] = tex
        if k == "Head":
            materials["Eyes"]["pbrMetallicRoughness"]["baseColorTexture"] = tex

    def acc(array, arity, typ, bound=False):
        formats = {"VEC3": 3, "VEC2": 2, "VEC4": 4, "SCALAR": 1}
        array = np.asarray(array, dtype={5123: "<u2", 5126: "<f4"}[typ]).reshape(
            -1, formats[arity]
        )
        a = {
            "bufferView": view(array.tobytes()),
            "componentType": typ,
            "count": len(array),
            "type": arity,
        }
        if bound:
            a.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        i = len(j["accessors"])
        j["accessors"].append(a)
        return i

    def read(idx):
        a = j["accessors"][idx]
        v = j["bufferViews"][a["bufferView"]]
        return (
            np.frombuffer(
                buf,
                dtype={5121: "u1", 5123: "<u2", 5126: "<f4"}[a["componentType"]],
                count=4 * a["count"],
                offset=v.get("byteOffset", 0) + a.get("byteOffset", 0),
            )
            .reshape(-1, 4)
            .copy()
        )

    # Additional tapered guard hairs share the skin matrices of their source triangle.
    # No per-frame strand simulation or transparent sorting is needed.
    for mesh in j["meshes"]:
        prim = mesh["primitives"][0]
        kind = j["materials"][prim["material"]]["name"]
        if kind not in ("Body", "Rabbit"):
            continue
        count = 1400 if kind == "Body" else 830
        factor = 1.46 / 546.6 if kind == "Body" else 0.59 / 1506.8
        rng = np.random.default_rng(271 if kind == "Body" else 563)
        ids, weights, base, N, T, B, uv, du, dv, L = sample_surface(
            geom[kind], count, rng, kind
        )
        J = read(prim["attributes"]["JOINTS_0"])
        W = read(prim["attributes"]["WEIGHTS_0"])
        positions = []
        normals = []
        coords = []
        colors = []
        bones = []
        influence = []
        idx = []
        for i in range(count):
            if base[i, 1] < (0.16 if kind == "Body" else 0.055):
                continue
            joint, imp = np.unique(J[ids[i]].ravel(), return_inverse=True)
            combined = np.bincount(
                imp.ravel(), weights=(W[ids[i]] * weights[i, :, None]).ravel()
            )
            order = np.argsort(-combined)[:4]
            js = np.zeros(4, "uint16")
            ws = np.zeros(4)
            js[: len(order)] = joint[order]
            ws[: len(order)] = combined[order] / combined[order].sum()
            width = L[i] * rng.uniform(0.082, 0.16)
            lift = L[i] * rng.uniform(0.31, 0.57)
            curl = rng.uniform(-0.11, 0.11) * L[i]
            start = len(positions)
            for a, b, h, luma in [
                (0, -1, -0.04, 0.71),
                (0, 1, -0.04, 0.77),
                (0.54, -0.64, 0.68, 0.99),
                (0.54, 0.64, 0.68, 1.10),
                (1, 0, 1, 1.35 if i % 5 else 0.75),
            ]:
                off = b * width + curl * a * a
                v = base[i] + T[i] * a * L[i] + B[i] * off + N[i] * h * lift
                # FBX mesh nodes use a -90 degree X rotation and scale 100.
                positions.append(
                    [
                        v[0] / (100 * factor),
                        -v[2] / (100 * factor),
                        v[1] / (100 * factor),
                    ]
                )
                normals.append([N[i, 0], -N[i, 2], N[i, 1]])
                coords.append(np.clip(uv[i] + du[i] * a * L[i] + dv[i] * off, 0, 1))
                colors.append([luma, luma * 0.985, luma * 0.955])
                bones.append(js)
                influence.append(ws)
            idx.extend(start + n for n in (0, 1, 2, 1, 3, 2, 2, 3, 4))
        mat = {
            "name": kind + " guard hairs",
            "pbrMetallicRoughness": dict(materials[kind]["pbrMetallicRoughness"]),
            "doubleSided": True,
        }
        matId = len(j["materials"])
        j["materials"].append(mat)
        mesh["primitives"].append(
            {
                "material": matId,
                "mode": 4,
                "indices": acc(idx, "SCALAR", 5123),
                "attributes": {
                    "POSITION": acc(positions, "VEC3", 5126, True),
                    "NORMAL": acc(normals, "VEC3", 5126),
                    "TEXCOORD_0": acc(coords, "VEC2", 5126),
                    "COLOR_0": acc(np.minimum(colors, 1), "VEC3", 5126),
                    "JOINTS_0": acc(bones, "VEC4", 5123),
                    "WEIGHTS_0": acc(influence, "VEC4", 5126),
                },
            }
        )
    j["extensionsUsed"] = ["EXT_texture_webp"]
    j["extensionsRequired"] = ["EXT_texture_webp"]
    j["asset"]["copyright"] = (
        "CDmir (Čestmír Dammer), World of Kelgar — CC0 1.0. UV groom, materials and presentation adapted for 望远."
    )
    j["buffers"][0]["byteLength"] = len(buf)
    buf.extend(bytes((-len(buf)) % 4))
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    glb = (
        b"glTF"
        + struct.pack("<IIII", 2, 28 + len(js) + len(buf), len(js), 0x4E4F534A)
        + js
        + struct.pack("<II", len(buf), 0x004E4942)
        + buf
    )
    (scratch / (species + ".glb")).write_bytes(glb)
    print(
        species,
        len(glb),
        "bytes",
        [(a["name"], len(a["channels"])) for a in j["animations"]],
        flush=True,
    )
    return base64.b64encode(glb).decode()


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(
            "Expected extracted-model directory, scratch directory and output .js path"
        )
    model_root, scratch, destination = map(Path, sys.argv[1:])
    assets = {k: pack(k, model_root, scratch) for k in ["doe", "rabbit"]}
    destination.write_text(
        "".join(
            "WangyuanAssets." + k + 'FBX="data:model/gltf-binary;base64,' + v + '";\n'
            for k, v in assets.items()
        )
    )
