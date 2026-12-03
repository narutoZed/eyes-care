// Skinned game models by Čestmír Dammer (CDmir), World of Kelgar, CC0.
// Local glTF files retain the FBX bind matrices, UVs and joint animation.
const WoodlandMammals = (() => {
  const { T } = World;
  const source = {},
    tau = 2 * Math.PI;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (x) => {
    const v = clamp(x);
    return v * v * (3 - 2 * v);
  };
  const envelope = (x, a, b, c, d) => smooth((x - a) / (b - a)) * (1 - smooth((x - c) / (d - c)));
  const sites = [
    ['doe', 0.236, 0.35, -0.19],
    ['rabbit', 0.267, 0.61, -0.12],
  ];
  const names = { doe: '林缘母鹿', rabbit: '林间野兔' };
  // Metres per FBX unit, calibrated to ear height in the reference pose.
  const scales = { doe: 1.46 / 546.6, rabbit: 0.59 / 1506.8 };
  let loading;
  function prepare() {
    if (!loading)
      loading = Promise.all(
        Object.keys(names).map(async (kind) => {
          const model = await World.gltf(kind + 'FBX');
          model.scene.updateMatrixWorld(true);
          model.scene.traverse((mesh) => {
            if (!mesh.isSkinnedMesh) return;
            const m = mesh.material,
              eye = m.name === 'Eyes',
              thin = m.name === 'Fur' || m.name.endsWith('guard hairs');
            m.map.anisotropy = 4;
            if (m.normalMap) m.normalMap.anisotropy = 4;
            m.envMapIntensity = eye ? 0.7 : 0.36;
            m.emissiveMap = m.map;
            m.emissive.set(0xfff5e3);
            m.emissiveIntensity = eye ? 0.035 : 0.105;
            m.alphaToCoverage = thin && m.alphaTest > 0;
            mesh.castShadow = true;
            mesh.receiveShadow = false;
            // A posed bounding sphere covers both a grazing deer and an airborne hare.
            const local = mesh.matrixWorld.clone().invert(),
              s = scales[kind];
            const centre = new T.Vector3(0, (kind === 'doe' ? 0.72 : 0.39) / s, 0).applyMatrix4(local);
            mesh.boundingSphere = new T.Sphere(
              centre,
              ((kind === 'doe' ? 1.68 : 1.0) * local.getMaxScaleOnAxis()) / s,
            );
            if (!eye)
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <lights_fragment_end>',
                  `#include <lights_fragment_end>
            float coatEdge=1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.);
            reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.19,.16,.12)*coatEdge*coatEdge;`,
                );
              };
          });
          let skin;
          model.scene.traverse((m) => {
            if (m.isSkinnedMesh && m.material.name === (kind === 'doe' ? 'Body' : 'Rabbit')) skin = m;
          });
          model.soleIndices = soleVertices(skin, kind === 'doe');
          source[kind] = model;
        }),
      );
    return loading;
  }
  // Ground distance is the integral of a smoothly accelerating walk.
  function travel(t, start, duration, steps) {
    const f = clamp((t - start) / duration),
      edge = 0.18;
    const integral = (x) => x * x * x * (1 - 0.5 * x);
    let covered;
    if (f < edge) covered = edge * integral(f / edge);
    else if (f > 1 - edge) covered = 1 - edge - edge * integral((1 - f) / edge);
    else covered = f - 0.5 * edge;
    return [(steps * covered) / (1 - edge), smooth(f / edge) * smooth((1 - f) / edge)];
  }
  function deerMotion(t, set) {
    const cycle = Math.floor(t / 28),
      phase = t - 28 * cycle;
    const [a, wa] = travel(phase, 0.68, 4.6, 3),
      [b, wb] = travel(phase, 17.85, 5.48, 4);
    const steps = cycle * 7 + a + b,
      walking = wa + wb;
    set('Browse', t + 31, 1 - walking);
    set('Walk', steps * 1.16, walking);
    return steps * 0.63;
  }
  // Each row is a bout of bounds. Distance advances fastest while the hind
  // feet extend and the front feet have yet to take weight.
  const bouts = [
    { start: 2.85, period: 0.72, length: 0.46, count: 3, clip: 'Bound' },
    { start: 10.15, period: 1.03, length: 0.24, count: 1, clip: 'Hop' },
    { start: 15.0, period: 0.69, length: 0.49, count: 3, clip: 'Bound' },
    { start: 22.0, period: 0.79, length: 0.37, count: 2, clip: 'Bound' },
  ];
  const lap = bouts.reduce((sum, b) => sum + b.length * b.count, 0);
  function rabbitMotion(t, set) {
    const cycle = Math.floor(t / 28),
      clock = t - cycle * 28;
    let distance = cycle * lap,
      movement = 0;
    for (const b of bouts) {
      const progress = Math.max(0, Math.min(b.count, (clock - b.start) / b.period));
      const part = progress % 1,
        hop = b.clip === 'Hop';
      const airborne = hop ? smooth((part - 0.19) / 0.55) : part - 0.061 * Math.sin(tau * part);
      distance += b.length * (Math.floor(progress) + airborne);
      const end = b.start + b.period * b.count;
      if (clock > b.start - 0.26 && clock < end + 0.25) {
        movement = envelope(clock, b.start - 0.26, b.start + 0.035, end - 0.045, end + 0.25);
        set(b.clip, progress * (hop ? 1 : 2 / 3), movement);
      }
    }
    const listen = envelope(clock, 5.45, 6.4, 8.75, 9.74) + envelope(clock, 17.72, 18.66, 20.39, 21.38);
    set('Listen', t + 2.4, (1 - movement) * listen);
    set('Sit', t + 1.5, (1 - movement) * (1 - listen));
    return distance;
  }

  // The long sides follow the bank. Round the ends during locomotion so a
  // grazing or listening animal naturally pauses broadside on dry ground.
  function bankTrail(distance, straight, turnLength) {
    const half = straight + turnLength,
      farSide = Math.floor(distance / half) % 2;
    const s = distance % half,
      sign = farSide ? -1 : 1,
      radius = turnLength / Math.PI;
    const x0 = farSide ? straight : 0,
      z0 = farSide ? -2 * radius : 0;
    if (s <= straight) return [x0 + sign * s, z0, farSide ? Math.PI : 0];
    const angle = (s - straight) / radius;
    return [
      x0 + sign * (straight + radius * Math.sin(angle)),
      z0 - sign * radius * (1 - Math.cos(angle)),
      (farSide ? Math.PI : 0) + angle,
    ];
  }

  // Find the heel and toe on the actual textured skin. Some FBX control
  // bones end outside the foot, especially when a hare folds its long tarsi.
  function soleVertices(mesh, isDeer) {
    const group = new Map(),
      geo = mesh.geometry,
      skin = geo.attributes.skinIndex,
      weights = geo.attributes.skinWeight;
    const p = new T.Vector3(),
      feet = isDeer ? /^(Frontleg|Backleg)_[LR]002$/ : /^(FrontPaw|BackPaw)_[LR]$/;
    for (let i = 0; i < skin.count; i++) {
      let slot = 0;
      for (let k = 1; k < 4; k++) if (weights.getComponent(i, k) > weights.getComponent(i, slot)) slot = k;
      let bone = mesh.skeleton.bones[skin.getComponent(i, slot)];
      while (bone && bone.name.startsWith('Attachment')) bone = bone.parent;
      if (!bone || !feet.test(bone.name)) continue;
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
      if (!group.has(bone)) group.set(bone, []);
      group.get(bone).push({ i, y: p.y, z: p.z });
    }
    const sole = [];
    for (const points of group.values()) {
      points.sort((a, b) => a.y - b.y);
      const floor = points[0].y,
        limit = floor + (isDeer ? 6.5 : 25);
      const low = points.filter((p) => p.y <= limit).sort((a, b) => a.z - b.z);
      sole.push(points[0].i, low[0].i, low[low.length - 1].i);
    }
    return [...new Set(sole)];
  }
  function idleTime(time, duration) {
    const u = time % (2 * duration),
      pos = u > duration ? 2 * duration - u : u;
    const edge = 0.33,
      dist = Math.min(pos, duration - pos),
      v = dist / edge;
    if (v >= 1) return pos;
    const eased = edge * v * v * (2 - v);
    return pos < duration * 0.5 ? eased : duration - eased;
  }
  function cloneSkin(template) {
    // Share immutable geometry, textures and bind poses between renderers.
    // Each live instance needs joints that belong to its own animation mixer.
    const copy = template.clone(true),
      originals = [],
      copies = [],
      nodes = new Map();
    template.traverse((node) => originals.push(node));
    copy.traverse((node) => copies.push(node));
    originals.forEach((node, index) => nodes.set(node, copies[index]));
    for (const original of originals) {
      if (!original.isSkinnedMesh) continue;
      const skin = original.skeleton;
      const skeleton = new T.Skeleton(
        skin.bones.map((bone) => nodes.get(bone)),
        skin.boneInverses,
      );
      nodes.get(original).bind(skeleton, original.bindMatrix);
    }
    return copy;
  }
  function create(kind, heightAt) {
    const model = source[kind],
      scene = cloneSkin(model.scene),
      root = new T.Group();
    const mount = new T.Group();
    mount.scale.setScalar(scales[kind]);
    mount.rotation.y = Math.PI / 2;
    mount.add(scene);
    root.add(mount);
    root.name = names[kind];
    const mixer = new T.AnimationMixer(scene),
      actions = {};
    for (const clip of model.animations) {
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      action.weight = 0;
      actions[clip.name] = action;
    }
    const meshes = [],
      strands = [];
    scene.traverse((m) => {
      if (m.isSkinnedMesh) {
        meshes.push(m);
        if (m.material.name.endsWith('guard hairs')) strands.push(m);
      }
    });
    const keys =
      kind === 'doe'
        ? ['Hip', 'Frontleg_L002_end', 'Frontleg_R002_end', 'Backleg_L002_end', 'Backleg_R002_end']
        : ['Hips', 'FrontPaw_L_end', 'FrontPaw_R_end', 'BackPaw_L_end', 'BackPaw_R_end'];
    const bones = Object.fromEntries(
      ['body', 'fLp', 'fRp', 'hLp', 'hRp'].map((key, i) => [key, scene.getObjectByName(keys[i])]),
    );
    const set = (name, time, weight) => {
      const a = actions[name],
        duration = a.getClip().duration;
      if (name === 'Walk' || name === 'Bound') a.time = time % duration;
      else if (name === 'Hop') a.time = Math.min(duration, time);
      else a.time = idleTime(time, duration);
      a.weight = weight;
    };
    const isDeer = kind === 'doe',
      half = isDeer ? 0.4 : 0.17;
    const coat = meshes.find((m) => m.material.name === (isDeer ? 'Body' : 'Rabbit'));
    const sole = model.soleIndices,
      local = new T.Matrix4(),
      sample = new T.Vector3();
    function update(t) {
      for (const action of Object.values(actions)) action.weight = 0;
      const distance = isDeer ? deerMotion(t, set) : rabbitMotion(t, set);
      mixer.update(0);
      const [x, z, angle] = isDeer ? bankTrail(distance, 3 * 0.63, 4 * 0.63) : bankTrail(distance, 1.54, 1.02);
      const cs = Math.cos(angle),
        sn = Math.sin(angle);
      const grade = (dx, dz) => (heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz)) / (2 * half);
      const pitch = Math.atan(grade(half * cs, -half * sn)),
        roll = Math.atan(grade(half * sn, half * cs));
      root.position.set(x, heightAt(x, z), z);
      root.rotation.set(-roll, angle, pitch, 'YXZ');
      root.parent?.updateWorldMatrix(true, false);
      root.updateMatrixWorld(true);
      if (root.parent) local.copy(root.parent.matrixWorld).invert();
      else local.identity();
      local.multiply(coat.matrixWorld);
      let gap = Infinity;
      for (const index of sole) {
        coat.getVertexPosition(index, sample).applyMatrix4(local);
        gap = Math.min(gap, sample.y - heightAt(sample.x, sample.z));
      }
      if (Number.isFinite(gap)) root.position.y -= isDeer ? gap + 0.002 : Math.min(0, gap + 0.001);
    }
    function setDetail(pixelsPerMetre) {
      for (const mesh of strands) mesh.visible = pixelsPerMetre > (isDeer ? 13 : 27);
    }
    update(0);
    return { root, bones, meshes, update, setDetail };
  }

  // Software fallback. Skin the same vertices and depth-test UV samples from
  // the same coat atlas. Sample a mip level suitable for each projected face.
  const mips = new WeakMap();
  function pixels(material) {
    if (mips.has(material)) return mips.get(material);
    const image = material.map.image,
      levels = [];
    let src = image;
    for (
      let w = image.width, h = image.height;
      w >= 16 && h >= 16;
      w = Math.floor(w / 2), h = Math.floor(h / 2)
    ) {
      const canvas = Nature.layer(w, h),
        ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(src, 0, 0, w, h);
      levels.push({ w, h, rgba: ctx.getImageData(0, 0, w, h).data });
      src = canvas;
    }
    mips.set(material, levels);
    return levels;
  }
  function software(animal, anchor) {
    const sheet = Nature.layer(1, 1),
      ctx = sheet.getContext('2d'),
      point = new T.Vector3();
    let rgba, depth;
    const batches = animal.meshes.map((mesh) => {
      const g = mesh.geometry,
        levels = pixels(mesh.material);
      return {
        mesh,
        levels,
        uv: g.attributes.uv,
        col: g.attributes.color,
        index: g.index.array,
        projected: new Float32Array(g.attributes.position.count * 3),
      };
    });
    return (c, x, y) => {
      const density = Math.abs(c.getTransform().a),
        focal = LakeSpur.canvasFocal;
      const pixelsPerMetre = (density * focal) / -anchor.position.z;
      animal.setDetail(pixelsPerMetre);
      anchor.updateMatrixWorld(true);
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
      for (const { mesh, projected } of batches) {
        if (!mesh.visible) continue;
        for (let i = 0; i < projected.length / 3; i++) {
          mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
          const focalScale = focal / -point.z,
            k = 3 * i;
          const px = (600 + point.x * focalScale - x) * density,
            py = (403 - (point.y - 1.68) * focalScale - y) * density;
          projected[k] = px;
          projected[k + 1] = py;
          projected[k + 2] = point.z;
          left = Math.min(left, px);
          right = Math.max(right, px);
          top = Math.min(top, py);
          bottom = Math.max(bottom, py);
        }
      }
      left = Math.floor(left) - 1;
      top = Math.floor(top) - 1;
      const w = Math.ceil(right) - left + 2,
        h = Math.ceil(bottom) - top + 2;
      if (sheet.width < w || sheet.height < h || !rgba) {
        sheet.width = Math.max(sheet.width, Math.ceil(w / 32) * 32);
        sheet.height = Math.max(sheet.height, Math.ceil(h / 32) * 32);
        rgba = ctx.createImageData(sheet.width, sheet.height);
        depth = new Float32Array(sheet.width * sheet.height);
      }
      depth.fill(-Infinity);
      rgba.data.fill(0);
      for (const { mesh, projected: p, uv, col, index, levels } of batches) {
        if (!mesh.visible) continue;
        for (let j = 0; j < index.length; j += 3) {
          const a = index[j],
            b = index[j + 1],
            d = index[j + 2],
            A = 3 * a,
            B = 3 * b,
            D = 3 * d;
          const ax = p[A] - left,
            ay = p[A + 1] - top,
            bx = p[B] - p[A],
            by = p[B + 1] - p[A + 1],
            dx = p[D] - p[A],
            dy = p[D + 1] - p[A + 1];
          const det = bx * dy - by * dx;
          if (Math.abs(det) < 0.06) continue;
          const bz = (p[B + 2] - p[A + 2]) * pixelsPerMetre,
            dz = (p[D + 2] - p[A + 2]) * pixelsPerMetre;
          const nx = bz * dy - by * dz,
            ny = bx * dz - bz * dx,
            nz = -det;
          const light = Math.max(
            0.57,
            Math.min(
              1.12,
              0.82 +
                0.32 * Math.abs((-0.59 * nx + 0.76 * ny + 0.27 * nz) / Math.max(0.001, Math.hypot(nx, ny, nz))),
            ),
          );
          const au = uv.getX(a),
            av = uv.getY(a),
            bu = uv.getX(b) - au,
            bv = uv.getY(b) - av,
            du = uv.getX(d) - au,
            dv = uv.getY(d) - av;
          const footprint = Math.max(1, Math.abs((bu * dv - bv * du) / det) * levels[0].w * levels[0].h);
          const tex = levels[Math.min(levels.length - 1, Math.floor(0.5 * Math.log2(footprint)))];
          for (
            let py = Math.max(0, Math.floor(ay + Math.min(0, by, dy)));
            py <= Math.min(h - 1, Math.ceil(ay + Math.max(0, by, dy)));
            py++
          ) {
            for (
              let px = Math.max(0, Math.floor(ax + Math.min(0, bx, dx)));
              px <= Math.min(w - 1, Math.ceil(ax + Math.max(0, bx, dx)));
              px++
            ) {
              const rx = px + 0.5 - ax,
                ry = py + 0.5 - ay,
                s = (rx * dy - ry * dx) / det,
                t = (bx * ry - by * rx) / det;
              if (s < 0 || t < 0 || s + t > 1) continue;
              const z = p[A + 2] + s * (p[B + 2] - p[A + 2]) + t * (p[D + 2] - p[A + 2]),
                k = py * sheet.width + px;
              if (z <= depth[k]) continue;
              const ix = Math.min(tex.w - 1, Math.floor(clamp(au + s * bu + t * du) * tex.w)),
                iy = Math.min(tex.h - 1, Math.floor(clamp(av + s * bv + t * dv) * tex.h)),
                q = 4 * (iy * tex.w + ix);
              if (tex.rgba[q + 3] < 255 * mesh.material.alphaTest) continue;
              const shade = col
                ? light * ((1 - s - t) * col.getX(a) + s * col.getX(b) + t * col.getX(d))
                : light;
              depth[k] = z;
              for (let channel = 0; channel < 3; channel++)
                rgba.data[4 * k + channel] = tex.rgba[q + channel] * shade;
              rgba.data[4 * k + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(rgba, 0, 0, 0, 0, w, h);
      const ratio = 1 / density;
      c.drawImage(sheet, 0, 0, w, h, x + left * ratio, y + top * ratio, w * ratio, h * ratio);
    };
  }
  let canvasAnimals;
  function drawCanvas(c, t, visible, terrain) {
    if (!canvasAnimals)
      canvasAnimals = sites.map(([kind, u, l, yaw]) => {
        const site = terrain(LakePoint.position, u, l, yaw),
          anchor = new T.Group();
        anchor.position.copy(site.centre);
        anchor.rotation.y = yaw;
        const animal = create(kind, site.heightAt);
        anchor.add(animal.root);
        return { animal, anchor, draw: software(animal, anchor) };
      });
    for (const { animal, anchor, draw } of canvasAnimals) {
      animal.update(t);
      const centre = anchor.localToWorld(animal.root.position.clone()),
        scale = LakeSpur.canvasFocal / -centre.z;
      const x = 600 + centre.x * scale,
        y = 403 - (centre.y - 1.68) * scale;
      if (visible(c, x, y - 0.5 * scale, 1.75 * scale)) draw(c, x, y);
    }
  }
  return { prepare, create, drawCanvas, sites };
})();
