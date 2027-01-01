import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// 모든 캐릭터는 이 게임을 위해 코드로 조립한 오리지널 디자인입니다.

type Prim = {
  g: THREE.BufferGeometry
  c: number
  p?: [number, number, number]
  r?: [number, number, number]
  s?: [number, number, number] | number
  /** 발광 세기 */
  e?: number
  /** 금속성 */
  m?: number
  /** 각진 돌 느낌 */
  flat?: boolean
}

const ball = (r = 1, seg = 20) => new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7))
const rock = (r = 1, d = 0) => new THREE.IcosahedronGeometry(r, d)
const gem = (r = 1) => new THREE.OctahedronGeometry(r, 0)
const cyl = (a: number, b: number, h: number, n = 16) => new THREE.CylinderGeometry(a, b, h, n)
const cone = (r: number, h: number, n = 14) => new THREE.ConeGeometry(r, h, n)
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z)
const ring = (r: number, t: number, n = 22) => new THREE.TorusGeometry(r, t, 8, n)

export function build(prims: Prim[]): THREE.BufferGeometry {
  const c = new THREE.Color()
  const parts = prims.map((d) => {
    const g = d.g.index ? d.g.toNonIndexed() : d.g.clone()
    if (d.flat) {
      // 같은 위치의 꼭짓점은 같은 만큼 흔들어 틈이 벌어지지 않게 합니다.
      const a = g.attributes.position
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i), y = a.getY(i), z = a.getZ(i), h = Math.sin(x * 12.99 + y * 78.23 + z * 37.72) * 43758.5
        const k = 1 + (h - Math.floor(h) - 0.5) * 0.16
        a.setXYZ(i, x * k, y * k, z * k)
      }
      g.computeVertexNormals()
    }
    const s = d.s ?? 1
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(...(d.p ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(d.r ?? [0, 0, 0]))),
      typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s),
    ))
    c.setHex(d.c)
    const n = g.attributes.position.count, col = new Float32Array(n * 3), ex = new Float32Array(n * 2)
    for (let i = 0; i < n; i++) { col.set([c.r, c.g, c.b], i * 3); ex.set([d.e ?? 0, d.m ?? 0], i * 2) }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aE', new THREE.BufferAttribute(ex, 2))
    g.deleteAttribute('uv')
    return g
  })
  return mergeGeometries(parts)
}

export type CharU = { uFlash: { value: number }; uFlashC: { value: THREE.Color }; uIce: { value: number }; uRim: { value: THREE.Color }; uGlow: { value: number } }

/** 외곽광, 피격 섬광, 빙결 표면을 얹은 표준 재질 */
export function charMaterial(rim: number): { mat: THREE.MeshStandardMaterial; u: CharU } {
  const u: CharU = { uFlash: { value: 0 }, uFlashC: { value: new THREE.Color(1, 1, 1) }, uIce: { value: 0 }, uRim: { value: new THREE.Color(rim) }, uGlow: { value: 1 } }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 })
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aE; varying vec2 vE;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE=aE;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vE; uniform float uFlash,uIce,uGlow; uniform vec3 uFlashC,uRim;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=max(metalnessFactor,vE.y); roughnessFactor=mix(mix(roughnessFactor,.27,vE.y),.1,uIce);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*vE.x*uGlow;\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.5,.8,1.),uIce*.75);')
      .replace('#include <opaque_fragment>', `
        float fr=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.6);
        outgoingLight+=uRim*fr*(.15+.5*clamp(normal.y,0.,1.));
        outgoingLight+=uIce*(vec3(.25,.75,1.3)*fr*1.6+vec3(.02,.08,.14));
        outgoingLight=mix(outgoingLight,uFlashC,uFlash);
        #include <opaque_fragment>`)
  }
  mat.customProgramCacheKey = () => 'char'
  return { mat, u }
}

export type Rig = {
  root: THREE.Group
  /** 기울임·찌그러짐을 적용하는 몸통 그룹 */
  body: THREE.Group
  armL?: THREE.Object3D
  armR?: THREE.Object3D
  legL?: THREE.Object3D
  legR?: THREE.Object3D
  spin?: THREE.Object3D
  u: CharU
  mat: THREE.Material
  h: number
}

type Spec = {
  rim: number
  h: number
  /** 부서질 때 튀는 파편 색 */
  shards: number[]
  parts: () => Partial<Record<'body' | 'armL' | 'armR' | 'legL' | 'legR' | 'spin', { at: [number, number, number]; prims: Prim[] }>>
}

const mirror = (ps: Prim[]): Prim[] =>
  ps.map((d) => ({ ...d, p: d.p && [-d.p[0], d.p[1], d.p[2]], r: d.r && [d.r[0], -d.r[1], -d.r[2]] }))

const eyes = (x: number, y: number, z: number, s: number, c = 0x1b1420, tilt = 0): Prim[] => [-1, 1].flatMap((k): Prim[] => [
  { g: ball(s, 14), c, p: [x * k, y, z], s: [0.8, 1.15, 0.5], r: [0, 0, tilt * k] },
  { g: ball(s * 0.34, 8), c: 0xffffff, e: 1.1, p: [x * k + s * 0.22, y + s * 0.42, z + s * 0.42] },
])

const SPECS: Record<string, Spec> = {
  // 구들이: 배에 아궁이가 있는 질그릇 골렘
  gudeul: {
    rim: 0xff9a55, h: 2.05, shards: [0xb8603c, 0x8a4229, 0xffa13a],
    parts: () => {
      const arm: Prim[] = [
        { g: ball(0.2), c: 0x8a4229 },
        { g: cyl(0.17, 0.27, 0.42), c: 0xc06a42, p: [0.1, -0.22, 0.04], r: [0, 0, 0.3] },
        { g: ball(0.31), c: 0x6b3424, p: [0.2, -0.52, 0.08], s: [1, 0.9, 1.1] },
        { g: ring(0.25, 0.055), c: 0xe2a24b, m: 1, p: [0.15, -0.34, 0.06], r: [1.4, 0.3, 0] },
      ]
      const leg: Prim[] = [{ g: cyl(0.2, 0.25, 0.34), c: 0x8a4229, p: [0, -0.12, 0] }, { g: ball(0.27), c: 0x5a2c20, p: [0, -0.28, 0.08], s: [1, 0.55, 1.3] }]
      return {
        body: { at: [0, 0.98, 0], prims: [
          { g: ball(0.82, 28), c: 0xc06a42, s: [1, 0.9, 0.94] },
          { g: ring(0.76, 0.07, 30), c: 0xe2a24b, m: 1, p: [0, 0.28, 0], r: [Math.PI / 2, 0, 0] },
          { g: ring(0.72, 0.06, 30), c: 0x7a3a26, p: [0, -0.34, 0], r: [Math.PI / 2, 0, 0] },
          // 아궁이
          { g: ball(0.4, 18), c: 0xff7a1e, e: 3.2, p: [0, -0.13, 0.53], s: [1, 0.8, 0.7] },
          { g: ring(0.38, 0.085), c: 0x4a2a22, p: [0, -0.13, 0.68], s: [1, 0.82, 1] },
          ...[-0.17, 0, 0.17].map((x): Prim => ({ g: cyl(0.032, 0.032, 0.56, 8), c: 0x332022, m: 0.7, p: [x, -0.13, 0.8 - Math.abs(x) * 0.25] })),
          ...eyes(0.27, 0.43, 0.62, 0.125),
          { g: ball(0.1), c: 0xff8a66, p: [0.46, 0.24, 0.6], s: [1, 0.6, 0.4] }, { g: ball(0.1), c: 0xff8a66, p: [-0.46, 0.24, 0.6], s: [1, 0.6, 0.4] },
          // 기와 모자와 굴뚝
          { g: cone(0.78, 0.42, 6), c: 0x2f5d62, p: [0, 0.82, -0.04], flat: true },
          { g: cyl(0.8, 0.84, 0.09, 6), c: 0x23474c, p: [0, 0.61, -0.04] },
          { g: cyl(0.16, 0.19, 0.42), c: 0x6b3424, p: [0.24, 1.05, -0.22] },
          { g: ring(0.17, 0.05), c: 0xe2a24b, m: 1, p: [0.24, 1.25, -0.22], r: [Math.PI / 2, 0, 0] },
        ] },
        armR: { at: [0.78, 1.16, 0.02], prims: arm }, armL: { at: [-0.78, 1.16, 0.02], prims: mirror(arm) },
        legR: { at: [0.33, 0.35, 0], prims: leg }, legL: { at: [-0.33, 0.35, 0], prims: leg },
      }
    },
  },
  // 부루: 얼음 창을 던지는 눈부엉이 도령
  buru: {
    rim: 0x9fdcff, h: 2.1, shards: [0xeaf4fb, 0x86aecb, 0x8fe6ff],
    parts: () => {
      const wing: Prim[] = [0, 1, 2].map((i): Prim => ({ g: ball(0.3, 14), c: [0xdbe9f3, 0xa9c5dc, 0x6c93b5][i], p: [0.1 + i * 0.05, -0.24 - i * 0.17, -i * 0.05], s: [0.42, 1.15 - i * 0.14, 0.85 - i * 0.14], r: [0, 0, 0.22] }))
      const leg: Prim[] = [{ g: cyl(0.1, 0.1, 0.25), c: 0xe79a3c, p: [0, -0.1, 0] }, ...[-0.11, 0, 0.11].map((x): Prim => ({ g: cone(0.07, 0.3, 8), c: 0xe79a3c, p: [x, -0.25, 0.12], r: [Math.PI / 2, 0, -x * 3] }))]
      return {
        body: { at: [0, 0.98, 0], prims: [
          { g: ball(0.72, 28), c: 0xeaf4fb, s: [1, 1.14, 0.94] },
          { g: ball(0.56, 22), c: 0xc4dceb, p: [0, -0.3, 0.26], s: [1, 0.95, 0.8] },
          ...[[-0.2, -0.14], [0.2, -0.14], [0, -0.3], [-0.24, -0.46], [0.24, -0.46]].map(([x, y]): Prim => ({ g: cone(0.085, 0.15, 3), c: 0x7ba3c0, p: [x, y, 0.69 - Math.abs(x) * 0.25], r: [Math.PI, 0, 0], s: [1, 1, 0.35] })),
          // 얼굴
          { g: ball(0.33, 18), c: 0xffffff, p: [0.24, 0.42, 0.45], s: [1, 1, 0.5] }, { g: ball(0.33, 18), c: 0xffffff, p: [-0.24, 0.42, 0.45], s: [1, 1, 0.5] },
          ...[-1, 1].map((k): Prim => ({ g: ball(0.19, 16), c: 0xffc23d, e: 0.35, p: [0.23 * k, 0.43, 0.58], s: [1, 1, 0.5] })),
          ...eyes(0.22, 0.43, 0.66, 0.11),
          { g: cone(0.1, 0.24, 8), c: 0xe79a3c, p: [0, 0.27, 0.72], r: [2.3, 0, 0] },
          ...[-1, 1].map((k): Prim => ({ g: cone(0.15, 0.48, 8), c: 0x86aecb, p: [0.4 * k, 0.93, 0.05], r: [0, 0, -0.5 * k] })),
          // 목도리
          { g: ring(0.57, 0.14, 26), c: 0x3a52a8, p: [0, 0.06, 0.04], r: [Math.PI / 2, 0, 0] },
          { g: box(0.24, 0.72, 0.08), c: 0x3a52a8, p: [-0.3, -0.18, -0.68], r: [0.45, 0.2, 0.15] },
          { g: gem(0.13), c: 0x8fe6ff, e: 2.2, p: [0, 0.03, 0.74], s: [1, 1.4, 0.7] },
        ] },
        armR: { at: [0.66, 1.2, 0], prims: [...wing,
          { g: cyl(0.045, 0.055, 1.7, 8), c: 0x4c3a66, p: [0.3, -0.3, 0.36] },
          { g: ring(0.22, 0.045), c: 0xd9e6f2, m: 1, p: [0.3, 0.68, 0.36] },
          { g: gem(0.23), c: 0x8fe6ff, e: 2.4, p: [0.3, 0.7, 0.36], s: [0.8, 1.5, 0.8] },
        ] },
        armL: { at: [-0.66, 1.2, 0], prims: mirror(wing) },
        legR: { at: [0.25, 0.28, 0.05], prims: leg }, legL: { at: [-0.25, 0.28, 0.05], prims: leg },
      }
    },
  },
  // 찌르: 구리 코일 뿔을 단 번개 장수풍뎅이
  jjireu: {
    rim: 0xffe38a, h: 2.1, shards: [0x1f7a68, 0x0f4a46, 0xffd84a],
    parts: () => {
      const arm: Prim[] = [{ g: ball(0.15), c: 0x0f4a46, m: 0.5 }, { g: cyl(0.09, 0.12, 0.4), c: 0x2b3340, m: 0.6, p: [0.08, -0.2, 0.03], r: [0, 0, 0.3] }, { g: ball(0.23), c: 0xffcf3f, p: [0.16, -0.46, 0.08] }, { g: cyl(0.2, 0.17, 0.12), c: 0x1f7a68, m: 0.5, p: [0.13, -0.33, 0.05], r: [0, 0, 0.3] }]
      const leg: Prim[] = [{ g: cyl(0.1, 0.1, 0.3), c: 0x2b3340, m: 0.5, p: [0, -0.1, 0] }, { g: ball(0.22), c: 0xffcf3f, p: [0, -0.26, 0.09], s: [1, 0.65, 1.4] }]
      return {
        body: { at: [0, 0.96, 0], prims: [
          { g: ball(0.6, 24), c: 0xf0e2b8, p: [0, -0.08, 0.1], s: [1, 1, 0.85] },
          ...[-1, 1].map((k): Prim => ({ g: ball(0.66, 24), c: 0x1f7a68, m: 0.55, p: [0.17 * k, 0, -0.2], s: [0.78, 1.1, 0.8], r: [0, 0.25 * k, 0.1 * k] })),
          { g: box(0.05, 0.95, 0.1), c: 0xffe25a, e: 2.2, p: [0, 0.02, -0.71], r: [0.05, 0, 0] },
          ...[-1, 1].map((k): Prim => ({ g: box(0.05, 0.42, 0.06), c: 0xffe25a, e: 2, p: [0.37 * k, 0.05, -0.68], r: [0, 0.4 * k, 0.5 * k] })),
          { g: ball(0.5, 24), c: 0x186355, m: 0.5, p: [0, 0.56, 0.12], s: [1.12, 0.84, 1] },
          { g: ball(0.43, 20), c: 0xf0e2b8, p: [0, 0.5, 0.32], s: [1, 0.72, 0.8] },
          ...eyes(0.21, 0.55, 0.62, 0.13), { g: ball(0.045, 8), c: 0x4a2c1c, p: [0, 0.4, 0.67], s: [1.8, 0.7, 0.5] },
          // 코일 뿔
          { g: cyl(0.07, 0.13, 0.75), c: 0x33404e, m: 0.9, p: [0, 1.1, 0.34], r: [0.5, 0, 0] },
          ...[0, 1, 2, 3].map((i): Prim => ({ g: ring(0.15 - i * 0.014, 0.036), c: 0xe08a45, m: 1, p: [0, 0.92 + i * 0.12, 0.25 + i * 0.065], r: [Math.PI / 2 + 0.5, 0, 0] })),
          { g: ball(0.17, 16), c: 0xfff07a, e: 3, p: [0, 1.5, 0.56] },
          ...[-1, 1].map((k): Prim => ({ g: cyl(0.025, 0.035, 0.45, 6), c: 0x2b3340, p: [0.34 * k, 0.98, 0.22], r: [0.3, 0, -0.6 * k] })),
        ] },
        armR: { at: [0.6, 1.08, 0.08], prims: arm }, armL: { at: [-0.6, 1.08, 0.08], prims: mirror(arm) },
        legR: { at: [0.24, 0.31, 0], prims: leg }, legL: { at: [-0.24, 0.31, 0], prims: leg },
      }
    },
  },

  // 새록이: 껍데기 위에 작은 꽃밭을 가꾸는 달팽이
  saerok: {
    rim: 0xd8f59a, h: 2.2, shards: [0x8a5aa0, 0xf2dfb0, 0x7cc452, 0xff9ac4],
    parts: () => {
      const leafArm: Prim[] = [{ g: ball(0.15, 12), c: 0xe6cf98 }, { g: ball(0.34, 14), c: 0x7cc452, p: [0.2, -0.16, 0.1], s: [0.55, 1.15, 0.28], r: [0.2, 0.3, 0.7] }, { g: cyl(0.018, 0.025, 0.6, 6), c: 0x4c8a35, p: [0.21, -0.16, 0.17], r: [0.2, 0.3, 0.7] }]
      const petals = (x: number, y: number, z: number, c: number): Prim[] => [
        { g: cyl(0.03, 0.04, 0.34, 6), c: 0x4c8a35, p: [x, y - 0.17, z] },
        ...[0, 1, 2, 3, 4].map((i): Prim => ({ g: ball(0.12, 10), c, e: 0.25, p: [x + Math.cos(i * 1.257) * 0.14, y, z + Math.sin(i * 1.257) * 0.14], s: [1, 0.5, 1] })),
        { g: ball(0.09, 10), c: 0xffe27a, e: 1.2, p: [x, y + 0.05, z] },
      ]
      return {
        body: { at: [0, 0.98, 0], prims: [
          { g: ball(0.62, 22), c: 0xf2dfb0, p: [0, -0.72, 0.02], s: [0.9, 0.42, 1.6] },
          { g: ball(0.45, 20), c: 0xf2dfb0, p: [0, -0.3, 0.52], s: [0.95, 1.25, 0.9] },
          { g: ball(0.47, 24), c: 0xf7e8c2, p: [0, 0.2, 0.62], s: [1.1, 0.92, 0.95] },
          ...[-1, 1].flatMap((k): Prim[] => [
            { g: cyl(0.055, 0.075, 0.46, 10), c: 0xf2dfb0, p: [0.22 * k, 0.66, 0.72], r: [0.25, 0, -0.25 * k] },
            { g: ball(0.19, 16), c: 0xffffff, p: [0.28 * k, 0.9, 0.78] },
            { g: ball(0.105, 12), c: 0x24301c, p: [0.29 * k, 0.91, 0.91] }, { g: ball(0.035, 8), c: 0xffffff, e: 1.1, p: [0.32 * k, 0.96, 0.99] },
            { g: ball(0.09, 10), c: 0xff9a8a, p: [0.32 * k, 0.1, 0.97], s: [1, 0.6, 0.4] },
          ]),
          { g: ball(0.07, 10), c: 0x7a3a3a, p: [0, 0.08, 1.06], s: [1.5, 0.6, 0.4] },
          // 소용돌이 껍데기 화분
          { g: ball(0.78, 24), c: 0x8a5aa0, p: [0, -0.02, -0.34], s: [0.88, 1, 1] },
          ...[-1, 1].flatMap((k): Prim[] => [0.5, 0.32, 0.15].map((q, i): Prim => ({ g: ring(q, 0.075 - i * 0.012), c: [0xc79ad6, 0xe2c2ea, 0xffe9a8][i], p: [k * (0.5 + i * 0.09), -0.02, -0.34], r: [0, Math.PI / 2, 0] }))),
          { g: ball(0.56, 16), c: 0x5b3a2c, p: [0, 0.55, -0.34], s: [1, 0.35, 1] }, { g: ring(0.53, 0.085), c: 0xc79ad6, p: [0, 0.57, -0.34], r: [Math.PI / 2, 0, 0] },
          ...[[-0.3, -0.2], [0.28, -0.12], [0, -0.66], [0.32, -0.5], [-0.3, -0.55]].map(([x, z]): Prim => ({ g: ball(0.2, 10), c: 0x6cb848, p: [x, 0.74, z], s: [1, 0.8, 1] })),
          ...petals(0.02, 1.16, -0.34, 0xff9ac4), ...petals(-0.32, 1.02, -0.45, 0xfff4e0), ...petals(0.33, 1, -0.24, 0xffb35c),
        ] },
        armR: { at: [0.44, 0.9, 0.6], prims: leafArm }, armL: { at: [-0.44, 0.9, 0.6], prims: mirror(leafArm) },
      }
    },
  },
  // 나래: 바람개비를 던지는 하늘다람쥐
  narae: {
    rim: 0xa8ffe2, h: 2.05, shards: [0x8d7f8e, 0xf6ecdd, 0x3fc79d],
    parts: () => {
      const arm: Prim[] = [{ g: ball(0.15, 12), c: 0x8d7f8e }, { g: cyl(0.1, 0.11, 0.44), c: 0x8d7f8e, p: [0.11, -0.2, 0.03], r: [0, 0, 0.45] }, { g: ball(0.17, 12), c: 0xf6ecdd, p: [0.22, -0.42, 0.06] },
        // 날개막
        { g: ball(0.42, 14), c: 0xe0b9a4, p: [0.02, -0.38, -0.08], s: [0.72, 1.05, 0.12], r: [0, 0, 0.3] }]
      const pinwheel: Prim[] = [{ g: cyl(0.025, 0.03, 0.62, 6), c: 0x7a4f34, p: [0.27, -0.3, 0.24], r: [0.3, 0, 0] }, ...[0, 1, 2, 3].map((i): Prim => ({ g: cone(0.15, 0.34, 3), c: [0x3fc79d, 0xffd84a][i % 2], e: 0.3, p: [0.27 + Math.cos(i * 1.571) * 0.2, 0.04 + Math.sin(i * 1.571) * 0.2, 0.38], r: [0, 0, i * 1.571 - 1.1], s: [1, 1, 0.3] })), { g: ball(0.065, 8), c: 0xffffff, e: 1, p: [0.27, 0.04, 0.44] }]
      const leg: Prim[] = [{ g: cyl(0.12, 0.12, 0.24), c: 0x8d7f8e, p: [0, -0.08, 0] }, { g: ball(0.18, 12), c: 0xf6ecdd, p: [0, -0.22, 0.09], s: [1, 0.6, 1.5] }]
      return {
        body: { at: [0, 0.94, 0], prims: [
          { g: ball(0.52, 22), c: 0x8d7f8e, p: [0, -0.18, 0], s: [1, 1.12, 0.92] }, { g: ball(0.43, 20), c: 0xf6ecdd, p: [0, -0.2, 0.18], s: [0.92, 1.1, 0.8] },
          { g: ball(0.56, 24), c: 0x9a8c9b, p: [0, 0.52, 0.06], s: [1.12, 0.92, 0.98] }, { g: ball(0.42, 20), c: 0xf6ecdd, p: [0, 0.42, 0.3], s: [1.15, 0.78, 0.75] },
          ...[-1, 1].flatMap((k): Prim[] => [
            { g: ball(0.16, 14), c: 0x9a8c9b, p: [0.4 * k, 1, 0], s: [1, 1.1, 0.55] }, { g: ball(0.1, 10), c: 0xe0b9a4, p: [0.4 * k, 1, 0.07], s: [1, 1.1, 0.4] },
            { g: ball(0.09, 10), c: 0xff9a8a, p: [0.43 * k, 0.36, 0.52], s: [1, 0.6, 0.4] },
          ]),
          ...eyes(0.24, 0.55, 0.55, 0.155), { g: ball(0.055, 8), c: 0x4a2c34, p: [0, 0.43, 0.63] },
          // 목도리와 줄무늬
          { g: ring(0.42, 0.11, 24), c: 0x3fc79d, p: [0, 0.14, 0.03], r: [Math.PI / 2, 0, 0] }, { g: box(0.2, 0.62, 0.06), c: 0x3fc79d, p: [0.26, 0.02, -0.6], r: [0.7, -0.2, -0.2] }, { g: box(0.2, 0.5, 0.06), c: 0x2e9f7d, p: [0.06, 0.05, -0.58], r: [0.9, 0.1, 0.1] },
          { g: box(0.12, 0.05, 0.6), c: 0x5d5160, p: [0, 1.01, -0.02], r: [0.1, 0, 0] },
          // 납작하고 큰 꼬리
          { g: ball(0.5, 18), c: 0x7b6d7c, p: [0, 0.02, -0.86], s: [0.95, 1.55, 0.38], r: [-0.45, 0, 0] }, { g: ball(0.3, 14), c: 0xf6ecdd, p: [0, 0.6, -1.12], s: [1.1, 0.9, 0.45], r: [-0.45, 0, 0] },
        ] },
        armR: { at: [0.46, 1.02, 0.02], prims: [...arm, ...pinwheel] }, armL: { at: [-0.46, 1.02, 0.02], prims: mirror(arm) },
        legR: { at: [0.22, 0.27, 0.04], prims: leg }, legL: { at: [-0.22, 0.27, 0.04], prims: leg },
      }
    },
  },
  // 두둥이: 배가 북으로 된 아기 곰
  dudung: {
    rim: 0xffb9a8, h: 2.15, shards: [0x6e4636, 0xc43f4e, 0xfbeed2, 0xe9b24a],
    parts: () => {
      const arm: Prim[] = [{ g: ball(0.19, 14), c: 0x6e4636 }, { g: cyl(0.15, 0.17, 0.4), c: 0x6e4636, p: [0.1, -0.2, 0.06], r: [-0.3, 0, 0.35] }, { g: ball(0.21, 14), c: 0x835544, p: [0.18, -0.42, 0.14] },
        { g: cyl(0.045, 0.05, 0.72, 8), c: 0xd9a46a, p: [0.18, -0.3, 0.42], r: [1.15, 0, 0] }, { g: ball(0.14, 12), c: 0xfbeed2, p: [0.18, -0.15, 0.76] }, { g: ring(0.07, 0.03, 12), c: 0xc43f4e, p: [0.18, -0.2, 0.64], r: [-0.42, 0, 0] }]
      const leg: Prim[] = [{ g: cyl(0.19, 0.21, 0.28), c: 0x6e4636, p: [0, -0.08, 0] }, { g: ball(0.25, 14), c: 0x835544, p: [0, -0.24, 0.08], s: [1, 0.55, 1.3] }]
      const X = Math.PI / 2
      return {
        body: { at: [0, 0.98, 0], prims: [
          // 북통과 북면
          { g: cyl(0.72, 0.72, 0.5, 28), c: 0xc43f4e, p: [0, -0.1, 0.02], r: [X, 0, 0] }, { g: ball(0.7, 22), c: 0x6e4636, p: [0, -0.1, -0.2], s: [1, 1, 0.75] },
          { g: cyl(0.66, 0.66, 0.1, 28), c: 0xfbeed2, p: [0, -0.1, 0.29], r: [X, 0, 0] }, { g: ring(0.69, 0.07, 30), c: 0xe9b24a, m: 1, p: [0, -0.1, 0.28] }, { g: ring(0.72, 0.05, 30), c: 0xe9b24a, m: 1, p: [0, -0.1, -0.22] },
          ...Array.from({ length: 12 }, (_, i): Prim => ({ g: ball(0.045, 6), c: 0xffe9b0, m: 0.8, p: [Math.cos(i * 0.5236) * 0.74, -0.1 + Math.sin(i * 0.5236) * 0.74, 0.04] })),
          ...[0, 1, 2].map((i): Prim => ({ g: ball(0.17, 14), c: [0xc43f4e, 0x3c6fb5, 0xe9b24a][i], e: 0.35, p: [Math.cos(i * 2.094 + X) * 0.24, -0.1 + Math.sin(i * 2.094 + X) * 0.24, 0.33], s: [1, 1, 0.2] })),
          // 얼굴
          { g: ball(0.54, 24), c: 0x835544, p: [0, 0.78, 0.04], s: [1.12, 0.92, 0.95] }, { g: ball(0.26, 16), c: 0xfbeed2, p: [0, 0.65, 0.46], s: [1.15, 0.85, 0.7] }, { g: ball(0.085, 10), c: 0x2a1820, p: [0, 0.75, 0.64], s: [1.3, 0.9, 0.7] },
          ...eyes(0.24, 0.87, 0.48, 0.105),
          ...[-1, 1].flatMap((k): Prim[] => [{ g: ball(0.2, 14), c: 0x6e4636, p: [0.43 * k, 1.17, -0.02], s: [1, 1, 0.6] }, { g: ball(0.12, 10), c: 0xe79a86, p: [0.43 * k, 1.17, 0.07], s: [1, 1, 0.5] }, { g: ball(0.09, 10), c: 0xff8a7a, p: [0.42 * k, 0.7, 0.42], s: [1, 0.6, 0.4] }]),
          // 머리띠
          { g: ring(0.55, 0.06, 26), c: 0xc43f4e, p: [0, 1, 0.03], r: [X - 0.12, 0, 0], s: [1.03, 0.9, 1] }, { g: box(0.13, 0.42, 0.05), c: 0xc43f4e, p: [-0.1, 0.85, -0.58], r: [0.4, 0, -0.35] }, { g: box(0.13, 0.42, 0.05), c: 0xa3303e, p: [0.1, 0.85, -0.58], r: [0.4, 0, 0.35] },
        ] },
        armR: { at: [0.7, 1.22, 0.06], prims: arm }, armL: { at: [-0.7, 1.22, 0.06], prims: mirror(arm) },
        legR: { at: [0.32, 0.32, 0], prims: leg }, legL: { at: [-0.32, 0.32, 0], prims: leg },
      }
    },
  },

  // ── 무기: 손잡이가 아래, 날이 위. 길이는 1.3쯤 ──
  w_hammer: { rim: 0xffd0a0, h: 1.3, shards: [0x8f8388], parts: () => ({ body: { at: [0, 0, 0], prims: [
    { g: cyl(0.06, 0.07, 1.05, 8), c: 0x8a5a38, p: [0, -0.15, 0] }, { g: ball(0.09, 10), c: 0xe9b24a, m: 1, p: [0, -0.7, 0] },
    { g: box(0.78, 0.42, 0.44), c: 0x8f8a98, m: 0.7, flat: true, p: [0, 0.5, 0] }, ...[-1, 1].map((k): Prim => ({ g: box(0.1, 0.52, 0.54), c: 0xe9b24a, m: 1, p: [0.36 * k, 0.5, 0] })),
    { g: box(0.2, 0.2, 0.47), c: 0xff8a3c, e: 1.6, p: [0, 0.5, 0], r: [0, 0, Math.PI / 4] },
  ] } }) },
  w_needle: { rim: 0xc8f2ff, h: 1.3, shards: [0xbfeaff], parts: () => ({ body: { at: [0, 0, 0], prims: [
    { g: cone(0.11, 1.25, 6), c: 0xbfeaff, e: 0.7, p: [0, 0.25, 0], flat: true }, { g: cyl(0.06, 0.08, 0.3, 8), c: 0x3d6fa8, p: [0, -0.5, 0] },
    { g: ring(0.15, 0.045, 16), c: 0xe8f6ff, m: 0.8, p: [0, -0.77, 0] }, { g: ring(0.14, 0.045, 14), c: 0xe8f6ff, m: 0.8, p: [0, -0.35, 0], r: [Math.PI / 2, 0, 0] },
    ...[0, 1, 2].map((i): Prim => ({ g: cone(0.07, 0.32, 5), c: 0x8fdcff, e: 1.1, p: [Math.cos(i * 2.094) * 0.15, -0.16, Math.sin(i * 2.094) * 0.15], r: [Math.sin(i * 2.094) * 0.5, 0, -Math.cos(i * 2.094) * 0.5], flat: true })),
  ] } }) },
  w_bell: { rim: 0xfff0a0, h: 1.3, shards: [0xe9b24a], parts: () => ({ body: { at: [0, 0, 0], prims: [
    { g: cyl(0.05, 0.06, 0.75, 8), c: 0x7a3f6a, p: [0, -0.35, 0] }, { g: box(0.62, 0.09, 0.09), c: 0x7a3f6a, p: [0, 0.06, 0] },
    ...[[-0.27, -0.1, 0.17], [0.27, -0.1, 0.17], [0, 0.32, 0.25]].flatMap(([x, y, q]): Prim[] => [
      { g: ball(q, 16), c: 0xf0bd3f, m: 0.9, p: [x, y, 0] }, { g: ring(q, q * 0.16, 18), c: 0xffe9a0, m: 0.9, p: [x, y, 0], r: [Math.PI / 2, 0, 0] }, { g: ball(q * 0.3, 8), c: 0xfff3a0, e: 2, p: [x, y - q * 0.8, 0] },
    ]),
    { g: box(0.1, 0.34, 0.04), c: 0xff6f6f, p: [-0.05, -0.85, 0], r: [0, 0, 0.2] }, { g: box(0.1, 0.34, 0.04), c: 0x6fc3ff, p: [0.07, -0.85, 0], r: [0, 0, -0.2] },
  ] } }) },
  w_fan: { rim: 0xc8ffe8, h: 1.3, shards: [0x3fc79d], parts: () => ({ body: { at: [0, -0.35, 0], prims: [
    ...[-3, -2, -1, 0, 1, 2, 3].flatMap((i): Prim[] => { const a = i * 0.27; return [
      { g: box(0.05, 1.05, 0.05), c: 0x8a5a38, p: [Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0], r: [0, 0, -a] },
      { g: box(0.27, 0.58, 0.035), c: i % 2 ? 0x3fc79d : 0xf6ecdd, p: [Math.sin(a) * 0.74, Math.cos(a) * 0.74, i % 2 ? 0.02 : -0.02], r: [0, 0, -a] } ] }),
    { g: ball(0.1, 10), c: 0xe9b24a, m: 1 }, { g: box(0.05, 0.3, 0.04), c: 0xff6f6f, p: [0, -0.2, 0] },
  ] } }) },
  w_ladle: { rim: 0xd0ffb0, h: 1.3, shards: [0xc98a4a], parts: () => ({ body: { at: [0, 0, 0], prims: [
    { g: cyl(0.055, 0.07, 1.1, 8), c: 0xb87840, p: [0, -0.2, 0] }, { g: ball(0.1, 10), c: 0xd99a5a, p: [0, -0.77, 0] },
    { g: ball(0.33, 18), c: 0xc98a4a, p: [0, 0.5, 0.08], s: [1, 1, 0.75] }, { g: ring(0.31, 0.055, 22), c: 0xe2ae70, p: [0, 0.5, 0.22] }, { g: ball(0.27, 16), c: 0x8fe86a, e: 1.3, p: [0, 0.5, 0.2], s: [1, 1, 0.4] },
    { g: ball(0.07, 8), c: 0xeaffd0, e: 1.6, p: [0.08, 0.56, 0.31] },
  ] } }) },
  w_sling: { rim: 0xffe0a8, h: 1.3, shards: [0xffd84a], parts: () => ({ body: { at: [0, 0, 0], prims: [
    { g: cyl(0.075, 0.09, 0.7, 8), c: 0x9a623c, p: [0, -0.42, 0] }, ...[-1, 1].flatMap((k): Prim[] => [{ g: cyl(0.055, 0.07, 0.58, 8), c: 0x9a623c, p: [0.17 * k, 0.1, 0], r: [0, 0, -0.55 * k] }, { g: ball(0.08, 10), c: 0xff7f93, p: [0.32 * k, 0.34, 0] }, { g: cyl(0.022, 0.022, 0.4, 5), c: 0xff7f93, p: [0.17 * k, 0.33, -0.08], r: [0, 0, Math.PI / 2] }]),
    ...[0, 1, 2, 3, 4].map((i): Prim => ({ g: cone(0.1, 0.26, 4), c: 0xffd84a, e: 1.5, p: [-Math.sin(i * 1.257) * 0.13, 0.42 + Math.cos(i * 1.257) * 0.13, 0], r: [0, 0, i * 1.257], s: [1, 1, 0.5] })), { g: ball(0.1, 10), c: 0xffe88a, e: 1.5, p: [0, 0.42, 0], s: [1, 1, 0.6] },
  ] } }) },

  // ── 적: 유적의 돌에 수정이 파고들어 깨어난 것들 ──
  pebble: {
    rim: 0xb083ff, h: 1.35, shards: [0x6a6178, 0x4b4458, 0xe05cff],
    parts: () => {
      const fist: Prim[] = [{ g: rock(0.3), c: 0x5b5369, p: [0.1, -0.22, 0.1], flat: true }]
      const leg: Prim[] = [{ g: rock(0.2), c: 0x4b4458, p: [0, -0.06, 0.04], flat: true }]
      return {
        body: { at: [0, 0.68, 0], prims: [
          { g: rock(0.58, 1), c: 0x746a84, s: [1.05, 0.95, 0.9], flat: true },
          { g: box(0.62, 0.15, 0.2), c: 0x4b4458, p: [0, 0.27, 0.43], r: [0.2, 0, 0] },
          ...[-1, 1].map((k): Prim => ({ g: gem(0.11), c: 0xff6bea, e: 3, p: [0.2 * k, 0.1, 0.51], s: [1.25, 0.8, 0.5], r: [0, 0, 0.35 * k] })),
          { g: gem(0.24), c: 0xd04dff, e: 1.1, p: [0.16, 0.56, -0.16], s: [0.7, 1.9, 0.7], r: [-0.3, 0, -0.3] },
          { g: gem(0.17), c: 0xe27bff, e: 1.1, p: [-0.16, 0.5, -0.24], s: [0.7, 1.8, 0.7], r: [-0.5, 0, 0.4] },
        ] },
        armR: { at: [0.56, 0.72, 0.08], prims: fist }, armL: { at: [-0.56, 0.72, 0.08], prims: mirror(fist) },
        legR: { at: [0.24, 0.2, 0], prims: leg }, legL: { at: [-0.24, 0.2, 0], prims: leg },
      }
    },
  },
  spitter: {
    rim: 0x6ff0d8, h: 1.9, shards: [0x3e6b70, 0x29484f, 0x52ffe0],
    parts: () => ({
      body: { at: [0, 1.1, 0], prims: [
        { g: new THREE.LatheGeometry([[0.05, -0.75], [0.34, -0.5], [0.55, -0.08], [0.44, 0.3], [0.52, 0.48], [0.42, 0.52]].map(([a, b]) => new THREE.Vector2(a, b)), 9), c: 0x4b7f84, flat: true },
        { g: ball(0.4, 12), c: 0x52ffe0, e: 2.1, p: [0, 0.4, 0], s: [1, 0.35, 1] },
        ...[-1, 1].map((k): Prim => ({ g: gem(0.1), c: 0x8dfff0, e: 3, p: [0.2 * k, 0, 0.5], s: [0.8, 1.4, 0.5] })),
        { g: ring(0.53, 0.05), c: 0xd0a048, m: 1, p: [0, 0.1, 0], r: [Math.PI / 2, 0, 0] },
      ] },
      spin: { at: [0, 1.05, 0], prims: [0, 1, 2, 3].map((i): Prim => ({ g: gem(0.18), c: 0x52ffe0, e: 1.2, p: [Math.cos(i * 1.571) * 0.86, Math.sin(i * 2) * 0.12, Math.sin(i * 1.571) * 0.86], s: [0.6, 1.6, 0.6] })) },
    }),
  },
  roller: {
    rim: 0xff8f6b, h: 1.5, shards: [0x7d4a42, 0x54302e, 0xff5a3c],
    parts: () => ({
      body: { at: [0, 0.78, 0], prims: [] },
      spin: { at: [0, 0.78, 0], prims: [
        { g: rock(0.68, 1), c: 0x7d4a42, flat: true },
        { g: ring(0.64, 0.12, 14), c: 0x54302e, flat: true }, { g: ring(0.64, 0.12, 14), c: 0x54302e, r: [0, Math.PI / 2, 0], flat: true },
        ...Array.from(rock(0.8).attributes.position.array).reduce<Prim[]>((a, _, i, arr) => {
          if (i % 9 === 0 && a.length < 14) {
            const v = new THREE.Vector3(arr[i], arr[i + 1], arr[i + 2]), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()))
            a.push({ g: cone(0.14, 0.42, 5), c: 0xff5a3c, e: 1.3, p: [v.x, v.y, v.z], r: [e.x, e.y, e.z], flat: true })
          }
          return a
        }, []),
      ] },
    }),
  },
  bomber: {
    rim: 0xffc46b, h: 1.45, shards: [0xe0b070, 0x8f3f5e, 0xffa033],
    parts: () => {
      const leg: Prim[] = [{ g: ball(0.16, 10), c: 0x9c7a55, p: [0, -0.05, 0.05], s: [1, 0.8, 1.3] }]
      return {
        body: { at: [0, 0.58, 0], prims: [
          { g: cyl(0.3, 0.4, 0.62, 12), c: 0xecd2a4 },
          { g: new THREE.SphereGeometry(0.72, 18, 9, 0, 6.2832, 0, 1.75), c: 0xa8456c, p: [0, 0.22, 0], s: [1, 0.85, 1] },
          ...[[0, 0.82, 0, 0.17], [0.42, 0.62, 0.2, 0.14], [-0.38, 0.62, 0.3, 0.16], [0.05, 0.6, -0.5, 0.17], [-0.48, 0.56, -0.22, 0.12]].map(([x, y, z, r]): Prim => ({ g: ball(r, 10), c: 0xffb33a, e: 2.2, p: [x, y, z] })),
          ...eyes(0.14, 0.02, 0.37, 0.09),
        ] },
        legR: { at: [0.18, 0.18, 0], prims: leg }, legL: { at: [-0.18, 0.18, 0], prims: leg },
      }
    },
  },
  brute: {
    rim: 0x9db4ff, h: 3.1, shards: [0x59627d, 0x3b4259, 0x6a8cff],
    parts: () => {
      const arm: Prim[] = [{ g: rock(0.42, 1), c: 0x59627d, flat: true }, { g: rock(0.36), c: 0x3b4259, p: [0.16, -0.5, 0.06], flat: true }, { g: rock(0.56, 1), c: 0x6b7593, p: [0.2, -1.02, 0.14], flat: true }, { g: gem(0.25), c: 0x6a8cff, e: 1.6, p: [0.2, 0.36, -0.06], s: [0.7, 1.7, 0.7], r: [0, 0, -0.35] }]
      const leg: Prim[] = [{ g: rock(0.4), c: 0x3b4259, p: [0, -0.1, 0.05], s: [1, 1.1, 1.15], flat: true }]
      return {
        body: { at: [0, 1.6, 0], prims: [
          { g: rock(0.95, 1), c: 0x6b7593, s: [1.15, 0.95, 0.85], flat: true }, { g: rock(0.62), c: 0x59627d, p: [0, -0.62, 0], flat: true },
          { g: gem(0.3), c: 0x7d9cff, e: 2.5, p: [0, 0.02, 0.78], s: [0.9, 1.3, 0.5] },
          { g: rock(0.42, 1), c: 0x59627d, p: [0, 0.82, 0.36], flat: true }, { g: box(0.62, 0.14, 0.28), c: 0x3b4259, p: [0, 0.99, 0.58], r: [0.25, 0, 0] },
          ...[-1, 1].map((k): Prim => ({ g: gem(0.09), c: 0xaec2ff, e: 3.2, p: [0.16 * k, 0.85, 0.74], s: [1.3, 0.8, 0.5] })),
          { g: gem(0.34), c: 0x6a8cff, e: 1.2, p: [-0.35, 0.85, -0.45], s: [0.6, 1.9, 0.6], r: [-0.4, 0, 0.4] }, { g: gem(0.27), c: 0x86a2ff, e: 1.2, p: [0.3, 0.8, -0.5], s: [0.6, 1.8, 0.6], r: [-0.5, 0, -0.3] },
        ] },
        armR: { at: [1.18, 2.02, 0.05], prims: arm }, armL: { at: [-1.18, 2.02, 0.05], prims: mirror(arm) },
        legR: { at: [0.5, 0.48, 0], prims: leg }, legL: { at: [-0.5, 0.48, 0], prims: leg },
      }
    },
  },
  // 거암왕: 무너진 성문을 갑옷처럼 두른 보스
  boss: {
    rim: 0xff7ad0, h: 5.6, shards: [0x554a5e, 0x393142, 0xff4fc0, 0xd9a441],
    parts: () => {
      const arm: Prim[] = [
        { g: rock(0.85, 1), c: 0x5f5369, flat: true }, { g: cyl(0.9, 0.7, 0.3, 7), c: 0xd9a441, m: 1, p: [0.1, 0.35, 0], r: [0, 0, -0.4], flat: true },
        { g: rock(0.62), c: 0x393142, p: [0.3, -0.95, 0.1], flat: true }, { g: rock(1, 1), c: 0x6d6078, p: [0.35, -1.95, 0.25], flat: true },
        ...[-0.45, 0, 0.45].map((z): Prim => ({ g: gem(0.28), c: 0xff4fc0, e: 1.6, p: [1.05, -1.8, 0.25 + z], s: [1.7, 0.6, 0.6] })),
      ]
      const leg: Prim[] = [{ g: rock(0.7, 1), c: 0x4a4053, p: [0, -0.15, 0.08], s: [1, 1.15, 1.2], flat: true }]
      return {
        body: { at: [0, 2.9, 0], prims: [
          { g: rock(1.75, 1), c: 0x6d6078, s: [1.15, 0.95, 0.85], flat: true }, { g: rock(1.1, 1), c: 0x4a4053, p: [0, -1.25, 0], flat: true },
          { g: ring(0.66, 0.16, 10), c: 0xd9a441, m: 1, p: [0, 0.05, 1.42] }, { g: gem(0.52), c: 0xff4fc0, e: 3, p: [0, 0.05, 1.4], s: [1, 1.15, 0.6] },
          { g: rock(0.72, 1), c: 0x5f5369, p: [0, 1.5, 0.62], flat: true }, { g: box(1.1, 0.24, 0.5), c: 0x393142, p: [0, 1.76, 1.02], r: [0.3, 0, 0] },
          ...[-1, 1].map((k): Prim => ({ g: gem(0.17), c: 0xff9ae0, e: 3.6, p: [0.29 * k, 1.5, 1.28], s: [1.4, 0.75, 0.5], r: [0, 0, 0.3 * k] })),
          ...[-2, -1, 0, 1, 2].map((k): Prim => ({ g: cone(0.17, 0.85 - Math.abs(k) * 0.12, 5), c: 0xd9a441, m: 1, p: [k * 0.27, 2.35 - Math.abs(k) * 0.07, 0.62], r: [0, 0, -k * 0.14], flat: true })),
          ...[[-0.95, 1.15, -0.8, 0.62], [0.85, 1.25, -0.85, 0.7], [0, 1.1, -1.25, 0.8], [-1.4, 0.5, -0.8, 0.5], [1.4, 0.45, -0.8, 0.5]].map(([x, y, z, s]): Prim => ({ g: gem(s), c: 0xff4fc0, e: 0.9, p: [x, y, z], s: [0.55, 1.9, 0.55], r: [-0.5, 0, -x * 0.4] })),
        ] },
        armR: { at: [2.2, 3.6, 0.1], prims: arm }, armL: { at: [-2.2, 3.6, 0.1], prims: mirror(arm) },
        legR: { at: [0.85, 0.85, 0], prims: leg }, legL: { at: [-0.85, 0.85, 0], prims: leg },
      }
    },
  },
}

const cache = new Map<string, Record<string, { at: [number, number, number]; geo: THREE.BufferGeometry | null }>>()

export const shardsOf = (name: string) => SPECS[name].shards

export function makeRig(name: string): Rig {
  const spec = SPECS[name]
  let geos = cache.get(name)
  if (!geos) {
    geos = {}
    for (const [k, v] of Object.entries(spec.parts())) geos[k] = { at: v.at, geo: v.prims.length ? build(v.prims) : null }
    cache.set(name, geos)
  }
  const { mat, u } = charMaterial(spec.rim)
  const root = new THREE.Group(), body = new THREE.Group(), out: Partial<Record<string, THREE.Object3D>> = {}
  root.add(body)
  for (const [k, v] of Object.entries(geos)) {
    if (!v.geo) continue
    const m = new THREE.Mesh(v.geo, mat)
    m.castShadow = m.receiveShadow = true
    m.position.set(...v.at)
    // 다리는 몸의 찌그러짐을 따라가지 않습니다.
    ;(k.startsWith('leg') ? root : body).add(m)
    out[k] = m
  }
  return { root, body, armL: out.armL, armR: out.armR, legL: out.legL, legR: out.legR, spin: out.spin, u, mat, h: spec.h }
}

/** 나래가 던지는 바람개비 */
export function pinwheelGeo(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), v: number[] = []
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571, at = (r: number, t: number, y: number) => v.push(Math.cos(a + t) * r, y, Math.sin(a + t) * r)
    at(0.05, 0, 0); at(1, 0, 0); at(0.75, 0.85, 0.16)
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  return g
}

/** 떨어진 무기 위로 솟는 빛기둥 (아래가 밝고 위로 사라집니다) */
export function beamGeo(): THREE.BufferGeometry {
  const a = new THREE.CylinderGeometry(0.1, 0.24, 1, 12, 1, true).translate(0, 0.5, 0), b = new THREE.CircleGeometry(1.15, 24).rotateX(-Math.PI / 2).translate(0, 0.04, 0)
  const tint = (g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number) => {
    const p = g.attributes.position, c: number[] = []
    for (let i = 0; i < p.count; i++) { const k = f(p.getX(i), p.getY(i), p.getZ(i)); c.push(k, k, k) }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3))
  }
  tint(a, (_x, y) => (y > 0.5 ? 0 : 0.8))
  tint(b, (x, _y, z) => (Math.hypot(x, z) > 0.1 ? 0 : 0.9))
  return mergeGeometries([a, b])
}
