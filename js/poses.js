// Poses are directions, not angles: each limb says where it points (x = the character's left,
// y = up, z = forward), so one pose fits every body shape and height.
import * as THREE from 'three'
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize()
const D = Math.PI / 180

/* spine/neck/hips: [pitch forward, turn left, tilt left] in degrees.
   arm/fore/thigh/shin: [left, right] directions; one entry is mirrored. palm: twist in degrees.
   curl: fingers 0 open .. 1 fist. toe: foot turn-out. seat: sits on furniture. */
export const POSES = {
  stand: { label: 'Standing', palm: [-65], arm: [[0.2, -1, 0.02]], fore: [[0.1, -1, 0.2]], thigh: [[0.05, -1, 0.02]], shin: [[0.03, -1, -0.04]], curl: 0.3, toe: 12 },
  casual: { label: 'Casual', palm: [-65], hips: [0, 6, -3], spine: [0, -6, 5], neck: [2, 6, -3], arm: [[0.38, -1, -0.12], [-0.24, -1, 0]], fore: [[-0.1, -1, 0.45], [0.02, -1, 0.3]], thigh: [[0.18, -1, 0.1], [0.02, -1, 0]], shin: [[0.05, -1, -0.12], [-0.02, -1, -0.04]], curl: 0.4, toe: 20 },
  tpose: { label: 'T-Pose', arm: [[1, 0.02, 0]], fore: [[1, 0, 0.04]], thigh: [[0.1, -1, 0]], shin: [[0.05, -1, -0.04]], curl: 0.05, toe: 8 },
  crossed: { label: 'Arms Crossed', spine: [-3, 0, 0], arm: [[0.32, -1, 0.3], [-0.32, -1, 0.42]], fore: [[-1, 0.22, 0.42], [1, 0.12, 0.52]], palm: [20, 20], thigh: [[0.12, -1, 0]], shin: [[0.05, -1, -0.04]], curl: 0.35, toe: 14 },
  hips: { label: 'Hands on Hips', spine: [-4, 0, 0], arm: [[0.8, -0.85, -0.3]], fore: [[-0.72, -0.62, 0.36]], palm: [-50], thigh: [[0.16, -1, 0.02]], shin: [[0.07, -1, -0.05]], curl: 0.3, toe: 16 },
  armsup: { label: 'Arms Up', spine: [-5, 0, 0], neck: [-8, 0, 0], arm: [[0.55, 1, 0.05]], fore: [[0.2, 1, 0.12]], thigh: [[0.14, -1, 0]], shin: [[0.05, -1, -0.04]], curl: 0.15, toe: 14 },
  flex: { label: 'Flex', spine: [-4, 0, 0], neck: [0, 18, 0], arm: [[1, 0.14, 0.12]], fore: [[-0.22, 1, 0.16]], palm: [10], thigh: [[0.18, -1, 0]], shin: [[0.08, -1, -0.04]], curl: 1, toe: 18 },
  cheers: { label: 'Cheers', palm: [-65], spine: [-3, 8, -3], neck: [-6, 8, 0], arm: [[0.28, -1, 0], [-0.62, 0.35, 0.72]], fore: [[-0.05, -1, 0.3], [-0.1, 1, 0.32]], thigh: [[0.14, -1, 0.04], [0.04, -1, 0]], shin: [[0.05, -1, -0.08], [0, -1, -0.04]], curl: 0.75, toe: 16, cup: true },
  lean: { label: 'Lean', palm: [-65], hips: [0, 0, 6], spine: [0, 0, 5], neck: [0, 0, -8], arm: [[0.55, -1, 0.05], [-0.2, -1, 0]], fore: [[0.2, -1, 0.2], [0, -1, 0.3]], thigh: [[-0.04, -1, 0], [0.1, -1, 0.1]], shin: [[-0.06, -1, -0.04], [0.16, -1, 0.02]], curl: 0.35, toe: 14 },
  sit: { label: 'Sitting', seat: 'up', spine: [4, 0, 0], arm: [[0.22, -1, 0.3]], fore: [[-0.06, -0.42, 1]], palm: [-70], thigh: [[0.2, -0.04, 1]], shin: [[0.03, -1, 0.04]], curl: 0.25, toe: 12 },
  sitcross: { label: 'Legs Crossed', seat: 'back', hips: [-10, 0, 0], spine: [-2, 0, 0], neck: [8, 0, 0], arm: [[0.3, -1, 0.35]], fore: [[-0.75, -0.35, 0.8]], palm: [-60], thigh: [[0.1, 0.0, 1], [0.24, 0.3, 1]], shin: [[0.05, -1, 0.1], [0.62, -0.75, 0.42]], curl: 0.35, toe: 6 },
  sitlean: { label: 'Lean Forward', seat: 'front', hips: [14, 0, 0], spine: [24, 0, 0], neck: [-20, 0, 0], arm: [[0.2, -0.9, 0.62]], fore: [[-0.5, -0.32, 1]], palm: [-20], thigh: [[0.36, -0.04, 1]], shin: [[0.05, -1, -0.06]], curl: 0.45, toe: 16 },
  albundy: { label: 'Al Bundy', seat: 'slouch', hips: [-30, 0, 0], spine: [2, 0, -4], neck: [24, -8, 6], arm: [[0.95, 0.5, 0.12], [-0.42, -1, 0.35]], fore: [[-0.86, 0.36, -0.42], [0.85, -0.42, 0.62]], palm: [30, -35], thigh: [[0.58, 0.02, 1], [-0.62, 0.06, 1]], shin: [[0.14, -1, 0.42], [-0.1, -1, 0.3]], curl: 0.4, toe: 26 },
  wheel: { label: 'In wheelchair', hidden: true, seat: 'chair', spine: [0, 0, 0], arm: [[0.3, -1, 0.16]], fore: [[0.02, -0.18, 1]], palm: [-75], thigh: [[0.1, -0.02, 1]], shin: [[0.02, -1, 0.3]], curl: 0.4, toe: 4 },
}

export const JOINTS = { // draggable joint -> [bone direction it steers, side]
  elbowL: ['arm', 0], wristL: ['fore', 0], elbowR: ['arm', 1], wristR: ['fore', 1],
  kneeL: ['thigh', 0], ankleL: ['shin', 0], kneeR: ['thigh', 1], ankleR: ['shin', 1],
}
const two = (a, mirror = true) => a && (a.length > 1 ? a : [a[0], mirror ? [-a[0][0], a[0][1], a[0][2]] : a[0]])
const twoN = a => (a == null ? [0, 0] : a.length > 1 ? a : [a[0], a[0]])

/** A pose with both sides written out, ready to edit joint by joint. */
export function expand(id) {
  const p = POSES[id] || POSES.stand
  return { seat: p.seat, cup: p.cup, hips: p.hips || [0, 0, 0], spine: p.spine || [0, 0, 0], neck: p.neck || [0, 0, 0], arm: two(p.arm), fore: two(p.fore), thigh: two(p.thigh), shin: two(p.shin), palm: twoN(p.palm), curl: p.curl ?? 0.3, toe: p.toe ?? 12 }
}
export function mirror(p) {
  const f = a => [[-a[1][0], a[1][1], a[1][2]], [-a[0][0], a[0][1], a[0][2]]]
  const s = a => [a[0], -a[1], -a[2]]
  return { ...p, hips: s(p.hips), spine: s(p.spine), neck: s(p.neck), arm: f(p.arm), fore: f(p.fore), thigh: f(p.thigh), shin: f(p.shin), palm: [p.palm[1], p.palm[0]] }
}

const euler = ([p, t, l]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(p * D, t * D, -l * D, 'YXZ'))
const I = new THREE.Quaternion()
function frame(x, z) {
  const X = x.clone().normalize(), Y = new THREE.Vector3().crossVectors(z, X).normalize(), Z = new THREE.Vector3().crossVectors(X, Y)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z))
}

/** Work out how far each bone turns from rest, in body space. J(name) gives a joint's rest position. */
export function solve(J, p) {
  const world = {}
  const set = (n, q) => { world[n] = q }
  const hips = euler(p.hips), spine = euler(p.spine), neck = euler(p.neck)
  set('root', hips)
  const S = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01']
  S.forEach((n, i) => set(n, hips.clone().multiply(new THREE.Quaternion().slerpQuaternions(I, spine, (i + 1) / 5))))
  const chest = world.spine01
  ;['neck01', 'neck02', 'neck03', 'head'].forEach((n, i) => set(n, chest.clone().multiply(new THREE.Quaternion().slerpQuaternions(I, neck, (i + 1) / 4))))
  const limb = (up1, lo1, end, upDir, loDir, parent) => {
    const a = J(lo1).clone().sub(J(up1)).normalize(), b = J(end).clone().sub(J(lo1)).normalize()
    const rn = new THREE.Vector3().crossVectors(a, b).normalize()
    const A = V(...upDir).applyQuaternion(parent), B = V(...loDir).applyQuaternion(parent)
    const swing = new THREE.Quaternion().setFromUnitVectors(a.clone().applyQuaternion(parent), A).multiply(parent)
    const carried = rn.clone().applyQuaternion(swing)
    // When the joint is really bent its hinge is known; when it is nearly straight, keep the easy swing.
    const hinge = new THREE.Vector3().crossVectors(A, B), bent = THREE.MathUtils.smoothstep(hinge.length(), 0.08, 0.35)
    hinge.normalize()
    if (hinge.dot(carried) < -0.35 && bent < 1) hinge.copy(carried)
    const nrm = carried.lerp(hinge, bent).addScaledVector(A, -carried.dot(A)).normalize()
    const up = frame(A, nrm).multiply(frame(a, rn).invert())
    const nl = nrm.clone().addScaledVector(B, -nrm.dot(B)).normalize()
    const lo = frame(B, nl).multiply(frame(b, rn).invert())
    return [up, lo, B]
  }
  ;['L', 'R'].forEach((s, k) => {
    const sg = k ? -1 : 1
    const lift = THREE.MathUtils.clamp((V(...p.arm[k]).y + 0.35) * 24, 0, 30) * D
    const clav = chest.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), sg * lift * 0.7))
    set('clavicle.' + s, clav); set('shoulder01.' + s, clav)
    const [ua, fa, fd] = limb(`upperarm01.${s}`, `lowerarm01.${s}`, `wrist.${s}`, p.arm[k], p.fore[k], chest)
    // Share the arm's twist along its length so the skin doesn't wring at one joint.
    set(`upperarm01.${s}`, ua); set(`upperarm02.${s}`, ua)
    const tw = d => new THREE.Quaternion().setFromAxisAngle(fd, sg * d * D).multiply(fa)
    set(`lowerarm01.${s}`, tw(p.palm[k] * 0.2)); set(`lowerarm02.${s}`, tw(p.palm[k] * 0.7)); set(`wrist.${s}`, tw(p.palm[k]))
    const [ul, ll] = limb(`upperleg01.${s}`, `lowerleg01.${s}`, `foot.${s}`, p.thigh[k], p.shin[k], I)
    set(`upperleg01.${s}`, ul); set(`upperleg02.${s}`, ul); set(`lowerleg01.${s}`, ll); set(`lowerleg02.${s}`, ll)
    const sd = V(...p.shin[k])
    const yaw = sg * p.toe * D
    set(`foot.${s}`, new THREE.Quaternion().setFromEuler(new THREE.Euler(p.footPitch?.[k] ?? (sd.y > -0.72 ? -Math.asin(THREE.MathUtils.clamp(sd.z, 0, 0.6)) : 0), yaw - sg * 14 * D, 0, 'YXZ')))
  })
  return world
}

/** Turn the built-in skeleton to a pose. Its rest rotations are all identity, so turns apply directly. */
export function applyPose(h, p) {
  const J = n => h.head[h.at[n]], world = solve(J, p)
  h.geo.bones.forEach(([n, pi], i) => {
    const pw = pi < 0 ? I : world[h.geo.bones[pi][0]]
    if (!world[n]) world[n] = pw.clone()
    h.bones[i].quaternion.copy(pw).invert().multiply(world[n])
  })
  // Fingers curl about the line across the knuckles.
  for (const s of ['L', 'R']) {
    const across = J(`finger5-1.${s}`).clone().sub(J(`finger2-1.${s}`)).normalize()
    for (let f = 2; f <= 5; f++) for (let b = 1; b <= 3; b++) {
      const n = `finger${f}-${b}.${s}`
      h.bone[n].quaternion.setFromAxisAngle(across, (s === 'L' ? -1 : 1) * (p.curl * [70, 95, 60][b - 1] + (f - 2) * p.curl * 4) * D)
    }
    const th = h.tail[h.at[`finger1-2.${s}`]].clone().sub(J(`finger1-2.${s}`)).normalize()
    const palm = new THREE.Vector3().crossVectors(across, h.tail[h.at[`finger3-1.${s}`]].clone().sub(J(`finger3-1.${s}`))).normalize()
    const ax = new THREE.Vector3().crossVectors(th, across.clone().addScaledVector(palm, 0.3)).normalize()
    h.bone[`finger1-2.${s}`].quaternion.setFromAxisAngle(ax, p.curl * 28 * D)
    h.bone[`finger1-3.${s}`].quaternion.setFromAxisAngle(ax, p.curl * 45 * D)
  }
  return world
}
