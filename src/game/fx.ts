import * as THREE from 'three'
import { clamp, rand, type RGB } from './util'

/** 입자 모양 */
export const GLOW = 0, SPARK = 1, FIRE = 2, SMOKE = 3, STAR = 4

/** 바닥 이펙트 모양 */
export const G = { ring: 0, warn: 1, line: 2, scorch: 3, lava: 4, frost: 5, portal: 6, cone: 7, foot: 8 } as const

export type Elem = 'fire' | 'ice' | 'bolt' | 'rock' | 'void' | 'leaf' | 'wind' | 'drum'
export const ELEM: Record<Elem, { hot: RGB; mid: RGB; css: string }> = {
  fire: { hot: [5, 2.1, 0.5], mid: [2.3, 0.4, 0.04], css: '#ffb03a' },
  ice: { hot: [0.9, 2.3, 3.8], mid: [0.22, 0.85, 1.9], css: '#a5ecff' },
  bolt: { hot: [4.2, 4, 1.3], mid: [2.5, 1.9, 0.35], css: '#fff27a' },
  rock: { hot: [2.6, 2.1, 1.5], mid: [1.1, 0.8, 0.5], css: '#fff3dc' },
  void: { hot: [4.2, 1, 3.3], mid: [2, 0.3, 1.9], css: '#ff8ce6' },
  leaf: { hot: [1.6, 3.6, 0.6], mid: [0.5, 1.5, 0.15], css: '#c9f27a' },
  wind: { hot: [1.2, 3.4, 2.6], mid: [0.25, 1.35, 0.95], css: '#9dffe0' },
  drum: { hot: [4.2, 1.5, 1.4], mid: [2, 0.4, 0.45], css: '#ffb0bb' },
}

export const PETALS = [0xff9ac4, 0xffe27a, 0x7cc452, 0xa6e04f]
const MAX_P = 2600
const MAX_D = 320
const MAX_S = 110

type POpt = { life: number; size: number; grow?: number; kind?: number; add?: number; drag?: number; grav?: number; a?: number }

const pVert = /* glsl */ `
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec4 iDat;
varying vec2 vUv; varying vec4 vCol; varying vec4 vDat;
void main(){
  vUv=uv; vCol=iCol; vDat=iDat;
  vec4 mv=viewMatrix*vec4(iPos,1.);
  vec2 c=position.xy; float s=iDat.x;
  if(abs(iDat.z-1.)<.5){
    vec2 v=(viewMatrix*vec4(iVel,0.)).xy; float l=length(v); vec2 d=l>.001?v/l:vec2(0.,1.);
    mv.xy+=d*c.y*s*(1.+l*.16)+vec2(-d.y,d.x)*c.x*s*.34;
  } else {
    float a=iDat.w*6.283+(iDat.z>1.5&&iDat.z<3.5?iDat.y*1.6*(iDat.w-.5):0.); float k=cos(a),n=sin(a);
    mv.xy+=mat2(k,n,-n,k)*c*s;
  }
  gl_Position=projectionMatrix*mv;
}`
const pFrag = /* glsl */ `
uniform sampler2D uNoise; varying vec2 vUv; varying vec4 vCol; varying vec4 vDat;
void main(){
  vec2 p=vUv*2.-1.; float r=length(p), t=vDat.y, a=0.; vec3 c=vCol.rgb; float add=vCol.a;
  if(vDat.z<.5){ a=pow(max(0.,1.-r),2.)*(1.-t); }
  else if(vDat.z<1.5){ a=max(0.,1.-abs(p.x))*smoothstep(1.,.1,abs(p.y)); a*=a*(1.-t*t)*1.6; c=mix(c,c*1.8+.4,pow(max(0.,1.-abs(p.x)),4.)); }
  else if(vDat.z<3.5){
    float n=texture2D(uNoise,vUv*.42+vec2(vDat.w*7.3,vDat.w*3.1-t*.22)).r;
    float m=smoothstep(1.,.15,r);
    if(vDat.z<2.5){ float e=m*(.45+n); a=smoothstep(t*1.15,t*1.15+.28,e); c*=mix(.3,1.5,smoothstep(t*1.1,t*1.1+.75,e)); add=mix(add,.15,t); }
    else { a=m*smoothstep(.15+t*.5,.75+t*.35,n*m+.25)*(1.-t)*.75; c*=.65+n*.6; }
  } else { float q=max(0.,1.-abs(p.x*p.y)*26.); a=pow(max(0.,1.-r),1.4)*q*(1.-t)*1.3+pow(max(0.,1.-r*1.9),2.)*(1.-t); }
  a=clamp(a*vDat.a*0.+a,0.,1.);
  if(a<.004) discard;
  gl_FragColor=vec4(c*a,a*(1.-add));
}`

const gFrag = /* glsl */ `
uniform sampler2D uNoise; uniform float uMode,uT,uSeed,uTime,uP; uniform vec3 uCol; varying vec2 vUv;
vec2 h2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453); }
float crack(vec2 p){ vec2 n=floor(p),f=fract(p); float a=8.,b=8.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); float d=length(g+h2(n+g)-f); if(d<a){b=a;a=d;}else if(d<b)b=d; } return b-a; }
void main(){
  vec2 p=vUv*2.-1.; float r=length(p),an=atan(p.y,p.x),a=0.,add=1.; vec3 c=uCol;
  float n=texture2D(uNoise,p*.33+uSeed).r, n2=texture2D(uNoise,vec2(an*.318+uSeed,uT*.3+r*.35)).r;
  if(uMode<.5){ float R=1.-pow(1.-uT,3.); float w=mix(.32,.05,uT); float d=(r-R*.94)/w;
    a=smoothstep(-1.,0.,d)*smoothstep(.3,0.,d); a*=smoothstep(uT*.75,uT*.75+.35,n2+.1)*(1.-uT); a+=.05*(1.-uT)*(1.-uT)*smoothstep(R,0.,r); }
  else if(uMode<1.5){ float e=smoothstep(.93,.96,r)*smoothstep(1.,.985,r); float f=step(r,uT)*(.16+.5*smoothstep(uT-.22,uT,r)); float k=smoothstep(.98,.9,r);
    a=e*.95+f*k+.1*k+.06*step(.5,fract(an*2.546+uTime*.3))*k; add=.35; }
  else if(uMode<2.5){ float e=max(smoothstep(.88,.94,abs(p.x)),smoothstep(.975,.99,abs(p.y))); float v=vUv.y; a=e*.9+.12+step(v,uT)*(.18+.45*smoothstep(uT-.15,uT,v)); a+=.16*step(.6,fract(v*7.+abs(p.x)*.6-uTime*2.5)); add=.35; }
  else if(uMode<3.5){ float m=smoothstep(1.,.2,r+(n-.5)*.9); a=m*.72*smoothstep(1.,.6,uT); c=vec3(.012,.01,.012); add=0.; float h=smoothstep(.12,0.,uT)*smoothstep(.55,.75,n)*m; c+=uCol*h*1.3; }
  else if(uMode<4.5){ float R=min(1.,uT*9.); float k=crack(p*3.4+uSeed*40.); float m=smoothstep(R,R*.35,r+(n-.5)*.35);
    float w=mix(.16,.045,uT); float q=smoothstep(w,0.,k)*m; float cool=pow(1.-uT,1.5); float ash=m*.6*smoothstep(1.,.7,uT);
    a=max(ash,q); c=mix(vec3(.02,.016,.018),uCol*(.15+1.5*cool)*(1.+.3*sin(uTime*5.+r*9.)),q); add=q*.5; }
  else if(uMode<5.5){ float R=min(1.,uT*8.); float k=crack(p*4.5+uSeed*30.); float m=smoothstep(R,R*.6,r+(n-.5)*.5); a=m*(.14+.55*smoothstep(.1,0.,k)+.2*n)*smoothstep(1.,.5,uT)*.7; add=.1; }
  else if(uMode<6.5){ float s=sin(an*3.+r*9.-uTime*7.); float env=smoothstep(0.,.2,uT)*smoothstep(1.,.8,uT); a=(smoothstep(.1,1.,s)*.65+.25)*smoothstep(1.,.65,r)*env; c=mix(c*.25,c*1.3,smoothstep(.2,.9,r)); add=.5; }
  else if(uMode<7.5){ float q=abs(atan(p.x,p.y)); float R=min(1.,uT*2.6+.3); float m=smoothstep(uP,uP*.55,q)*smoothstep(R,R-.25,r);
    a=m*smoothstep(uT*1.05,uT*1.05+.35,n2*.7+r*.55)*(1.-uT)*1.1; c*=mix(1.5,.55,r); }
  else { float e=smoothstep(.76,.84,r)*smoothstep(1.,.92,r); a=e*.8+.1*smoothstep(1.,.3,r); add=.6; }
  a=clamp(a,0.,1.); if(a<.004) discard; gl_FragColor=vec4(c*a,a*(1.-add));
}`

type Ground = { m: THREE.Mesh; u: Record<string, THREE.IUniform>; t: number; life: number; on: boolean; hold: boolean }
type Bolt = { m: THREE.Mesh; a: THREE.Vector3; b: THREE.Vector3; t: number; life: number; w: number; next: number }
export type GroundHandle = { set(x: number, z: number): void; end(): void }

const BOLT_N = 15

export class FX {
  scene: THREE.Scene
  cam: THREE.Camera
  time = 0
  /** 저사양에서 입자 수를 줄이는 비율 */
  density = 1
  ripples: { x: number; y: number; z: number; t: number; life: number; r: number; k: number }[] = []

  private n = 0
  private pos = new Float32Array(MAX_P * 3)
  private vel = new Float32Array(MAX_P * 3)
  private col = new Float32Array(MAX_P * 4)
  private dat = new Float32Array(MAX_P * 4)
  /** age, life, size, grow, drag, grav */
  private sim = new Float32Array(MAX_P * 6)
  private pGeo = new THREE.InstancedBufferGeometry()
  private attrs: THREE.InstancedBufferAttribute[] = []
  private grounds: Ground[] = []
  private gi = 0
  private bolts: Bolt[] = []
  private lights: { l: THREE.PointLight; t: number; life: number; k: number }[] = []
  private deb: THREE.InstancedMesh
  private debS: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3; t: number; life: number }[] = []
  private di = 0
  private spk: THREE.InstancedMesh
  private spkS: { p: THREE.Vector3; q: THREE.Quaternion; h: number; w: number; t: number; life: number }[] = []
  private si = 0

  constructor(scene: THREE.Scene, cam: THREE.Camera, noise: THREE.Texture) {
    this.scene = scene
    this.cam = cam
    const quad = new THREE.PlaneGeometry(1, 1)
    this.pGeo.index = quad.index
    this.pGeo.setAttribute('position', quad.attributes.position)
    this.pGeo.setAttribute('uv', quad.attributes.uv)
    const add = (name: string, arr: Float32Array, size: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, size)
      a.setUsage(THREE.DynamicDrawUsage)
      this.pGeo.setAttribute(name, a)
      this.attrs.push(a)
    }
    add('iPos', this.pos, 3)
    add('iVel', this.vel, 3)
    add('iCol', this.col, 4)
    add('iDat', this.dat, 4)
    const blend = {
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    } as const
    const pm = new THREE.Mesh(this.pGeo, new THREE.ShaderMaterial({
      ...blend, uniforms: { uNoise: { value: noise } }, vertexShader: pVert, fragmentShader: pFrag.replace('a=clamp(a*vDat.a*0.+a,0.,1.);', 'a=clamp(a,0.,1.);'),
    }))
    pm.frustumCulled = false
    pm.renderOrder = 20
    scene.add(pm)

    const gq = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    // uv.y=1 이 +Z(앞쪽)를 향하도록 뒤집습니다.
    const uv = gq.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i))
    for (let i = 0; i < 72; i++) {
      const u: Record<string, THREE.IUniform> = {
        uNoise: { value: noise }, uMode: { value: 0 }, uT: { value: 0 }, uSeed: { value: 0 }, uTime: { value: 0 }, uP: { value: 0 }, uCol: { value: new THREE.Color() },
      }
      const m = new THREE.Mesh(gq, new THREE.ShaderMaterial({
        ...blend, uniforms: u, fragmentShader: gFrag, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      }))
      m.visible = false
      scene.add(m)
      this.grounds.push({ m, u, t: 0, life: 1, on: false, hold: false })
    }

    for (let i = 0; i < 22; i++) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_N * 6), 3).setUsage(THREE.DynamicDrawUsage))
      const side = new Float32Array(BOLT_N * 2), idx: number[] = []
      for (let k = 0; k < BOLT_N; k++) {
        side[k * 2] = -1
        side[k * 2 + 1] = 1
        if (k) idx.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2, k * 2 - 1, k * 2 + 1)
      }
      g.setAttribute('side', new THREE.BufferAttribute(side, 1))
      g.setIndex(idx)
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        ...blend, side: THREE.DoubleSide, uniforms: { uCol: { value: new THREE.Color() }, uA: { value: 1 } },
        vertexShader: 'attribute float side; varying float s; void main(){ s=side; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform vec3 uCol; uniform float uA; varying float s; void main(){ float d=1.-abs(s); gl_FragColor=vec4((uCol*pow(d,2.)+vec3(7.)*smoothstep(.72,.95,d))*uA,0.); }',
      }))
      m.frustumCulled = false
      m.visible = false
      m.renderOrder = 21
      scene.add(m)
      this.bolts.push({ m, a: new THREE.Vector3(), b: new THREE.Vector3(), t: 0, life: 0, w: 0, next: 0 })
    }

    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 13, 1.6)
      scene.add(l)
      this.lights.push({ l, t: 1, life: 1, k: 0 })
    }

    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number) => {
      const m = new THREE.InstancedMesh(geo, mat, count)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      m.frustumCulled = false
      m.castShadow = true
      const zero = new THREE.Matrix4().makeScale(0, 0, 0), white = new THREE.Color(1, 1, 1)
      for (let i = 0; i < count; i++) { m.setMatrixAt(i, zero); m.setColorAt(i, white) }
      scene.add(m)
      return m
    }
    this.deb = mk(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.55, flatShading: true }), MAX_D)
    for (let i = 0; i < MAX_D; i++) this.debS.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), t: 1, life: 0 })
    this.spk = mk(new THREE.ConeGeometry(0.5, 1, 5).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.15, flatShading: true, emissive: 0x1c5f8c, emissiveIntensity: 0.8 }), MAX_S)
    for (let i = 0; i < MAX_S; i++) this.spkS.push({ p: new THREE.Vector3(), q: new THREE.Quaternion(), h: 0, w: 0, t: 1, life: 0 })
  }

  p(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: RGB, o: POpt) {
    if (this.n >= MAX_P) return
    const i = this.n++
    this.pos.set([x, y, z], i * 3)
    this.vel.set([vx, vy, vz], i * 3)
    this.col.set([c[0], c[1], c[2], o.add ?? 1], i * 4)
    this.dat.set([o.size, 0, o.kind ?? GLOW, Math.random()], i * 4)
    this.sim.set([0, o.life, o.size, o.grow ?? 0, o.drag ?? 0, o.grav ?? 0], i * 6)
  }

  private cnt(n: number) { return Math.max(1, Math.round(n * this.density)) }

  /** dir 방향으로 부챗살처럼 튀는 불꽃 */
  sparks(x: number, y: number, z: number, dx: number, dz: number, n: number, c: RGB, speed = 11, spread = 0.9, size = 0.3) {
    for (let i = this.cnt(n); i--;) {
      const s = speed * rand(0.25, 1.15)
      this.p(x, y, z, (dx + rand(-spread, spread)) * s, rand(-0.1, 0.75) * s, (dz + rand(-spread, spread)) * s, c,
        { life: rand(0.14, 0.5), size: size * rand(0.5, 1.2), kind: SPARK, drag: 3.2, grav: 17 })
    }
  }

  fire(x: number, y: number, z: number, n: number, r: number, c: RGB, size = 1.1, up = 2.4) {
    for (let i = this.cnt(n); i--;) {
      const a = rand(6.283), d = Math.sqrt(Math.random()) * r
      this.p(x + Math.cos(a) * d, y + rand(0.3), z + Math.sin(a) * d, Math.cos(a) * r * 1.4, rand(0.4, 1) * up, Math.sin(a) * r * 1.4, c,
        { life: rand(0.3, 0.7), size: size * rand(0.6, 1.2), grow: size, kind: FIRE, add: 0.4, drag: 2.5 })
    }
  }

  smoke(x: number, y: number, z: number, n: number, r: number, c: RGB = [0.16, 0.14, 0.15], size = 1.4) {
    for (let i = this.cnt(n); i--;) {
      const a = rand(6.283), s = rand(0.3, 1) * r
      this.p(x + Math.cos(a) * s * 0.4, y + rand(0.3), z + Math.sin(a) * s * 0.4, Math.cos(a) * s * 2.2, rand(0.5, 1.9), Math.sin(a) * s * 2.2, c,
        { life: rand(0.6, 1.3), size: size * rand(0.6, 1.1), grow: size * 1.3, kind: SMOKE, add: 0, drag: 2.6 })
    }
  }

  flash(x: number, y: number, z: number, c: RGB, size = 2) {
    this.p(x, y, z, 0, 0, 0, c, { life: 0.13, size, kind: STAR })
    this.p(x, y, z, 0, 0, 0, [c[0] * 0.3, c[1] * 0.3, c[2] * 0.3], { life: 0.17, size: size * 1.2, kind: GLOW })
  }

  ground(mode: number, x: number, z: number, r: number, life: number, c: RGB, o: { rz?: number; rot?: number; p?: number; hold?: boolean } = {}): GroundHandle {
    let g = this.grounds[0]
    for (let k = 0; k < this.grounds.length; k++) {
      g = this.grounds[this.gi++ % this.grounds.length]
      if (!g.on || !g.hold) break
    }
    g.on = true
    g.hold = o.hold ?? false
    g.t = 0
    g.life = life
    g.m.visible = true
    g.m.position.set(x, 0.035 + (this.gi % 24) * 0.0012, z)
    g.m.rotation.y = o.rot ?? 0
    g.m.scale.set(r, 1, o.rz ?? r)
    g.m.renderOrder = mode === G.scorch || mode === G.lava || mode === G.frost ? 1 : mode === G.ring || mode === G.cone ? 6 : 4
    g.u.uMode.value = mode
    g.u.uSeed.value = Math.random()
    g.u.uP.value = o.p ?? 0
    g.u.uT.value = 0
    ;(g.u.uCol.value as THREE.Color).setRGB(c[0], c[1], c[2])
    const mine = g
    return { set: (a, b) => { mine.m.position.x = a; mine.m.position.z = b }, end: () => { mine.on = false; mine.m.visible = false } }
  }

  light(x: number, y: number, z: number, c: RGB, k = 60, life = 0.25) {
    const s = this.lights.reduce((a, b) => ((1 - a.t / a.life) * a.k <= (1 - b.t / b.life) * b.k ? a : b))
    const m = Math.max(c[0], c[1], c[2])
    s.l.color.setRGB(c[0] / m, c[1] / m, c[2] / m)
    s.l.position.set(x, y, z)
    s.t = 0
    s.life = life
    s.k = k
  }

  ripple(x: number, y: number, z: number, r: number, k = 1, life = 0.45) {
    if (this.ripples.length >= 4) this.ripples.shift()
    this.ripples.push({ x, y, z, t: 0, life, r, k })
  }

  debris(x: number, y: number, z: number, n: number, colors: readonly number[], dx: number, dz: number, power: number, size = 0.3, glow = 0) {
    const c = new THREE.Color()
    for (let i = this.cnt(n); i--;) {
      const j = this.di++ % MAX_D, d = this.debS[j], a = rand(6.283), s = power * rand(0.35, 1)
      d.p.set(x + Math.cos(a) * 0.3, y + rand(-0.3, 0.5), z + Math.sin(a) * 0.3)
      d.v.set(Math.cos(a) * s * 0.6 + dx * s, rand(2.5, 8) * (0.5 + power * 0.07), Math.sin(a) * s * 0.6 + dz * s)
      d.w.set(rand(-14, 14), rand(-14, 14), rand(-14, 14))
      d.s.set(size * rand(0.5, 1.4), size * rand(0.4, 1), size * rand(0.5, 1.5))
      d.t = 0
      d.life = rand(1.1, 2.3)
      c.setHex(colors[Math.floor(Math.random() * colors.length)])
      if (glow && Math.random() < 0.45) c.multiplyScalar(1 + glow)
      this.deb.setColorAt(j, c)
    }
    this.deb.instanceColor!.needsUpdate = true
  }

  spike(x: number, z: number, h: number, w: number, life: number, lx = 0, lz = 0) {
    const s = this.spkS[this.si]
    s.p.set(x, -0.1, z)
    s.q.setFromEuler(new THREE.Euler(lz * 0.5 + rand(-0.15, 0.15), rand(6), -lx * 0.5 + rand(-0.15, 0.15)))
    s.h = h; s.w = w; s.t = 0; s.life = life
    this.spk.setColorAt(this.si, new THREE.Color().setHSL(0.54 + rand(0.05), 0.75, rand(0.6, 0.85)))
    this.spk.instanceColor!.needsUpdate = true
    this.si = (this.si + 1) % MAX_S
  }

  bolt(ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: RGB, w = 0.34, life = 0.2) {
    const b = this.bolts.reduce((p, q) => (p.life - p.t < q.life - q.t ? p : q))
    b.a.set(ax, ay, az)
    b.b.set(bx, by, bz)
    b.t = 0; b.life = life; b.w = w; b.next = 0
    b.m.visible = true
    ;((b.m.material as THREE.ShaderMaterial).uniforms.uCol.value as THREE.Color).setRGB(c[0], c[1], c[2])
  }

  private shapeBolt(b: Bolt) {
    const arr = b.m.geometry.attributes.position as THREE.BufferAttribute
    const dir = new THREE.Vector3().subVectors(b.b, b.a), len = dir.length() || 1
    const side = new THREE.Vector3().subVectors(this.cam.position, b.a).cross(dir).normalize()
    const up = new THREE.Vector3().crossVectors(dir, side).normalize(), p = new THREE.Vector3()
    let ox = 0, oy = 0
    for (let k = 0; k < BOLT_N; k++) {
      const t = k / (BOLT_N - 1), env = Math.sin(t * Math.PI)
      ox = ox * 0.5 + rand(-1, 1) * len * 0.07
      oy = oy * 0.5 + rand(-1, 1) * len * 0.05
      p.copy(b.a).addScaledVector(dir, t).addScaledVector(side, ox * env).addScaledVector(up, oy * env)
      const w = b.w * rand(0.6, 1.25)
      arr.setXYZ(k * 2, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w)
      arr.setXYZ(k * 2 + 1, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w)
    }
    arr.needsUpdate = true
  }

  update(dt: number) {
    this.time += dt
    const { pos, vel, col, dat, sim } = this
    for (let i = 0; i < this.n; i++) {
      const s = i * 6, v = i * 3, d = i * 4
      const age = (sim[s] += dt)
      if (age >= sim[s + 1]) {
        const l = --this.n
        pos.copyWithin(v, l * 3, l * 3 + 3)
        vel.copyWithin(v, l * 3, l * 3 + 3)
        col.copyWithin(d, l * 4, l * 4 + 4)
        dat.copyWithin(d, l * 4, l * 4 + 4)
        sim.copyWithin(s, l * 6, l * 6 + 6)
        i--
        continue
      }
      const k = Math.exp(-sim[s + 4] * dt)
      vel[v] *= k
      vel[v + 1] = vel[v + 1] * k - sim[s + 5] * dt
      vel[v + 2] *= k
      pos[v] += vel[v] * dt
      pos[v + 1] += vel[v + 1] * dt
      pos[v + 2] += vel[v + 2] * dt
      if (pos[v + 1] < 0.06 && sim[s + 5] > 0) { pos[v + 1] = 0.06; vel[v + 1] *= -0.4 }
      dat[d + 1] = age / sim[s + 1]
      dat[d] = sim[s + 2] + sim[s + 3] * dat[d + 1]
    }
    this.pGeo.instanceCount = this.n
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true }

    for (const g of this.grounds) {
      if (!g.on) continue
      g.t += dt
      if (g.t >= g.life && !g.hold) { g.on = g.m.visible = false; continue }
      g.u.uT.value = Math.min(1, g.t / g.life)
      g.u.uTime.value = this.time
    }

    for (const b of this.bolts) {
      if (!b.m.visible) continue
      b.t += dt
      if (b.t >= b.life) { b.m.visible = false; continue }
      if (b.t >= b.next) { this.shapeBolt(b); b.next += 0.045 }
      ;(b.m.material as THREE.ShaderMaterial).uniforms.uA.value = (1 - b.t / b.life) * rand(0.65, 1)
    }

    for (const s of this.lights) {
      s.t = Math.min(s.life, s.t + dt)
      s.l.intensity = s.k * (1 - s.t / s.life) ** 2
    }

    this.ripples = this.ripples.filter((r) => (r.t += dt) < r.life)

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ax = new THREE.Vector3()
    for (let i = 0; i < MAX_D; i++) {
      const d = this.debS[i]
      if (d.t > d.life) continue
      d.t += dt
      d.v.y -= 24 * dt
      d.p.addScaledVector(d.v, dt)
      const w = d.w.length()
      if (w > 0.01) d.q.premultiply(q.setFromAxisAngle(ax.copy(d.w).divideScalar(w), w * dt))
      if (d.p.y < d.s.y * 0.4 && d.p.x * d.p.x + d.p.z * d.p.z < 484) {
        d.p.y = d.s.y * 0.4
        d.v.y = Math.abs(d.v.y) < 1.5 ? 0 : -d.v.y * 0.38
        d.v.x *= 0.62; d.v.z *= 0.62
        d.w.multiplyScalar(0.55)
      }
      const k = d.t > d.life ? 0 : clamp((d.life - d.t) * 3, 0, 1)
      this.deb.setMatrixAt(i, m.compose(d.p, d.q, sc.copy(d.s).multiplyScalar(k)))
    }
    this.deb.instanceMatrix.needsUpdate = true

    for (let i = 0; i < MAX_S; i++) {
      const s = this.spkS[i]
      if (s.t > s.life) continue
      s.t += dt
      const up = clamp(s.t / 0.09, 0, 1), k = s.t > s.life ? 0 : up * (1 + 0.18 * Math.sin(up * Math.PI)) * clamp((s.life - s.t) * 6, 0, 1)
      this.spk.setMatrixAt(i, m.compose(s.p, s.q, sc.set(s.w * Math.min(1, k * 2), s.h * k, s.w * Math.min(1, k * 2))))
      if (s.t > s.life) this.debris(s.p.x, s.h * 0.4, s.p.z, 2, [0xbfeaff, 0x8fd0f5], 0, 0, 3, 0.16)
    }
    this.spk.instanceMatrix.needsUpdate = true
  }

  clear() {
    this.n = 0
    for (const g of this.grounds) g.on = g.hold = g.m.visible = false
    for (const d of this.debS) d.life = Math.min(d.life, d.t)
  }

  // ── 합성 이펙트 ─────────────────────────────────

  /** 타격 순간: 섬광 → 방향성 불꽃 → 속성별 잔향 */
  impact(x: number, y: number, z: number, dx: number, dz: number, e: Elem, heavy: boolean) {
    const c = ELEM[e]
    this.flash(x, y, z, c.hot, heavy ? 3.4 : 1.7)
    this.sparks(x, y, z, dx, dz, heavy ? 20 : 7, c.hot, heavy ? 17 : 11, 0.75, heavy ? 0.4 : 0.27)
    if (e === 'fire') this.fire(x, y - 0.3, z, heavy ? 7 : 2, heavy ? 0.7 : 0.25, c.mid, heavy ? 1.5 : 0.8)
    if (e === 'ice') this.debris(x, y, z, heavy ? 7 : 2, [0xd6f4ff, 0x8fd0f5], dx, dz, heavy ? 8 : 5, 0.15, 0.6)
    if (e === 'bolt') for (let i = heavy ? 3 : 1; i--;) this.bolt(x, y, z, x + rand(-1.6, 1.6), rand(0.1, 1.8), z + rand(-1.6, 1.6), c.mid, 0.16, 0.14)
    if (heavy) {
      this.light(x, y + 0.6, z, c.hot, 20, 0.22)
      this.ripple(x, y, z, 2.4, 0.6, 0.3)
      this.ground(G.ring, x, z, 2.3, 0.3, c.mid)
    }
  }

  explode(x: number, z: number, r: number, e: Elem) {
    const c = ELEM[e]
    this.flash(x, 1, z, c.hot, r * 1.35)
    this.light(x, 1.8, z, c.hot, 26 + r * 8, 0.45)
    this.ground(G.ring, x, z, r * 1.25, 0.5, c.mid)
    // 잎과 바람은 그을음과 불길 없이 꽃잎이 흩날립니다.
    const soft = e === 'leaf' || e === 'wind'
    if (!soft) this.ground(e === 'ice' ? G.frost : G.scorch, x, z, r * 0.9, 6, e === 'ice' ? c.mid : c.hot)
    this.ripple(x, 0.8, z, r * 1.5, 1.3)
    this.sparks(x, 0.7, z, 0, 0, 26, c.hot, 9 + r * 3, 1, 0.36)
    if (soft) this.debris(x, 0.6, z, 12, e === 'leaf' ? PETALS : [0xe6fff6, 0x9fe8d0], 0, 0, 6, 0.18, 0.4)
    else if (e !== 'ice') this.fire(x, 0.4, z, 14, r * 0.5, c.mid, r * 0.62, 3.6)
    this.smoke(x, 0.6, z, 9, r * 0.9, e === 'ice' ? [0.55, 0.7, 0.8] : [0.13, 0.11, 0.12], r * 0.6)
  }
}
