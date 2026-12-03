// Convert CDmir's CC0 FBX rigs, clips and native UVs using Three.js r174.
// https://opengameart.org/content/deer-female and https://opengameart.org/content/rabbit-0
// Unpack the two FBX archives into <sources>/doe and <sources>/rabbit.
// node convert.mjs <three-package-directory> <sources> <scratch-directory>
// Then run groom.py with the same sources and scratch directory.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeWalk } from './walk.mjs';

const [threeDir, assets, out] = process.argv.slice(2);
if (!out) throw Error('Expected Three.js directory, extracted model directory, and scratch directory');
fs.mkdirSync(out, { recursive: true });
const moduleFromThree = (file) => import(pathToFileURL(path.resolve(threeDir, file)));
const T = await moduleFromThree('build/three.module.js');
const { FBXLoader } = await moduleFromThree('examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await moduleFromThree('examples/jsm/exporters/GLTFExporter.js');
const { mergeVertices } = await moduleFromThree('examples/jsm/utils/BufferGeometryUtils.js');

// Images are packaged from the author's texture directory in the subsequent UV bake.
globalThis.window = globalThis;
T.TextureLoader.prototype.load = function () {
  return new T.Texture();
};
function parse(file) {
  const bytes = fs.readFileSync(file);
  return new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}
class FileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((bytes) => {
      this.result = bytes;
      this.onloadend?.();
    });
  }
}
globalThis.FileReader = FileReader;

// Preserve the authored grazing poses, easing very fast neck drops from the
// original action. All joints share the same re-timed clock.
function retimeBrowse(rig, clip) {
  const mixer = new T.AnimationMixer(rig),
    action = mixer.clipAction(clip).play();
  action.paused = true;
  const head = rig.getObjectByName('Head'),
    point = new T.Vector3(),
    last = new T.Vector3();
  const hz = 48,
    n = Math.ceil(clip.duration * hz),
    rate = new Float64Array(n + 1),
    clock = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    action.time = Math.min(clip.duration - 0.00001, i / hz);
    mixer.update(0);
    head.getWorldPosition(point);
    rate[i] = i ? Math.max(1, (point.distanceTo(last) * (1.46 / 546.6) * hz) / 1.32) : 1;
    last.copy(point);
  }
  for (let i = 1; i <= n; i++) {
    let stretch = rate[i];
    for (let k = 1; k <= 4; k++)
      stretch = Math.max(
        stretch,
        1 + (Math.max(rate[Math.max(0, i - k)], rate[Math.min(n, i + k)]) - 1) * (1 - k / 5),
      );
    clock[i] = clock[i - 1] + stretch / hz;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(rig);
  for (const track of clip.tracks)
    track.times = Float32Array.from(track.times, (t) => {
      const u = t * hz,
        lo = Math.min(n - 1, Math.floor(u));
      return clock[lo] + (u - lo) * (clock[lo + 1] - clock[lo]);
    });
  clip.resetDuration();
}
for (const species of ['doe', 'rabbit']) {
  const isDeer = species === 'doe';
  const root = parse(isDeer ? assets + '/doe/deer-female-mesh.fbx' : assets + '/rabbit/rabbit.fbx');
  const clips = isDeer ? parse(assets + '/doe/deer-female-anim-idle.fbx').animations : root.animations;
  const allowed = isDeer
    ? { 'Armature|Idle': 'Browse' }
    : {
        'Armature|Running': 'Bound',
        'Armature|Jump': 'Hop',
        'Armature|Guarding': 'Listen',
        'Armature|Sitting.001': 'Sit',
      };
  const data = {};
  const factor = isDeer ? 1.46 / 546.6 : 0.59 / 1506.8;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.isBone && o.parent?.isBone && o.name === o.parent.userData.originalName) o.name += 'Attachment';
    if (!o.isSkinnedMesh) return;
    const original = o.name;
    o.name = species + original;
    const geo = mergeVertices(o.geometry, 1e-6);
    o.geometry = geo;
    for (let i = 0; i < geo.attributes.uv.count; i++) geo.attributes.uv.setY(i, 1 - geo.attributes.uv.getY(i));
    geo.clearGroups();
    o.material = new T.MeshStandardMaterial({ color: 0xffffff, roughness: original === 'Eyes' ? 0.38 : 0.94 });
    o.material.name = original;
    if (original === 'Fur' || original === 'Rabbit') {
      o.material.alphaTest = original === 'Fur' ? 0.3 : 0.5;
      o.material.side = T.DoubleSide;
    }
    if (original !== 'Eyes' && original !== 'Fur') {
      const xyz = [],
        uv = [],
        nrm = [],
        v = new T.Vector3();
      const normalMatrix = new T.Matrix3().getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < geo.attributes.position.count; i++) {
        v.fromBufferAttribute(geo.attributes.position, i).applyMatrix4(o.matrixWorld).multiplyScalar(factor);
        xyz.push(v.toArray());
        v.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(normalMatrix).normalize();
        nrm.push(v.toArray());
        uv.push([geo.attributes.uv.getX(i), geo.attributes.uv.getY(i)]);
      }
      data[original] = { xyz, nrm, uv, indices: Array.from(geo.index.array) };
    }
    delete o.userData.transformData;
  });
  const animations = clips
    .filter((c) => allowed[c.name])
    .map((c) => {
      c.name = allowed[c.name];
      c.tracks = c.tracks.filter((track) => !track.name.startsWith('IK_') && !track.name.includes('_end.'));
      return c.optimize();
    });
  // Stable, unique attachment names for the dummy influence nodes that FBX adds to shared skins.
  let n = 0;
  root.traverse((o) => {
    if (o.name.includes('Attachment')) o.name = 'Attachment' + n++;
    o.userData = {};
  });
  if (isDeer) {
    retimeBrowse(root, animations[0]);
    animations.push(makeWalk(T, root));
  }
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations, onlyVisible: false });
  fs.writeFileSync(out + '/' + species + '.base.glb', Buffer.from(glb));
  fs.writeFileSync(out + '/' + species + '-surface.json', JSON.stringify(data));
  console.log(
    species,
    glb.byteLength,
    animations.map((a) => [a.name, a.duration]),
  );
}
