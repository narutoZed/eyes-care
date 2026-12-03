// Build a quiet four-beat walk on CDmir's rest skeleton. FBX is Y-up with +Z forward.
export function makeWalk(T, rig) {
  const bones = new Map();
  rig.traverse((o) => {
    if (o.isBone && !bones.has(o.name)) bones.set(o.name, o);
  });
  const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
    q = () => new T.Quaternion();
  const metre = 546.6 / 1.46,
    tau = 2 * Math.PI,
    stride = 0.63 * metre,
    stance = 0.685;
  const rest = new Map([...bones].map(([k, b]) => [k, [b.position.clone(), b.quaternion.clone()]]));
  const samples = new Map(),
    times = [],
    modified = new Set();
  const pos = (b) => b.getWorldPosition(v());
  function move(b, offset) {
    const p = pos(b).add(offset);
    b.position.copy(b.parent.worldToLocal(p));
    modified.add(b);
  }
  function turn(b, rot) {
    const world = rot.multiply(b.getWorldQuaternion(q()));
    b.quaternion.copy(b.parent.getWorldQuaternion(q()).invert().multiply(world));
    modified.add(b);
  }
  const tilt = (b, x, y, z) => turn(b, q().setFromEuler(new T.Euler(x, y, z, 'YXZ')));
  function aim(b, child, to) {
    const from = pos(b);
    turn(b, q().setFromUnitVectors(pos(child).sub(from).normalize(), to.clone().sub(from).normalize()));
  }
  const legs = [
    ['Backleg_L', 0.21],
    ['Frontleg_L', 0.035],
    ['Backleg_R', 0.71],
    ['Frontleg_R', 0.535],
  ].map(([name, offset]) => {
    const top = bones.get(name),
      knee = bones.get(name + '001'),
      ankle = bones.get(name + '002');
    const A = pos(top),
      B = pos(knee),
      C = pos(ankle),
      axis = C.clone().sub(A).normalize();
    const pole = B.clone().sub(A);
    pole.addScaledVector(axis, -axis.dot(pole)).normalize();
    return {
      top,
      knee,
      ankle,
      C,
      pole,
      first: A.distanceTo(B),
      second: B.distanceTo(C),
      level: ankle.getWorldQuaternion(q()),
      offset,
      front: name.startsWith('Front'),
    };
  });
  const reset = () => {
    for (const [k, b] of bones) {
      const [p, r] = rest.get(k);
      b.position.copy(p);
      b.quaternion.copy(r);
    }
  };
  for (let i = 0; i <= 40; i++) {
    reset();
    const u = (i % 40) / 40,
      a = tau * u;
    times.push((i / 40) * 1.16);
    const shift = Math.sin(a - 0.62),
      hip = bones.get('Hip');
    move(
      hip,
      v(0.023 * shift, -0.014 + 0.013 * Math.cos(2 * a - 0.42), 0.008 * Math.sin(2 * a + 0.2)).multiplyScalar(
        metre,
      ),
    );
    tilt(hip, 0.018 * Math.cos(2 * a - 0.24), 0.048 * Math.sin(a + 0.15), 0.041 * shift);
    tilt(bones.get('Backbone001'), -0.012 * Math.sin(2 * a), -0.055 * Math.sin(a + 0.26), -0.043 * shift);
    tilt(bones.get('Backbone002'), 0.052 * Math.cos(2 * a - 0.53), 0.029 * Math.sin(a - 0.25), 0);
    tilt(bones.get('Head'), -0.037 * Math.cos(2 * a - 0.85), -0.02 * Math.sin(a - 0.5), 0.026 * shift);
    for (const leg of legs) {
      const f = (u + leg.offset) % 1,
        s = Math.max(0, (f - stance) / (1 - stance));
      const ease = s * s * s * (10 + s * (-15 + 6 * s)),
        swing = 16 * s * s * (1 - s) * (1 - s);
      const z = stride * (f <= stance ? 0.5 * stance - f : ease - s * (1 - stance) - 0.5 * stance);
      const target = leg.C.clone().add(
        v(0, metre * (leg.front ? 0.078 : 0.095) * swing * (1.16 - 0.33 * s), z),
      );
      if (leg.front)
        move(leg.top, v(0, 0.012 * Math.sin(tau * f), 0.04 * Math.cos(tau * (f - 0.04))).multiplyScalar(metre));
      const A = pos(leg.top),
        ray = target.clone().sub(A),
        length = ray.length();
      ray.normalize();
      const lengthIK = Math.min(length, leg.first + leg.second - 0.0001);
      const projection = (leg.first ** 2 - leg.second ** 2 + lengthIK ** 2) / (2 * lengthIK);
      const pole = leg.pole.clone().addScaledVector(ray, -leg.pole.dot(ray)).normalize();
      const knee = A.clone()
        .addScaledVector(ray, projection)
        .addScaledVector(pole, Math.sqrt(Math.max(0, leg.first ** 2 - projection ** 2)));
      aim(leg.top, leg.knee, knee);
      aim(leg.knee, leg.ankle, target);
      const roll = 0.42 * swing * Math.cos(Math.PI * (s - 0.16));
      const world = q()
        .setFromAxisAngle(v(1, 0, 0), roll)
        .multiply(leg.level);
      leg.ankle.quaternion.copy(leg.ankle.parent.getWorldQuaternion(q()).invert().multiply(world));
      modified.add(leg.ankle);
    }
    for (const b of modified) {
      if (!samples.has(b)) samples.set(b, { p: [], r: [] });
      const { p, r } = samples.get(b);
      p.push(...b.position.toArray());
      const rot = b.quaternion.clone();
      if (r.length && rot.dot(q().fromArray(r, r.length - 4)) < 0) rot.set(-rot.x, -rot.y, -rot.z, -rot.w);
      r.push(...rot.toArray());
    }
  }
  reset();
  rig.updateMatrixWorld(true);
  const tracks = [];
  for (const [b, { p, r }] of samples) {
    tracks.push(
      new T.VectorKeyframeTrack(b.name + '.position', times, p),
      new T.QuaternionKeyframeTrack(b.name + '.quaternion', times, r),
    );
  }
  return new T.AnimationClip('Walk', 1.16, tracks).optimize();
}
