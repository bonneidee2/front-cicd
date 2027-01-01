import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { FX } from './fx'

const QUALITY = [
  { ratio: 0.8, shadow: 1024, density: 0.45 },
  { ratio: 1.1, shadow: 1024, density: 0.7 },
  { ratio: 1.6, shadow: 2048, density: 1 },
]

export class Post {
  composer: EffectComposer
  level: number
  /** 피격 붉은 테두리, 색수차, 흑백 정도 */
  hurt = 0
  punch = 0
  grey = 0
  private final: ShaderPass
  private renderer: THREE.WebGLRenderer
  private cam: THREE.PerspectiveCamera
  private sun: THREE.DirectionalLight
  private fx: FX
  private slow = 0
  private avg = 16

  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, fx: FX, level: number) {
    this.renderer = r
    this.cam = cam
    this.sun = sun
    this.fx = fx
    this.level = level
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: level ? 4 : 0 }))
    this.composer.addPass(new RenderPass(scene, cam))
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.5, 1.15))
    this.final = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null }, uR: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uAspect: { value: 1 },
        uHurt: { value: 0 }, uPunch: { value: 0 }, uGrey: { value: 0 }, uTime: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      // uR: 화면 중심 xy, 현재 반지름, 세기
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform vec4 uR[4]; uniform float uAspect,uHurt,uPunch,uGrey,uTime; varying vec2 vUv;
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
        void main(){
          vec2 uv=vUv;
          for(int i=0;i<4;i++){ if(uR[i].w==0.) continue; vec2 d=uv-uR[i].xy; d.x*=uAspect; float l=length(d); float w=uR[i].z*.28+.012; float k=smoothstep(w,0.,abs(l-uR[i].z)); d/=max(l,1e-4); d.x/=uAspect; uv-=d*k*uR[i].w; }
          vec2 q=vUv-.5; vec2 ca=q*(.0006+uPunch*.005+uHurt*.006);
          vec3 c=vec3(texture2D(tDiffuse,uv+ca).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-ca).b);
          // 밝은 불꽃이 하얗게 타지 않도록 색조를 지키며 눌러 줍니다.
          float m=max(c.r,max(c.g,c.b)); c*=m>1.?(1.+.62*log(m))/m:1.;
          c=aces(c*.74);
          float l=dot(c,vec3(.25,.65,.1)); c=mix(vec3(l),c,1.14);
          c=mix(c*vec3(.94,.95,1.1),c*vec3(1.05,1.,.94),smoothstep(.1,.7,l));
          float v=dot(q,q); c*=1.-v*.75; c=mix(c,vec3(.75,.03,.05),smoothstep(.1,.5,v)*uHurt*.85); c=mix(c,vec3(l)*vec3(.72,.7,.86),uGrey);
          c=mix(c*12.92,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
          c+=(fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)*.016;
          gl_FragColor=vec4(c,1.);
        }`,
    }))
    this.composer.addPass(this.final)
    this.apply()
  }

  private apply() {
    const q = QUALITY[this.level]
    this.fx.density = q.density
    const s = this.sun.shadow
    if (s.mapSize.x !== q.shadow) { s.mapSize.set(q.shadow, q.shadow); s.map?.dispose(); s.map = null }
    this.resize()
  }

  resize() {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio, QUALITY[this.level].ratio)
    this.renderer.setPixelRatio(pr)
    this.renderer.setSize(w, h)
    this.composer.setPixelRatio(pr)
    this.composer.setSize(w, h)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
  }

  /** 프레임이 계속 밀리면 화질을 한 단계 내립니다. */
  watch(ms: number) {
    if (ms > 250) return
    this.avg += (ms - this.avg) * 0.04
    this.slow = this.avg > 23 ? this.slow + ms : 0
    if (this.slow > 2200 && this.level > 0) { this.level--; this.slow = 0; this.avg = 16; this.apply() }
  }

  render(dt: number) {
    const u = this.final.uniforms, v = new THREE.Vector3(), e = new THREE.Vector3()
    this.hurt = Math.max(0, this.hurt - dt * 2.2)
    this.punch = Math.max(0, this.punch - dt * 3.5)
    u.uHurt.value = this.hurt
    u.uPunch.value = this.punch
    u.uGrey.value = this.grey
    u.uTime.value = performance.now() % 1000
    u.uAspect.value = this.cam.aspect
    const right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0)
    for (let i = 0; i < 4; i++) {
      const r = this.fx.ripples[i], o = u.uR.value[i] as THREE.Vector4
      if (!r) { o.w = 0; continue }
      const t = r.t / r.life
      v.set(r.x, r.y, r.z)
      e.copy(v).addScaledVector(right, r.r * (1 - (1 - t) ** 2)).project(this.cam)
      v.project(this.cam)
      o.set(v.x / 2 + 0.5, v.y / 2 + 0.5, (Math.abs(e.x - v.x) / 2) * this.cam.aspect, 0.028 * r.k * (1 - t))
    }
    this.composer.render(dt)
  }
}
