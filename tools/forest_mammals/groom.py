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


def lay_of_coat(pos, normal, kind):
    """Rest-space fur tracts shared by the UV fibres, skinned tufts and light response."""
    x, y, z = pos.T
    deer = kind != "Rabbit"
    height = np.clip((y - (0.12 if deer else 0.03)) / (0.46 if deer else 0.15), 0, 1)
    chest = np.exp(-(((z - (0.40 if deer else 0.22)) / (0.25 if deer else 0.13)) ** 2))
    muzzle = np.clip(((1.05 if deer else 0.56) - z) / (0.18 if deer else 0.09), 0, 1)
    shoulder = np.exp(
        -(((z - (0.30 if deer else 0.22)) / (0.27 if deer else 0.115)) ** 2)
        - ((y - (0.83 if deer else 0.21)) / (0.31 if deer else 0.13)) ** 2
    )
    direction = np.column_stack(
        (
            (0.12 + 0.21 * shoulder) * np.sign(x) + 0.06 * np.sin(23 * z),
            -(0.25 + 0.78 * chest + 0.86 * (1 - height))
            + shoulder * np.tanh(10 * (z - (0.28 if deer else 0.20))),
            -(0.93 + 0.13 * np.cos(7 * y)) * height,
        )
    )
    # Fine ear hair follows the pinna. Long throat and flank guard hairs trail backwards.
    ear = np.clip((y - (1.38 if deer else 0.38)) / (0.09 if deer else 0.10), 0, 1)
    direction[:, 1] += 1.85 * ear
    direction = unit(direction - normal * (normal * direction).sum(1, keepdims=True))
    length = (
        (0.64 + 0.51 * chest + 0.25 * (1 - normal[:, 1]))
        * (0.31 + 0.69 * muzzle)
        * (0.47 + 0.53 * height)
        * (1 - 0.49 * ear)
    )
    if kind == "Head":
        length *= 0.54
    return direction, length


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
    direction, fur = lay_of_coat(pos, normal, kind)
    cross = unit(np.cross(normal, direction))
    tilt = 0.09 * np.sin(16 * pos[:, 2] + 4 * pos[:, 1]) + rng.normal(0, 0.11, number)
    direction = unit(direction + tilt[:, None] * cross)
    cross = unit(np.cross(normal, direction))
    length = (
        (0.034 if kind != "Rabbit" else 0.0185) * fur * rng.uniform(0.60, 1.34, number)
    )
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
    size = 2048 if name in ("Body", "Rabbit") else 1536
    rgba = np.asarray(
        src.convert("RGBA").resize((size, size), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    count = {"Body": 43000, "Head": 14500, "Rabbit": 32000}[name]
    _, _, _, _, _, _, root, tangent, across, length = sample_surface(
        desc, count, rng, name
    )
    roots = root * size
    spans = tangent * (length * size)[:, None]
    spread = across * (length * size * 0.19)[:, None]
    # Build each lock as a dark undercoat pocket plus several diverging, tapered
    # hairs. They share a growth direction, so filtering preserves the larger lock.
    coat = Image.new("L", (size, size), 128)
    pen = ImageDraw.Draw(coat)
    for start, span, fan in zip(roots, spans, spread):
        if not 2 < np.linalg.norm(span) < 82:
            continue
        width = min(8, max(1, round(np.linalg.norm(fan))))
        curve = fan * rng.uniform(-0.56, 0.56)
        pen.line(
            [
                tuple(start),
                tuple(start + 0.48 * span + curve),
                tuple(start + 0.76 * span),
            ],
            fill=int(rng.uniform(65, 106)),
            width=width,
        )
        for offset in (-0.72, -0.22, 0.24, 0.74):
            stem = start + fan * offset * 0.69
            reach = span * rng.uniform(0.78, 1.19)
            middle = stem + 0.53 * reach + curve
            tip = stem + reach + fan * offset * 0.81
            pen.line(
                [tuple(stem), tuple(middle), tuple(tip)],
                fill=int(rng.uniform(94, 144)),
                width=max(1, round(0.35 * width)),
            )
            pen.line(
                [tuple(stem + 0.30 * reach), tuple(middle), tuple(tip)],
                fill=int(rng.uniform(153, 215)),
                width=max(1, round(0.19 * width)),
            )
            if name == "Rabbit":
                pen.line(
                    [tuple(0.25 * middle + 0.75 * tip), tuple(tip)],
                    fill=int(rng.uniform(67, 110)),
                    width=1,
                )
    # Soft interlocking groups sit beneath the shafts. This scale is visible
    # along the throat and haunch even when a single hair covers less than a pixel.
    bed = Image.new("L", (size, size), 128)
    painter = ImageDraw.Draw(bed)
    for start, span, fan in zip(roots[::6], spans[::6], spread[::6]):
        if not 4 < np.linalg.norm(span) < 75:
            continue
        fan = fan * rng.uniform(1.3, 2.4)
        end = start + 1.34 * span
        shoulder = start + 0.63 * span
        painter.polygon(
            [
                tuple(start - fan),
                tuple(start + 0.60 * fan),
                tuple(shoulder + fan),
                tuple(end),
                tuple(shoulder - 0.60 * fan),
            ],
            fill=int(rng.uniform(78, 121)),
        )
        painter.polygon(
            [
                tuple(start - 0.55 * fan),
                tuple(shoulder - 0.58 * fan),
                tuple(end - 0.07 * span),
                tuple(shoulder + 0.04 * fan),
            ],
            fill=int(rng.uniform(143, 183)),
        )
    clumps = gaussian_filter(np.asarray(bed, dtype=np.float32) / 255 - 0.5, 1.6)
    field = np.asarray(coat, dtype=np.float32) / 255 - 0.5
    mass = gaussian_filter(field, 1.65)
    rel = (
        0.85 * field + 0.88 * mass - 0.31 * gaussian_filter(field, 10.0) + 0.89 * clumps
    )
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
    colour = np.clip(rgb * (1 + (0.94 * rel * valid)[:, :, None]), 0, 1)
    # Keep opacity and edge padding consistent with the author's UV islands.
    dy, dx = np.gradient(gaussian_filter(field, 0.7) + 0.68 * mass + 1.10 * clumps)
    detail = unit(
        np.stack([-dx * 3.15, dy * 3.15, np.ones_like(dx)], axis=-1)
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
        array = np.asarray(
            array, dtype={5120: "i1", 5123: "<u2", 5126: "<f4"}[typ]
        ).reshape(-1, formats[arity])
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

    def packed_lay(direction, fullness):
        # Four signed bytes per vertex keep the layout aligned for D3D and Metal.
        attr = np.column_stack(
            (
                direction[:, 0],
                -direction[:, 2],
                direction[:, 1],
                np.clip(fullness, 0, 1),
            )
        )
        i = acc(np.rint(np.clip(attr, -1, 1) * 127), "VEC4", 5120)
        j["accessors"][i]["normalized"] = True
        return i

    # Additional tapered guard hairs share the skin matrices of their source triangle.
    # No per-frame strand simulation or transparent sorting is needed.
    for mesh in j["meshes"]:
        prim = mesh["primitives"][0]
        kind = j["materials"][prim["material"]]["name"]
        if kind not in geom:
            continue
        direction, fullness = lay_of_coat(
            np.array(geom[kind]["xyz"]), np.array(geom[kind]["nrm"]), kind
        )
        prim["attributes"]["_COATFLOW"] = packed_lay(direction, fullness)
        count = {"Body": 2050, "Rabbit": 1250, "Head": 240}[kind]
        factor = 0.59 / 1506.8 if kind == "Rabbit" else 1.46 / 546.6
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
        strand_lay = []
        for i in range(count):
            if base[i, 1] < (0.16 if kind == "Body" else 0.055):
                continue
            if kind == "Head" and (base[i, 2] > 0.93 or base[i, 1] < 1.19):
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
                (0.76, -0.08, 0.80, 0.84),
                (1.12, -0.47, 1.12, 0.98 if i % 5 else 0.68),
                (0.94, 0.49, 0.94, 0.76 if kind == "Rabbit" else 0.96),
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
                strand_lay.append(T[i])
            idx.extend(start + n for n in (0, 1, 2, 1, 3, 2, 2, 3, 4, 2, 4, 5, 4, 3, 6))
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
                    "_COATFLOW": packed_lay(
                        np.array(strand_lay), np.ones(len(strand_lay))
                    ),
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
