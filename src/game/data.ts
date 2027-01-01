import type { Elem } from './fx'

export type HeroId = 'gudeul' | 'buru' | 'jjireu' | 'saerok' | 'narae' | 'dudung'
export type Hero = {
  id: HeroId; name: string; role: string; elem: Elem; color: string
  attack: string; ult: string; ultName: string
  hp: number; speed: number; range: number; every: number; dmg: number
  bars: [number, number, number]
}

export const HEROES: Hero[] = [
  { id: 'gudeul', name: '구들이', role: '불을 뿜는 질그릇 골렘', elem: 'fire', color: '#ff8a3c',
    attack: '가까운 적에게 불씨를 흩뿌려 불태워요', ultName: '용암 강타', ult: '높이 뛰어올라 땅을 내리찍어요',
    hp: 4200, speed: 6.3, range: 7.6, every: 0.5, dmg: 88, bars: [5, 4, 2] },
  { id: 'buru', name: '부루', role: '얼음 창을 던지는 눈부엉이', elem: 'ice', color: '#7fd6ff',
    attack: '적을 꿰뚫는 창을 던져요. 계속 맞으면 얼어붙어요', ultName: '빙하 폭발', ult: '주변을 한꺼번에 꽁꽁 얼려요',
    hp: 3000, speed: 6.6, range: 13.5, every: 0.42, dmg: 290, bars: [3, 4, 5] },
  { id: 'jjireu', name: '찌르', role: '번개를 튕기는 장수풍뎅이', elem: 'bolt', color: '#ffe04a',
    attack: '번개가 적 사이를 튕겨 다녀요', ultName: '천둥 소나기', ult: '하늘에서 벼락이 쏟아져요',
    hp: 3300, speed: 7.3, range: 9, every: 0.34, dmg: 150, bars: [3, 3, 4] },
  { id: 'saerok', name: '새록이', role: '등에 꽃밭을 얹은 달팽이', elem: 'leaf', color: '#a6e04f',
    attack: '씨앗이 펑 터져 여럿을 때리고 느리게 해요', ultName: '활짝 꽃밭', ult: '꽃밭 위의 우리 편이 회복돼요',
    hp: 3700, speed: 6.1, range: 10.5, every: 0.5, dmg: 150, bars: [4, 3, 4] },
  { id: 'narae', name: '나래', role: '바람을 타는 하늘다람쥐', elem: 'wind', color: '#6ff0c4',
    attack: '바람개비가 날아갔다 돌아오며 두 번 때려요', ultName: '회오리', ult: '적을 한곳으로 빨아들여요',
    hp: 2900, speed: 7.9, range: 10, every: 0.48, dmg: 215, bars: [2, 4, 4] },
  { id: 'dudung', name: '두둥이', role: '배가 북인 아기 곰', elem: 'drum', color: '#ff7f93',
    attack: '가까운 적을 쿵 울려요. 세 번째는 둘레를 기절시켜요', ultName: '큰북 세 번', ult: '점점 커지는 울림을 세 번 내보내요',
    hp: 4800, speed: 6.5, range: 4.3, every: 0.46, dmg: 330, bars: [5, 5, 1] },
]

export type Mods = {
  dmg: number; rate: number; hp: number; speed: number; crit: number; critMul: number; multi: number; elem: number
  ult: number; dodge: number; boomKill: number; leech: number; dodgeBlast: number; orbs: number; magnet: number
}
export const baseMods = (): Mods => ({
  dmg: 1, rate: 1, hp: 1, speed: 1, crit: 0.12, critMul: 1.8, multi: 0, elem: 1, ult: 1, dodge: 1, boomKill: 0, leech: 0, dodgeBlast: 0, orbs: 0, magnet: 1,
})

export type Upgrade = { id: string; name: string; text: string; tint: string; max: number; rare?: boolean; apply: (m: Mods) => void }
export const UPGRADES: Upgrade[] = [
  { id: 'dmg', name: '묵직한 룬', text: '공격력 +25%', tint: '#ff7a4d', max: 5, apply: (m) => { m.dmg += 0.25 } },
  { id: 'rate', name: '재빠른 룬', text: '공격 속도 +18%', tint: '#ffd24a', max: 4, apply: (m) => { m.rate += 0.18 } },
  { id: 'hp', name: '단단한 룬', text: '최대 체력 +25%, 바로 회복', tint: '#6fe08a', max: 4, apply: (m) => { m.hp += 0.25 } },
  { id: 'crit', name: '매서운 룬', text: '치명타 확률 +12%, 피해 +20%', tint: '#ff5d8f', max: 4, apply: (m) => { m.crit += 0.12; m.critMul += 0.2 } },
  { id: 'speed', name: '바람 룬', text: '이동 속도 +10%, 구르기 회복 +20%', tint: '#8be8ff', max: 3, apply: (m) => { m.speed += 0.1; m.dodge += 0.2 } },
  { id: 'elem', name: '원소 룬', text: '불, 얼음, 번개 같은 원소 효과 +50%', tint: '#b58cff', max: 3, apply: (m) => { m.elem += 0.5 } },
  { id: 'ult', name: '폭주 룬', text: '필살기가 35% 빨리 차요', tint: '#ff9bf0', max: 3, apply: (m) => { m.ult += 0.35 } },
  { id: 'multi', name: '갈라지는 룬', text: '공격 갈래가 늘어나요', tint: '#ffb35c', max: 3, rare: true, apply: (m) => { m.multi += 1 } },
  { id: 'boom', name: '연쇄 폭발 룬', text: '쓰러진 적이 펑 터져 주변을 때려요', tint: '#ff6a3a', max: 2, rare: true, apply: (m) => { m.boomKill += 1 } },
  { id: 'leech', name: '새싹 룬', text: '적을 쓰러뜨리면 체력을 조금 회복해요', tint: '#7be07b', max: 3, rare: true, apply: (m) => { m.leech += 1 } },
  { id: 'dodge', name: '잔상 룬', text: '구르고 난 자리가 폭발해요', tint: '#9fb0ff', max: 2, rare: true, apply: (m) => { m.dodgeBlast += 1 } },
  { id: 'orb', name: '수호 구슬', text: '주위를 도는 구슬이 적을 때려요', tint: '#6ff0d8', max: 3, rare: true, apply: (m) => { m.orbs += 1 } },
]

/** 적이 떨어뜨리는 무기. 별(1~4)이 많을수록 셉니다. stat은 더하고 빼는 값만 써서, 바꿀 때 그대로 되돌립니다. */
export type WeaponId = 'hammer' | 'needle' | 'bell' | 'fan' | 'ladle' | 'sling'
export type Weapon = { id: WeaponId; name: string; text: string; wake: string; stat: (m: Mods, k: number) => void }
export const WEAPONS: Weapon[] = [
  { id: 'hammer', name: '쿵쿵 망치', text: '더 세게 때리고 멀리 밀어내요', wake: '때리면 땅이 울려 둘레까지 때려요', stat: (m, k) => { m.dmg += 0.14 * k } },
  { id: 'needle', name: '서리 바늘', text: '맞은 적이 점점 얼어붙어요', wake: '얼음 가시가 솟아 둘레를 얼려요', stat: (m, k) => { m.dmg += 0.05 * k } },
  { id: 'bell', name: '천둥 방울', text: '때릴 때 가끔 벼락이 떨어져요', wake: '벼락이 다른 적에게도 떨어져요', stat: (m, k) => { m.dmg += 0.04 * k } },
  { id: 'fan', name: '바람 부채', text: '공격과 발걸음이 빨라져요', wake: '공격할 때 바람 칼날이 날아가요', stat: (m, k) => { m.rate += 0.1 * k; m.speed += 0.025 * k } },
  { id: 'ladle', name: '회복 국자', text: '적을 쓰러뜨리면 체력이 차요', wake: '새싹이 터지며 우리 편이 회복돼요', stat: (m, k) => { m.dmg += 0.05 * k; m.leech += 0.6 * k } },
  { id: 'sling', name: '별 새총', text: '치명타가 자주 터져요', wake: '별똥별이 다른 적에게 날아가요', stat: (m, k) => { m.crit += 0.06 * k; m.critMul += 0.1 * k } },
]
/** 강화: 남는 무기는 별 수에 따라 조각이 되고, 조각이 차면 +1. 강화는 무기를 바꿔도 이어집니다. */
export const BITS = [0, 1, 2, 3, 5]
export const plusCost = (plus: number) => 2 + plus
export const PLUS_DMG = 0.05
/** +3, +6, +9에서 각성 단계가 오릅니다. */
export const wakeOf = (plus: number) => Math.min(3, Math.floor(plus / 3))
export const STARS = [
  { name: '보통', css: '#f3ead8', glow: [0.5, 0.48, 0.42] },
  { name: '희귀', css: '#6fc3ff', glow: [0.15, 0.75, 1.9] },
  { name: '영웅', css: '#cf8bff', glow: [1.1, 0.3, 2.1] },
  { name: '전설', css: '#ffb02e', glow: [2.6, 1.1, 0.15] },
] as const

export type Foe = 'pebble' | 'spitter' | 'roller' | 'bomber' | 'brute' | 'boss'
export const FOES: Record<Foe, { hp: number; speed: number; r: number; dmg: number; mass: number; score: number }> = {
  pebble: { hp: 520, speed: 4.1, r: 0.58, dmg: 190, mass: 1, score: 10 },
  spitter: { hp: 430, speed: 3.1, r: 0.55, dmg: 210, mass: 0.9, score: 15 },
  roller: { hp: 760, speed: 3.4, r: 0.72, dmg: 330, mass: 1.4, score: 20 },
  bomber: { hp: 360, speed: 5.1, r: 0.55, dmg: 430, mass: 0.8, score: 15 },
  brute: { hp: 4600, speed: 2.5, r: 1.15, dmg: 480, mass: 5, score: 80 },
  boss: { hp: 46000, speed: 2.5, r: 2.1, dmg: 560, mass: 60, score: 600 },
}

export const LAST_WAVE = 10
export const LEVELS = [
  { name: '쉬움', hp: 0.75, dmg: 0.6, speed: 0.9 },
  { name: '보통', hp: 1.45, dmg: 1.55, speed: 1.08 },
  { name: '어려움', hp: 2.5, dmg: 3, speed: 1.25 },
]

/** 웨이브에 나올 적을 순서대로 돌려줍니다. */
export function waveFoes(w: number): Foe[] {
  const out: Foe[] = [], put = (f: Foe, n: number) => { for (let i = 0; i < n; i++) out.push(f) }
  if (w % LAST_WAVE === 0) { put('boss', 1); put('pebble', 4); return out }
  put('pebble', 7 + w * 2)
  if (w >= 2) put('spitter', 1 + Math.floor(w * 0.8))
  if (w >= 3) put('bomber', 1 + Math.floor(w * 0.8))
  if (w >= 4) put('roller', Math.floor(w * 0.75))
  if (w >= 5) put('brute', w === 5 ? 2 : Math.floor((w - 3) / 2))
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}
