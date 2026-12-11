// What a capture leaves in the air: a burst of cubes in the loser's own colours, a beam, a ring of dust.
import { AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, Quaternion, RingGeometry, Vector3 } from 'three';

const MAX = 720, G = -11;

export function createFx(scene, { low = false } = {}) {
  const cubes = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshLambertMaterial(), MAX);
  cubes.instanceMatrix.setUsage(DynamicDrawUsage); cubes.frustumCulled = false; cubes.count = 0; cubes.castShadow = !low;
  scene.add(cubes);
  const P = [];                                                // live cubes
  const m = new Matrix4(), q = new Quaternion(), v = new Vector3(), s = new Vector3(), axis = new Vector3(), col = new Color();
  let seed = 5; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

  const beamMat = new MeshBasicMaterial({ color: 0x8ff7e4, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false });
  const beam = new Mesh(new CylinderGeometry(0.5, 0.72, 7, 24, 1, true).translate(0, 3.5, 0), beamMat);
  beam.visible = false; beam.renderOrder = 6; scene.add(beam);
  let beamT = 0, beamDur = 0;

  const rings = Array.from({ length: 5 }, () => {
    const r = new Mesh(new RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    r.visible = false; r.position.y = 0.03; r.renderOrder = 5; scene.add(r);
    return { mesh: r, t: 1, dur: 1, to: 1 };
  });

  return {
    /**
     * Break something into cubes. It filled the box from (x, y0, z) to (x, y1, z), `r` wide.
     * out / up: how hard the cubes are thrown sideways and upward; (vx, vy, vz): the speed they all share.
     */
    burst({ x, z, y0 = 0.05, y1 = 1.8, r = 0.3, colors = [0xffffff], n = low ? 70 : 130, out = 2.4, up = 3, vx = 0, vy = 0, vz = 0, size = 0.085, life = 1.5 }) {
      for (let i = 0; i < n && P.length < MAX; i++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r, k = 0.4 + rnd() * 0.9;
        P.push({
          x: x + Math.cos(a) * d, y: y0 + rnd() * (y1 - y0), z: z + Math.sin(a) * d,
          vx: vx + Math.cos(a) * out * k, vy: vy + up * (0.3 + rnd()), vz: vz + Math.sin(a) * out * k,
          ax: rnd() - 0.5, ay: rnd() - 0.5, az: rnd() - 0.5, rot: rnd() * 6, w: (rnd() - 0.5) * 16,
          size: size * (0.7 + rnd() * 0.8), life: life * (0.6 + rnd() * 0.6), age: 0, color: colors[Math.floor(rnd() * colors.length)],
        });
      }
    },
    /** A column of light on a square for `dur` seconds. */
    beam(x, z, dur = 1.2, color = 0x8ff7e4) { beam.position.set(x, 0, z); beam.visible = true; beamMat.color.setHex(color); beamT = 0; beamDur = dur; },
    /** A ring spreading on the floor from (x, z) out to `to` metres. */
    ring(x, z, to = 1.6, color = 0xffffff, dur = 0.45) {
      const r = rings.find((k) => k.t >= k.dur) || rings[0];
      r.mesh.position.x = x; r.mesh.position.z = z; r.mesh.material.color.setHex(color); r.mesh.visible = true; r.t = 0; r.dur = dur; r.to = to;
    },
    clear() { P.length = 0; beam.visible = false; rings.forEach((r) => { r.t = r.dur; r.mesh.visible = false; }); },
    update(dt) {
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.age += dt;
        if (p.age >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
        p.vy += G * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.w * dt;
        const floor = p.size / 2;
        if (p.y < floor) { p.y = floor; p.vy *= -0.32; p.vx *= 0.7; p.vz *= 0.7; p.w *= 0.6; }
      }
      cubes.count = P.length;
      for (let i = 0; i < P.length; i++) {
        const p = P[i], k = p.size * Math.min(1, (p.life - p.age) / 0.35);
        q.setFromAxisAngle(axis.set(p.ax, p.ay, p.az).normalize(), p.rot);
        cubes.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), q, s.set(k, k, k)));
        cubes.setColorAt(i, col.setHex(p.color));
      }
      cubes.instanceMatrix.needsUpdate = true;
      if (cubes.instanceColor) cubes.instanceColor.needsUpdate = true;
      if (beam.visible) {
        beamT += dt;
        const u = beamT / beamDur;
        beamMat.opacity = 0.55 * Math.min(1, u * 6) * Math.min(1, (1 - u) * 5) * (0.85 + 0.15 * Math.sin(beamT * 40));
        beam.rotation.y += dt * 3;
        if (u >= 1) beam.visible = false;
      }
      for (const r of rings) {
        if (r.t >= r.dur) continue;
        r.t += dt;
        const u = Math.min(1, r.t / r.dur), e = 1 - (1 - u) * (1 - u);
        r.mesh.scale.setScalar(0.2 + r.to * e); r.mesh.material.opacity = 0.7 * (1 - u);
        if (u >= 1) r.mesh.visible = false;
      }
    },
    get live() { return P.length; },
  };
}
