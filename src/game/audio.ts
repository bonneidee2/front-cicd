// 음원 파일 없이 모두 Web Audio로 합성합니다. 음악도 이 게임용으로 새로 만든 루프입니다.
export type Sfx = 'hit' | 'heavy' | 'kill' | 'boom' | 'fire' | 'ice' | 'zap' | 'thunder' | 'freeze' | 'dodge' | 'hurt' | 'pick' | 'wave' | 'warn' | 'ready' | 'ui' | 'win' | 'lose' | 'slam' | 'leaf' | 'wind' | 'drum' | 'loot' | 'equip'

export class Sound {
  muted = false
  /** 0: 메뉴, 1: 전투, 2: 보스 */
  mood = 0
  private ctx: AudioContext | null = null
  private out!: GainNode
  private music!: GainNode
  private noise!: AudioBuffer
  private last: Partial<Record<Sfx, number>> = {}
  private step = 0
  private next = 0

  unlock() {
    if (this.ctx) { void this.ctx.resume(); return }
    try { this.ctx = new AudioContext() } catch { return }
    const c = this.ctx
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -16
    comp.ratio.value = 6
    comp.connect(c.destination)
    this.out = c.createGain()
    this.out.gain.value = this.muted ? 0 : 0.75
    this.out.connect(comp)
    this.music = c.createGain()
    this.music.gain.value = 0.34
    this.music.connect(this.out)
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    this.next = c.currentTime + 0.1
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.75, this.ctx.currentTime, 0.03)
  }

  suspend(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()) }

  private tone(type: OscillatorType, f0: number, f1: number, len: number, vol: number, t = 0, dest: AudioNode = this.out) {
    const c = this.ctx!, s = (t || c.currentTime), o = c.createOscillator(), g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, s)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), s + len)
    g.gain.setValueAtTime(0.0001, s)
    g.gain.linearRampToValueAtTime(vol, s + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0001, s + len)
    o.connect(g).connect(dest)
    o.start(s)
    o.stop(s + len + 0.02)
  }

  private hiss(type: BiquadFilterType, f0: number, f1: number, len: number, vol: number, q = 1, t = 0, dest: AudioNode = this.out) {
    const c = this.ctx!, s = (t || c.currentTime), n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    n.buffer = this.noise
    n.loop = true
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(f0, s)
    f.frequency.exponentialRampToValueAtTime(f1, s + len)
    g.gain.setValueAtTime(vol, s)
    g.gain.exponentialRampToValueAtTime(0.0001, s + len)
    n.connect(f).connect(g).connect(dest)
    n.start(s, Math.random() * 0.8)
    n.stop(s + len + 0.02)
  }

  play(k: Sfx) {
    const c = this.ctx
    if (!c || c.state !== 'running' || this.muted) return
    const now = c.currentTime
    if (now - (this.last[k] ?? -1) < 0.045) return
    this.last[k] = now
    const v = 0.9 + Math.random() * 0.22
    switch (k) {
      case 'hit': this.hiss('bandpass', 2600 * v, 700, 0.07, 0.5, 0.8); this.tone('triangle', 240 * v, 90, 0.08, 0.38); break
      case 'heavy': this.tone('sine', 190 * v, 42, 0.26, 0.95); this.hiss('lowpass', 5200, 260, 0.2, 0.75); this.tone('square', 130, 45, 0.07, 0.25); break
      case 'kill': this.hiss('bandpass', 1500 * v, 300, 0.24, 0.65, 1.3); this.tone('sine', 150 * v, 38, 0.24, 0.65); for (let i = 0; i < 3; i++) this.tone('triangle', (900 + Math.random() * 1600), 500, 0.1, 0.1, now + 0.03 + i * 0.04); break
      case 'boom': this.tone('sine', 120, 26, 0.65, 1); this.hiss('lowpass', 3600, 90, 0.75, 0.95); break
      case 'slam': this.tone('sine', 95, 24, 0.55, 1); this.hiss('lowpass', 1500, 80, 0.45, 0.8); break
      case 'fire': this.hiss('lowpass', 1900 * v, 260, 0.22, 0.42); this.tone('sawtooth', 170 * v, 60, 0.11, 0.1); break
      case 'ice': this.hiss('highpass', 3200, 7200, 0.1, 0.16); this.tone('sine', 1250 * v, 620, 0.13, 0.15); break
      case 'zap': this.tone('sawtooth', 1700 * v, 130, 0.1, 0.15); this.hiss('highpass', 2600, 5200, 0.08, 0.2); break
      case 'thunder': this.hiss('highpass', 1900, 420, 0.13, 0.6); this.tone('sine', 110, 28, 0.5, 0.75); this.hiss('lowpass', 950, 100, 0.55, 0.55); break
      case 'leaf': this.tone('sine', 420 * v, 900, 0.08, 0.3); this.hiss('bandpass', 1500, 3200, 0.1, 0.25, 1.4); break
      case 'wind': this.hiss('bandpass', 700 * v, 2100, 0.2, 0.5, 2.2); this.tone('triangle', 680 * v, 430, 0.1, 0.1); break
      case 'drum': this.tone('sine', 165 * v, 58, 0.34, 1); this.tone('triangle', 330 * v, 110, 0.1, 0.35); this.hiss('lowpass', 900, 160, 0.09, 0.4); break
      case 'freeze': for (let i = 0; i < 6; i++) this.tone('sine', 1500 + Math.random() * 2100, 1300, 0.28, 0.09, now + i * 0.022); this.hiss('highpass', 5200, 2400, 0.28, 0.16); break
      case 'dodge': this.hiss('bandpass', 480, 2300, 0.19, 0.45, 1.1); break
      case 'hurt': this.tone('sawtooth', 210, 75, 0.2, 0.32); this.hiss('lowpass', 1300, 200, 0.16, 0.55); break
      case 'loot': [880, 1320, 1760].forEach((f, i) => this.tone('sine', f, f, 0.3, 0.16, now + i * 0.06)); break
      case 'equip': this.hiss('highpass', 3000, 6000, 0.09, 0.3); [392, 587, 784].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.2, now + i * 0.05)); break
      case 'pick': this.tone('triangle', 820 * v, 1350 * v, 0.07, 0.11); break
      case 'warn': this.tone('triangle', 330, 230, 0.17, 0.15); break
      case 'ready': [523, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.2, now + i * 0.07)); break
      case 'ui': this.tone('triangle', 560, 760, 0.07, 0.22); break
      case 'wave': [196, 294, 392].forEach((f, i) => this.tone('sawtooth', f, f, 0.45, 0.1, now + i * 0.1)); this.tone('sine', 78, 36, 0.7, 0.7); break
      case 'win': [392, 494, 587, 784, 988].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.25, now + i * 0.12)); break
      case 'lose': [330, 277, 220, 165].forEach((f, i) => this.tone('triangle', f, f * 0.97, 0.5, 0.25, now + i * 0.2)); break
    }
  }

  /** 16스텝 시퀀서: 매 프레임 불러 조금 앞까지 예약합니다. */
  tick() {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    if (this.next < c.currentTime - 0.3) this.next = c.currentTime + 0.05
    const dur = 60 / [88, 122, 138][this.mood] / 4
    while (this.next < c.currentTime + 0.14) {
      const s = this.step % 16, bar = Math.floor(this.step / 16), t = this.next, d = this.music
      const root = [50, 46, 53, 48][bar % 4], hz = (n: number) => 440 * 2 ** ((n - 69) / 12)
      const scale = [0, 2, 3, 7, 9, 12, 14, 15]
      if (this.mood) {
        if (s % 8 === 0 || (this.mood === 2 && s % 8 === 3) || s === 10) this.tone('sine', 125, 38, 0.19, 0.9, t, d)
        if (s % 8 === 4) { this.hiss('bandpass', 1900, 800, 0.13, 0.55, 0.7, t, d); this.tone('triangle', 210, 110, 0.09, 0.3, t, d) }
        if (s % 2 === 0 || this.mood === 2) this.hiss('highpass', 7500, 8500, 0.035, s % 4 === 2 ? 0.22 : 0.1, 1, t, d)
        if ([0, 3, 6, 8, 11, 14].includes(s)) this.tone('sawtooth', hz(root - 12), hz(root - 12), dur * 1.5, 0.2, t, d)
      } else if (s === 0) for (const k of [0, 7, 12, 15]) this.tone('triangle', hz(root + k), hz(root + k), dur * 15, 0.11, t, d)
      const h = (this.step * 7 + bar * 5 + ((this.step * this.step) >> 2)) % 11
      if (this.mood ? s % 2 === 0 && h < 6 : s % 4 === 0 && h < 8) this.tone('triangle', hz(root + 12 + scale[h % 8]), hz(root + 12 + scale[h % 8]), dur * 2.6, 0.19, t, d)
      this.step++
      this.next += dur
    }
  }
}
