import * as THREE from 'three'

export const rand = (a = 1, b?: number) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a))
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** 프레임 속도와 무관한 감쇠 보간 계수 */
export const damp = (k: number, dt: number) => 1 - Math.exp(-k * dt)
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]

export type RGB = readonly [number, number, number]

/** 반복 가능한 프랙탈 노이즈. 불, 연기, 균열, 구름이 모두 이 한 장을 씁니다. */
export function makeNoise(size = 256): THREE.DataTexture {
  const out = new Float32Array(size * size)
  let amp = 1
  for (let cells = 4; cells <= 64; cells *= 2) {
    const g = Float32Array.from({ length: cells * cells }, () => Math.random())
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells
        const x0 = Math.floor(fx), y0 = Math.floor(fy)
        let tx = fx - x0, ty = fy - y0
        tx = tx * tx * (3 - 2 * tx)
        ty = ty * ty * (3 - 2 * ty)
        const at = (i: number, j: number) => g[(j % cells) * cells + (i % cells)]
        out[y * size + x] += amp * lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty)
      }
    amp *= 0.55
  }
  let lo = Infinity, hi = -Infinity
  for (const v of out) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
  const px = new Uint8Array(size * size * 4)
  out.forEach((v, i) => px.fill(((v - lo) / (hi - lo)) * 255, i * 4, i * 4 + 4))
  const t = new THREE.DataTexture(px, size, size)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
