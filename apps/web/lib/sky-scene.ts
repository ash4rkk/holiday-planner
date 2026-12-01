// Scena pogody w tle karty (canvas 2D, bez bibliotek): chmury z paralaksą, deszcz w trzech
// warstwach głębi z porywami wiatru, rozbryzgi i kręgi na „kałuży” przy dolnej krawędzi, krople
// spływające po „szybie” karty, a w burzy rozgałęzione błyskawice z poświatą, błyskiem i drżeniem.
// Śnieg ma własną klasę (`SnowScene` na dole pliku) — zacinające płatki, zaspa, drzewo za krawędzią,
// lampa naftowa i śpiący miś.
// Czysta logika rysowania — pętlę, rozmiar i widoczność prowadzi `components/sky/card-sky.tsx`.

export type SkyKind = 'rain' | 'storm' | 'snow'
type RGB = [number, number, number]

export type SkyPalette = {
  /** Kolor kropel (z `--blue`, rozjaśniony w ciemnym trybie). */
  drop: RGB
  /** Chmura jasna (tylna) i ciemna (przednia). */
  cloudBack: RGB
  cloudFront: RGB
  /** Kolor błyskawicy i błysku. */
  flash: RGB
  /** Ciepłe światło lampy naftowej (śnieg). */
  warm: RGB
  /** Ciemniejszy kolor sylwetek — lampa i miś (śnieg). */
  ink: RGB
  dark: boolean
}

type Drop = { x: number; y: number; z: number }
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number }
type Ripple = { x: number; life: number; max: number; w: number }
type Bead = { x: number; y: number; r: number; vy: number; sliding: boolean; trail: number }
type Puff = { dx: number; dy: number; r: number }
type Cloud = { x: number; y: number; s: number; speed: number; front: boolean; puffs: Puff[] }
type Segment = [number, number, number, number, number]
type Bolt = { segments: Segment[]; life: number; max: number }

const TAU = Math.PI * 2
const rand = (a: number, b: number) => a + Math.random() * (b - a)
const rgba = ([r, g, b]: RGB, a: number) => `rgba(${r | 0},${g | 0},${b | 0},${a})`
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
export function hexRgb(hex: string): RGB {
  const h = hex.trim().replace('#', '')
  const n = Number.parseInt(h.length === 3 ? [...h].map((c) => c + c).join('') : h, 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [120, 140, 170]
}

/** Błyskawica: łamana z przemieszczeniem punktu środkowego i odnogami, cieńszymi z głębokością. */
export function makeBolt(x0: number, y0: number, x1: number, y1: number): Segment[] {
  const out: Segment[] = []
  const split = (ax: number, ay: number, bx: number, by: number, width: number, depth: number) => {
    const len = Math.hypot(bx - ax, by - ay)
    if (depth <= 0 || len < 6) {
      out.push([ax, ay, bx, by, width])
      return
    }
    const mx = (ax + bx) / 2 + rand(-0.5, 0.5) * len * 0.45
    const my = (ay + by) / 2 + rand(-0.12, 0.12) * len
    split(ax, ay, mx, my, width, depth - 1)
    split(mx, my, bx, by, width * 0.92, depth - 1)
    // Odnoga: z punktu środkowego w bok i w dół, krótsza i cieńsza.
    if (depth >= 3 && Math.random() < 0.55) {
      const angle = Math.atan2(by - ay, bx - ax) + rand(0.35, 0.9) * (Math.random() < 0.5 ? -1 : 1)
      const bl = len * rand(0.3, 0.55)
      split(mx, my, mx + Math.cos(angle) * bl, my + Math.sin(angle) * bl, width * 0.55, depth - 2)
    }
  }
  split(x0, y0, x1, y1, 2.2, 6)
  return out
}

function makeCloud(w: number, front: boolean): Cloud {
  const s = front ? rand(0.85, 1.15) : rand(0.6, 0.85)
  const count = 5 + Math.floor(Math.random() * 3)
  const puffs: Puff[] = []
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    puffs.push({
      dx: (t - 0.5) * 70,
      // Środek kłębu wyżej, brzegi niżej — kształt cumulusa.
      dy: -Math.sin(t * Math.PI) * 12 + rand(-3, 3),
      r: 13 + Math.sin(t * Math.PI) * 11 + rand(-2, 3),
    })
  }
  return {
    x: rand(-40, w + 40),
    y: front ? rand(-17, -9) : rand(-23, -15),
    s,
    speed: front ? rand(9, 15) : rand(4, 8),
    front,
    puffs,
  }
}

export class SkyScene {
  private w = 0
  private h = 0
  private t = 0
  private drops: Drop[] = []
  private particles: Particle[] = []
  private ripples: Ripple[] = []
  private beads: Bead[] = []
  private clouds: Cloud[] = []
  private bolts: Bolt[] = []
  private nextStrike = rand(1.2, 3.5)
  private flash = 0
  private shake = 0
  private shakeAt = -1

  constructor(
    private readonly kind: SkyKind,
    private palette: SkyPalette,
  ) {}

  setPalette(p: SkyPalette) {
    this.palette = p
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    const storm = this.kind === 'storm'
    const count = Math.round((w * h) / (storm ? 380 : 620))
    this.drops = Array.from({ length: count }, () => this.newDrop(true))
    const clouds = Math.max(3, Math.round(w / (storm ? 55 : 75)))
    this.clouds = [
      ...Array.from({ length: clouds }, () => makeCloud(w, false)),
      ...Array.from({ length: clouds }, () => makeCloud(w, true)),
    ]
    this.beads = Array.from({ length: Math.round(w / 45) }, () => this.newBead())
  }

  private newDrop(anywhere: boolean): Drop {
    return {
      x: rand(-20, this.w + 20),
      y: anywhere ? rand(-this.h * 0.2, this.h) : rand(0, 12),
      z: Math.random() ** 0.7,
    }
  }

  private newBead(): Bead {
    return {
      x: rand(8, this.w - 8),
      y: rand(this.h * 0.3, this.h - 10),
      r: rand(1.1, 2.6),
      vy: 0,
      sliding: false,
      trail: 0,
    }
  }

  private wind() {
    const base = this.kind === 'storm' ? 0.32 : 0.16
    return base + Math.sin(this.t * 0.6) * 0.07 + Math.sin(this.t * 1.7 + 1) * 0.04
  }

  step(dt: number) {
    const { w, h, kind } = this
    if (!w || !h) return
    this.t += dt
    const storm = kind === 'storm'
    const slant = Math.tan(this.wind())

    for (const c of this.clouds) {
      c.x += c.speed * dt
      if (c.x - 60 * c.s > w) Object.assign(c, makeCloud(w, c.front), { x: -60 * c.s })
    }

    for (const d of this.drops) {
      const speed = (480 + 620 * d.z) * (storm ? 1.35 : 1)
      d.y += speed * dt
      d.x += speed * slant * dt
      if (d.x > w + 20) d.x -= w + 40
      if (d.y >= h - 1) {
        // Uderzenie w „kałużę”: bliższe krople robią rozbryzg i krąg.
        if (d.z > 0.6) {
          const n = d.z > 0.85 ? 2 : 1
          for (let i = 0; i < n; i++)
            this.particles.push({
              x: d.x,
              y: h - 1,
              vx: rand(-70, 70) + speed * slant * 0.15,
              vy: -rand(50, 150) * d.z,
              life: 0,
              max: rand(0.25, 0.45),
            })
          if (Math.random() < 0.28)
            this.ripples.push({ x: d.x, life: 0, max: rand(0.35, 0.6), w: rand(4, 8) * d.z })
        }
        Object.assign(d, this.newDrop(false))
      }
    }

    for (const p of this.particles) {
      p.life += dt
      p.vy += 900 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.particles = this.particles.filter((p) => p.life < p.max && p.y <= h)
    for (const r of this.ripples) r.life += dt
    this.ripples = this.ripples.filter((r) => r.life < r.max)

    // Krople na szybie: od czasu do czasu któraś rusza i spływa, zostawiając ślad.
    for (const b of this.beads) {
      if (!b.sliding && Math.random() < dt * 0.12) b.sliding = true
      if (b.sliding) {
        b.vy = Math.min(b.vy + 140 * dt, 70)
        b.y += b.vy * dt
        b.x += Math.sin(this.t * 6 + b.r * 10) * 6 * dt
        b.trail = Math.min(b.trail + b.vy * dt, 40)
        if (b.y > h + b.r) Object.assign(b, this.newBead(), { y: rand(4, h * 0.5) })
      }
    }

    if (storm) {
      this.nextStrike -= dt
      if (this.nextStrike <= 0) {
        const x0 = rand(w * 0.15, w * 0.85)
        this.bolts.push({
          segments: makeBolt(x0, rand(4, 14), x0 + rand(-w * 0.25, w * 0.25), h),
          life: 0,
          max: 0.42,
        })
        // Czasem druga, równoległa błyskawica tuż po pierwszej.
        if (Math.random() < 0.3) {
          const x1 = rand(w * 0.1, w * 0.9)
          this.bolts.push({
            segments: makeBolt(x1, rand(4, 14), x1 + rand(-w * 0.2, w * 0.2), h * rand(0.6, 1)),
            life: -0.12,
            max: 0.32,
          })
        }
        this.shakeAt = this.t + rand(0.25, 0.6)
        this.nextStrike = rand(2.8, 7.5)
      }
      for (const b of this.bolts) b.life += dt
      this.bolts = this.bolts.filter((b) => b.life < b.max)
      // Błysk: suma migotania aktywnych błyskawic (szybkie mrugnięcia w pierwszej części życia).
      this.flash = Math.max(0, this.flash - dt * 3.2)
      for (const b of this.bolts)
        if (b.life >= 0) this.flash = Math.max(this.flash, flicker(b.life / b.max))
      if (this.shakeAt > 0 && this.t >= this.shakeAt) {
        this.shake = 1
        this.shakeAt = -1
      }
      this.shake = Math.max(0, this.shake - dt * 2.2)
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    const { w, h, palette: p, kind } = this
    if (!w || !h) return
    const storm = kind === 'storm'
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    if (this.shake > 0)
      ctx.translate(
        Math.sin(this.t * 90) * 1.4 * this.shake,
        Math.cos(this.t * 73) * 0.9 * this.shake,
      )

    // Cień chmur od góry: niebo ciemnieje ku górze karty.
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, rgba(p.cloudFront, storm ? 0.22 : 0.12))
    sky.addColorStop(0.4, rgba(p.cloudFront, 0))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    // Deszcz: od dalekich (krótkie, blade) do bliskich (długie, wyraźne).
    const slant = Math.tan(this.wind())
    ctx.lineCap = 'round'
    for (const layer of [0, 1, 2]) {
      ctx.beginPath()
      const lo = layer / 3
      const hi = (layer + 1) / 3
      let any = false
      for (const d of this.drops) {
        if (d.z < lo || d.z >= hi) continue
        const len = (7 + 16 * d.z) * (storm ? 1.25 : 1)
        ctx.moveTo(d.x, d.y)
        ctx.lineTo(d.x - slant * len, d.y - len)
        any = true
      }
      if (!any) continue
      ctx.strokeStyle = rgba(p.drop, 0.08 + hi * (p.dark ? 0.3 : 0.28))
      ctx.lineWidth = 0.5 + hi * 0.9
      ctx.stroke()
    }

    // Kałuża przy dolnej krawędzi: pasek połysku, kręgi i rozbryzgi.
    const puddle = ctx.createLinearGradient(0, h - 9, 0, h)
    puddle.addColorStop(0, rgba(p.drop, 0))
    puddle.addColorStop(1, rgba(p.drop, p.dark ? 0.14 : 0.1))
    ctx.fillStyle = puddle
    ctx.fillRect(0, h - 9, w, 9)
    ctx.lineWidth = 0.9
    for (const r of this.ripples) {
      const k = r.life / r.max
      ctx.strokeStyle = rgba(p.drop, 0.4 * (1 - k))
      ctx.beginPath()
      ctx.ellipse(r.x, h - 2.5, r.w * (0.3 + k), r.w * 0.22 * (0.3 + k), 0, 0, TAU)
      ctx.stroke()
    }
    ctx.fillStyle = rgba(p.drop, 0.6)
    for (const s of this.particles) {
      ctx.globalAlpha = 1 - s.life / s.max
      ctx.fillRect(s.x, s.y, 1.3, 1.3)
    }
    ctx.globalAlpha = 1

    // Krople na szybie: ślad, ciemny brzeg i odblask (wyglądają jak soczewki).
    for (const b of this.beads) {
      if (b.trail > 1) {
        const g = ctx.createLinearGradient(0, b.y - b.trail, 0, b.y)
        g.addColorStop(0, rgba(p.drop, 0))
        g.addColorStop(1, rgba(p.drop, 0.28))
        ctx.strokeStyle = g
        ctx.lineWidth = b.r * 0.9
        ctx.beginPath()
        ctx.moveTo(b.x, b.y - b.trail)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
      ctx.fillStyle = rgba(p.drop, p.dark ? 0.32 : 0.22)
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r, 0, TAU)
      ctx.fill()
      ctx.fillStyle = `rgba(255,255,255,${p.dark ? 0.55 : 0.85})`
      ctx.beginPath()
      ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.35, 0, TAU)
      ctx.fill()
    }

    // Błyskawice: poświata, środek i biały rdzeń.
    for (const b of this.bolts) {
      if (b.life < 0) continue
      const a = flicker(b.life / b.max)
      if (a <= 0.02) continue
      for (const [width, alpha, color] of [
        [7, 0.18, p.flash],
        [3, 0.55, p.flash],
        [1.2, 1, p.dark ? ([255, 255, 255] as RGB) : mixRgb(p.flash, [255, 255, 255], 0.45)],
      ] as const) {
        ctx.strokeStyle = rgba(color, alpha * a)
        ctx.shadowColor = rgba(p.flash, 0.9 * a)
        ctx.shadowBlur = width > 2 ? 14 : 4
        ctx.beginPath()
        for (const [x0, y0, x1, y1, sw] of b.segments) {
          ctx.lineWidth = width * sw * 0.5
          ctx.moveTo(x0, y0)
          ctx.lineTo(x1, y1)
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0
    }

    // Chmury na wierzchu deszczu (krople z nich wypadają); w błysku podświetlone od środka.
    const lit = this.flash
    drawClouds(ctx, this.clouds, p, lit, storm ? 0.92 : 0.82)

    // Błysk całej karty.
    if (lit > 0) {
      ctx.fillStyle = rgba(p.flash, lit * (p.dark ? 0.14 : 0.22))
      ctx.fillRect(-4, -4, w + 8, h + 8)
    }
    ctx.restore()
  }
}

/** Migotanie błyskawicy w czasie życia 0…1: dwa–trzy szybkie mrugnięcia i wygaszanie. */
export function flicker(k: number): number {
  if (k < 0 || k >= 1) return 0
  if (k < 0.12) return 1
  if (k < 0.2) return 0.15
  if (k < 0.32) return 0.9
  if (k < 0.4) return 0.25
  return 0.75 * (1 - (k - 0.4) / 0.6)
}

// ---------- śnieg ----------

/** Chmury na wierzchu sceny; `lit` podświetla je od środka w błysku błyskawicy. */
export function drawClouds(
  ctx: CanvasRenderingContext2D,
  clouds: Cloud[],
  p: SkyPalette,
  lit: number,
  frontAlpha: number,
) {
  for (const front of [false, true]) {
    const base = front ? p.cloudFront : p.cloudBack
    const color = lit > 0 ? mixRgb(base, p.flash, lit * (front ? 0.55 : 0.75)) : base
    for (const c of clouds) {
      if (c.front !== front) continue
      ctx.fillStyle = rgba(color, front ? frontAlpha : 0.6)
      ctx.beginPath()
      for (const puff of c.puffs) {
        ctx.moveTo(c.x + puff.dx * c.s + puff.r * c.s, c.y + puff.dy * c.s)
        ctx.arc(c.x + puff.dx * c.s, c.y + puff.dy * c.s, puff.r * c.s, 0, TAU)
      }
      ctx.fill()
      // Jaśniejszy wierzch kłębów — objętość zamiast płaskiej plamy.
      ctx.fillStyle = rgba(mixRgb(color, [255, 255, 255], p.dark ? 0.12 : 0.35), 0.35)
      ctx.beginPath()
      for (const puff of c.puffs) {
        ctx.moveTo(
          c.x + puff.dx * c.s + puff.r * c.s * 0.6,
          c.y + puff.dy * c.s - puff.r * c.s * 0.35,
        )
        ctx.arc(
          c.x + puff.dx * c.s,
          c.y + puff.dy * c.s - puff.r * c.s * 0.35,
          puff.r * c.s * 0.6,
          0,
          TAU,
        )
      }
      ctx.fill()
    }
  }
}

/**
 * Gałąź z rozwidleniami: od nasady w stronę `angle`, każdy odcinek krótszy i cieńszy od poprzedniego.
 * W odróżnieniu od `makeBolt` nie zygzakuje — skręca łagodnie, więc czyta się jak drewno, nie jak
 * wyładowanie.
 */
export function makeTwigs(
  x: number,
  y: number,
  angle: number,
  len: number,
  width: number,
  depth: number,
): Segment[] {
  const out: Segment[] = []
  const grow = (x0: number, y0: number, a: number, l: number, wd: number, d: number) => {
    if (d <= 0 || l < 3 || wd < 0.35) return
    const bend = rand(-0.22, 0.22)
    const x1 = x0 + Math.cos(a + bend) * l
    const y1 = y0 + Math.sin(a + bend) * l
    out.push([x0, y0, x1, y1, wd])
    const side = () => (Math.random() < 0.5 ? -1 : 1)
    // Odnoga w bok i dalszy ciąg tej samej gałązki.
    grow(
      x1,
      y1,
      a + bend + rand(0.35, 0.85) * side(),
      l * rand(0.5, 0.7),
      wd * rand(0.5, 0.68),
      d - 1,
    )
    if (d >= 3 && Math.random() < 0.5)
      grow(
        x1,
        y1,
        a + bend + rand(0.3, 0.7) * side(),
        l * rand(0.45, 0.65),
        wd * rand(0.45, 0.6),
        d - 2,
      )
    grow(x1, y1, a + bend + rand(-0.25, 0.25), l * rand(0.7, 0.85), wd * rand(0.7, 0.84), d - 1)
  }
  grow(x, y, angle, len, width, depth)
  return out
}

type Flake = { x: number; y: number; z: number; phase: number }

/** Szerokość kolumny zaspy przy dolnej krawędzi. */
const COL = 4

/** Śnieg zacinający: gęsto, szybko i prawie poziomo — odpowiednik burzy dla deszczu. */
const SNOW = {
  /** Jeden płatek na tyle pikseli kwadratowych kafelka. */
  area: 420,
  /** Opadanie: stała prędkość + udział głębi (px/s). */
  fall: [60, 130],
  /** Kołysanie w bok: stała + udział głębi (px/s). */
  sway: [4, 9],
  /** Wiatr stały i siła porywu (nachylenie w radianach). */
  wind: 0.42,
  gust: 0.75,
  /** Odstęp między porywami i długość jednego porywu (s). */
  every: [5, 9],
  gustLen: 3.6,
  /** Długość smugi bliskiego płatka: stała + udział głębi (px). */
  size: [1.2, 1.3],
  /** Zaspa: największa wysokość (px) i przyrost z jednego płatka. */
  drift: 4.5,
  grow: 0.7,
  /** Szron w kątach i biały welon w porywie. */
  frost: 0.3,
  whiteout: 0.05,
} as const

/**
 * Scena śniegu: płatki w trzech warstwach głębi (dalekie jako kropki, bliskie jako smugi wzdłuż
 * lotu) z porywami wiatru, zaspa narastająca przy dolnej krawędzi, gołe gałęzie zza krawędzi karty,
 * lampa naftowa stojąca w zaspie i śpiący przy niej miś polarny. Te same chmury co w deszczu, tylko
 * wolniejsze. Interfejs jak `SkyScene` — `components/sky/card-sky.tsx` trzyma jedną z dwóch.
 */
export class SnowScene {
  private w = 0
  private h = 0
  private t = 0
  private flakes: Flake[] = []
  /** Drobinki podrywane przy osiadaniu płatka. */
  private puffs: Particle[] = []
  private clouds: Cloud[] = []
  /** Wysokość i sufit zaspy w kolumnach po `COL` px. */
  private drift: number[] = []
  private cap: number[] = []
  /** Gałęzie drzewa: odcinki od grubszych do cieńszych. */
  private twigs: Segment[] = []
  private smoothIn = 0
  private gust = 0
  private gustAt = -9
  private nextGust = rand(...SNOW.every)
  /** Czapa śniegu na kloszu lampy (px). */
  private lampSnow = 0
  /** Śnieg na grzbiecie misia (px), otwarcie oka 0…1 i dokąd jest rozbudzony. */
  private bearSnow = 0
  private bearEye = 0
  private wakeUntil = -99

  constructor(private palette: SkyPalette) {}

  setPalette(p: SkyPalette) {
    this.palette = p
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    this.flakes = Array.from({ length: Math.round((w * h) / SNOW.area) }, () => this.newFlake(true))
    const cols = Math.max(2, Math.ceil(w / COL))
    // Trochę śniegu już leży; sufit falisty, żeby po nasypaniu grzbiet nie był prostą kreską.
    this.drift = Array.from(
      { length: cols },
      (_, i) => SNOW.drift * 0.3 + Math.sin(i * 0.7) * 0.5 + rand(0, 0.8),
    )
    this.cap = Array.from(
      { length: cols },
      (_, i) => SNOW.drift * (0.62 + 0.2 * Math.sin(i * 0.17) + 0.18 * Math.sin(i * 0.41 + 2)),
    )
    const clouds = Math.max(3, Math.round(w / 80))
    this.clouds = [
      ...Array.from({ length: clouds }, () => makeCloud(w, false)),
      ...Array.from({ length: clouds }, () => makeCloud(w, true)),
    ]
    // Drzewo stoi poza kadrem: do karty wchodzą tylko gałęzie, bez konara.
    this.twigs = [
      ...makeTwigs(w + 4, rand(-2, h * 0.1), Math.PI * 0.84, h * 0.22, 1.8, 5),
      ...makeTwigs(w + 4, rand(h * 0.16, h * 0.3), Math.PI * 0.95, h * 0.18, 1.3, 5),
      ...makeTwigs(w * rand(0.78, 0.96), -4, Math.PI * 0.66, h * 0.2, 1.4, 5),
      ...makeTwigs(w * rand(0.5, 0.66), -4, Math.PI * 0.58, h * 0.16, 1.1, 4),
      ...makeTwigs(-4, rand(-2, h * 0.08), Math.PI * 0.18, h * 0.18, 1.2, 5),
      ...makeTwigs(w * rand(0.12, 0.26), -4, Math.PI * 0.42, h * 0.14, 0.9, 4),
    ]
  }

  private newFlake(anywhere: boolean): Flake {
    return {
      x: rand(-12, this.w + 12),
      y: anywhere ? rand(-this.h * 0.3, this.h) : rand(-14, -2),
      z: Math.random() ** 0.8,
      phase: rand(0, TAU),
    }
  }

  private col(x: number) {
    return Math.min(this.drift.length - 1, Math.max(0, Math.floor(x / COL)))
  }

  /** Wiatr: mocniejszy niż w deszczu, w porywie znosi płatki prawie poziomo. */
  private wind() {
    return (
      SNOW.wind +
      Math.sin(this.t * 0.35) * 0.06 +
      Math.sin(this.t * 0.9 + 1) * 0.03 +
      this.gust * SNOW.gust
    )
  }

  /** Nowy poryw; mocniejsze zacinanie budzi misia, ale nie każde. */
  private blow() {
    this.gustAt = this.t
    this.nextGust = rand(...SNOW.every)
    if (Math.random() < 0.7) this.wakeUntil = this.t + SNOW.gustLen + 0.8
  }

  step(dt: number) {
    const { w, h } = this
    if (!w || !h) return
    this.t += dt

    this.nextGust -= dt
    if (this.nextGust <= 0) this.blow()
    const since = this.t - this.gustAt
    this.gust =
      since >= 0 && since < SNOW.gustLen ? Math.sin((since / SNOW.gustLen) * Math.PI) ** 2 : 0

    for (const c of this.clouds) {
      c.x += c.speed * 0.55 * (1 + this.gust) * dt
      if (c.x - 60 * c.s > w) Object.assign(c, makeCloud(w, c.front), { x: -60 * c.s })
    }

    const slant = Math.tan(this.wind())
    for (const f of this.flakes) {
      const speed = (SNOW.fall[0] + SNOW.fall[1] * f.z) * (1 + this.gust * 0.9)
      f.y += speed * dt
      f.x +=
        (speed * slant + Math.sin(this.t * 1.1 + f.phase) * (SNOW.sway[0] + SNOW.sway[1] * f.z)) *
        dt
      if (f.x > w + 12) f.x -= w + 24
      if (f.x < -12) f.x += w + 24
      const col = this.col(f.x)
      const high = this.drift[col] ?? 0
      if (f.y < h - high) continue
      // Osiada: kolumna rośnie (bliższe płatki bardziej), kilka drobinek rozsypuje się na boki.
      if (f.z > 0.4) {
        this.drift[col] = Math.min(high + SNOW.grow * f.z, this.cap[col] ?? SNOW.drift)
        for (let i = 0; i < (f.z > 0.8 ? 2 : 1); i++)
          this.puffs.push({
            x: f.x,
            y: h - (this.drift[col] ?? 0),
            vx: rand(-22, 22) + speed * slant * 0.3,
            vy: -rand(6, 26) * f.z,
            life: 0,
            max: rand(0.3, 0.55),
          })
      }
      Object.assign(f, this.newFlake(false))
    }

    // Drobinki ze zderzenia: lekkie, prawie bez grawitacji (śnieg nie rozbryzguje).
    for (const p of this.puffs) {
      p.life += dt
      p.vy += 110 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
    }
    this.puffs = this.puffs.filter((p) => p.life < p.max && p.y <= h)

    // Zaspa: sąsiednie kolumny się wyrównują, a całość wolno osiada.
    this.smoothIn -= dt
    if (this.smoothIn <= 0) {
      this.smoothIn = 0.1
      const d = this.drift
      this.drift = d.map((v, i) => (d[i - 1] ?? v) * 0.25 + v * 0.5 + (d[i + 1] ?? v) * 0.25)
    }
    this.drift = this.drift.map((v) => Math.max(0, v - 0.02 * dt))

    // Na kloszu lampy i na grzbiecie misia narasta śnieg; poryw go strząsa.
    this.lampSnow = Math.max(0, Math.min(3, this.lampSnow + (0.3 - this.gust * 3) * dt))
    this.bearSnow = Math.max(0, Math.min(2.4, this.bearSnow + (0.3 - this.gust * 2.5) * dt))
    // Powieka dąży do stanu „rozbudzony”: unosi się w 1,1 s, opada ospale w 2,2 s.
    const open = this.t < this.wakeUntil
    this.bearEye = Math.max(0, Math.min(1, this.bearEye + (open ? dt / 1.1 : -dt / 2.2)))
  }

  /** Płomień lampy naftowej stojącej w zaspie. */
  private flamePos(): [number, number] {
    const { w, h } = this
    const x = w * 0.84
    return [x, h - (this.drift[this.col(x)] ?? 0) - 15]
  }

  /** Drgająca jasność płomienia — dwa nierówne rytmy, żeby światło nie pulsowało regularnie. */
  private flicker() {
    return 0.78 + 0.14 * Math.sin(this.t * 7.3) + 0.08 * Math.sin(this.t * 17.9 + 2)
  }

  /** Ile światła lampy pada w dany punkt karty (0…1). */
  private lightAt(x: number, y: number) {
    const [lx, ly] = this.flamePos()
    const far = Math.max(0, 1 - Math.hypot(x - lx, y - ly) / (this.h * 1.15))
    return Math.min(1, far ** 1.5 * this.flicker())
  }

  /** Ścieżka grzbietu zaspy przy dolnej krawędzi. */
  private driftPath(ctx: CanvasRenderingContext2D) {
    const { w, h } = this
    ctx.beginPath()
    ctx.moveTo(0, h)
    ctx.lineTo(0, h - (this.drift[0] ?? 0))
    for (let i = 1; i < this.drift.length; i++) {
      const x = i * COL
      ctx.quadraticCurveTo(x - COL / 2, h - (this.drift[i - 1] ?? 0), x, h - (this.drift[i] ?? 0))
    }
    ctx.lineTo(w, h)
    ctx.closePath()
  }

  private drawDrift(ctx: CanvasRenderingContext2D) {
    const { h, palette: p } = this
    this.driftPath(ctx)
    const fill = ctx.createLinearGradient(0, h - SNOW.drift, 0, h)
    fill.addColorStop(0, rgba(p.drop, p.dark ? 0.4 : 0.3))
    fill.addColorStop(1, rgba(p.drop, p.dark ? 0.16 : 0.12))
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = rgba(p.drop, p.dark ? 0.6 : 0.5)
    ctx.lineWidth = 0.9
    ctx.stroke()
  }

  /**
   * Gołe gałęzie zza krawędzi karty. W porywie całość się pochyla (ścinanie rośnie z odległością od
   * krawędzi, więc końce gałązek uginają się mocniej niż nasada), a na grubszych leży śnieg.
   */
  private drawTree(ctx: CanvasRenderingContext2D) {
    const p = this.palette
    ctx.save()
    ctx.transform(1, 0, this.gust * 0.05, 1, 0, 0)
    ctx.lineCap = 'round'
    // Drewno: ciemniejsze niż śnieg, ale wciąż tło — nie może przebić tekstu karty.
    for (const [x0, y0, x1, y1, width] of this.twigs) {
      ctx.strokeStyle = rgba(p.ink, (p.dark ? 0.38 : 0.32) * Math.min(1, 0.4 + width * 0.35))
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
    }
    // Śnieg leżący na grubszych gałęziach: cienka kreska tuż nad drewnem.
    ctx.strokeStyle = rgba(p.drop, p.dark ? 0.55 : 0.45)
    for (const [x0, y0, x1, y1, width] of this.twigs) {
      if (width < 0.75) continue
      ctx.lineWidth = width * 0.42
      ctx.beginPath()
      ctx.moveTo(x0, y0 - width * 0.5)
      ctx.lineTo(x1, y1 - width * 0.5)
      ctx.stroke()
    }
    ctx.restore()
  }

  /** Poświata wokół płomienia. */
  private drawLampLight(ctx: CanvasRenderingContext2D) {
    const { w, h, palette: p } = this
    const [x, y] = this.flamePos()
    const k = this.flicker()
    const halo = ctx.createRadialGradient(x, y, 0, x, y, h * 0.8)
    halo.addColorStop(0, rgba(p.warm, (p.dark ? 0.52 : 0.4) * k))
    halo.addColorStop(0.3, rgba(p.warm, (p.dark ? 0.18 : 0.14) * k))
    halo.addColorStop(1, rgba(p.warm, 0))
    ctx.fillStyle = halo
    ctx.fillRect(0, 0, w, h)
  }

  /** Lampa naftowa: podstawa, szkło, płomień, kabłąk i czapa śniegu na wierzchu. */
  private drawLamp(ctx: CanvasRenderingContext2D) {
    const p = this.palette
    const [fx, fy] = this.flamePos()
    const base = fy + 15
    const body = rgba(p.ink, p.dark ? 0.85 : 0.6)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.fillStyle = body
    ctx.beginPath()
    ctx.moveTo(fx - 6, base)
    ctx.lineTo(fx + 6, base)
    ctx.lineTo(fx + 4.5, base - 4)
    ctx.lineTo(fx - 4.5, base - 4)
    ctx.closePath()
    ctx.fill()
    // Szkło.
    ctx.fillStyle = rgba(mixRgb(p.warm, [255, 255, 255], 0.3), 0.3)
    ctx.beginPath()
    ctx.moveTo(fx - 4.5, base - 4)
    ctx.quadraticCurveTo(fx - 6.5, base - 11, fx - 3.5, base - 17)
    ctx.lineTo(fx + 3.5, base - 17)
    ctx.quadraticCurveTo(fx + 6.5, base - 11, fx + 4.5, base - 4)
    ctx.closePath()
    ctx.fill()
    // Płomień: kropla drgająca nierówno.
    const fl = 0.8 + 0.2 * Math.sin(this.t * 7.3) + 0.12 * Math.sin(this.t * 17.9)
    ctx.fillStyle = rgba(mixRgb(p.warm, [255, 255, 255], 0.45), 0.95)
    ctx.beginPath()
    ctx.ellipse(fx + Math.sin(this.t * 5) * 0.4, base - 11, 1.7 * fl, 3.6 * fl, 0, 0, TAU)
    ctx.fill()
    // Kołnierz i kabłąk.
    ctx.strokeStyle = body
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(fx - 4, base - 17)
    ctx.lineTo(fx + 4, base - 17)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(fx, base - 17, 5, Math.PI, 0)
    ctx.stroke()
    // Czapa śniegu na kloszu.
    if (this.lampSnow > 0.3) {
      ctx.fillStyle = rgba(p.drop, p.dark ? 0.75 : 0.6)
      ctx.beginPath()
      ctx.moveTo(fx - 5, base - 21)
      ctx.quadraticCurveTo(fx, base - 22 - this.lampSnow * 1.8, fx + 5, base - 21)
      ctx.closePath()
      ctx.fill()
    }
  }

  /**
   * Miś polarny śpiący zwinięty w zaspie, pyskiem w stronę lampy. Sylwetka to jedna ciągła krzywa
   * w jednostkach ciała (1 = promień `R`, oś Y w dół, zero na linii śniegu): tępy pysk oparty na
   * łapie, strome czoło, kopuła czaszki, płytki kark, grzbiet szczytem nad zadem, brzuch i łapa.
   * Uszy rysujemy PRZED tułowiem — zostają z nich guzki do połowy wtopione w czaszkę (w obrysie
   * robiły szpiczaste haki). Skala jest ujemna w poziomie, więc zwierzak patrzy w prawo, na ogień;
   * światło kładziemy osobnym kołowym gradientem przyciętym do sylwetki. Oddech skaluje ciało od
   * linii śniegu, więc łapy stoją w miejscu.
   */
  private drawBear(ctx: CanvasRenderingContext2D) {
    const { w, h, palette: p } = this
    const R = Math.min(22, h * 0.19)
    const bx = w * 0.64
    const ground = h - (this.drift[this.col(bx)] ?? 0) - R * 0.46
    const breath = 1 + Math.sin(this.t * 1.5) * 0.03
    // Kreski muszą być ciemniejsze od futra w obu motywach — `ink` jest na to za jasny.
    const edge = mixRgb(p.drop, [0, 0, 0], p.dark ? 0.68 : 0.58)
    const [lx, ly] = this.flamePos()
    // Jasność liczona po stronie pyska — tam, gdzie pada ogień. Lampa stoi dalej, niż sięga
    // zasięg liczony dla płatków, więc futro doświetlamy mocniej.
    const k = Math.min(1, this.lightAt(bx + R * 1.4, ground - R * 0.3) * 2.6)

    // Cień na śniegu, po stronie przeciwnej do lampy.
    ctx.fillStyle = rgba(p.ink, p.dark ? 0.26 : 0.13)
    ctx.beginPath()
    ctx.ellipse(bx + R * 0.2, ground + R * 0.45, R * 1.5, R * 0.16, 0, 0, TAU)
    ctx.fill()

    ctx.save()
    ctx.translate(bx, ground)
    ctx.scale(-R, R * breath)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    const earFar = () => {
      ctx.beginPath()
      ctx.ellipse(-1.1, -0.64, 0.16, 0.15, 0, 0, TAU)
    }
    const earNear = () => {
      ctx.beginPath()
      ctx.ellipse(-0.64, -0.76, 0.22, 0.21, 0, 0, TAU)
    }
    const body = () => {
      ctx.beginPath()
      // czubek pyska: krótki, tępy i głęboki, oparty na łapie
      ctx.moveTo(-1.82, 0.14)
      ctx.bezierCurveTo(-1.8, -0.02, -1.66, -0.12, -1.48, -0.14)
      // „stop”: przejście z pyska w strome czoło
      ctx.bezierCurveTo(-1.42, -0.36, -1.34, -0.52, -1.18, -0.64)
      // kopuła czaszki — łeb wtulony, niżej niż grzbiet
      ctx.bezierCurveTo(-1.02, -0.78, -0.84, -0.86, -0.66, -0.84)
      ctx.bezierCurveTo(-0.56, -0.83, -0.48, -0.76, -0.42, -0.72)
      // kark i bark: jedno płynne wejście na grzbiet
      ctx.bezierCurveTo(-0.22, -0.66, -0.14, -1.1, 0.2, -1.32)
      ctx.bezierCurveTo(0.6, -1.56, 1.14, -1.2, 1.26, -0.58)
      // zad w dół
      ctx.bezierCurveTo(1.32, -0.14, 1.14, 0.3, 0.88, 0.42)
      // brzuch w śniegu
      ctx.bezierCurveTo(0.5, 0.58, -0.1, 0.58, -0.5, 0.5)
      // przednia łapa przed pyskiem
      ctx.bezierCurveTo(-0.76, 0.46, -0.96, 0.6, -1.26, 0.56)
      ctx.bezierCurveTo(-1.52, 0.52, -1.72, 0.46, -1.8, 0.34)
      ctx.bezierCurveTo(-1.86, 0.26, -1.85, 0.2, -1.82, 0.14)
      ctx.closePath()
    }

    // Futro kryjące, ale ciemniejsze od śniegu — inaczej czyta się jak chmura leżąca na zaspie.
    const lit = mixRgb(mixRgb(p.drop, p.ink, p.dark ? 0.26 : 0.22), p.warm, Math.min(0.5, k * 0.75))
    const shade = mixRgb(p.drop, p.ink, p.dark ? 0.6 : 0.5)
    const fur = ctx.createLinearGradient(-1.9, 0.2, 1.3, -1.1)
    fur.addColorStop(0, rgba(lit, 1))
    fur.addColorStop(0.45, rgba(mixRgb(p.drop, p.ink, p.dark ? 0.44 : 0.36), 1))
    fur.addColorStop(1, rgba(shade, 1))
    ctx.fillStyle = fur
    ctx.strokeStyle = rgba(edge, 0.9)
    ctx.lineWidth = 1.2 / R
    // Dalsze ucho ciemniejsze — druga strona głowy.
    ctx.save()
    ctx.globalAlpha = 0.75
    earFar()
    ctx.fill()
    ctx.stroke()
    ctx.restore()
    earNear()
    ctx.fill()
    ctx.stroke()
    body()
    ctx.fill()
    ctx.stroke()

    ctx.save()
    body()
    ctx.clip()
    // Brzuch ciemniejszy niż grzbiet — inaczej kłębek jest płaski.
    const belly = ctx.createLinearGradient(0, 0.6, 0, -0.4)
    belly.addColorStop(0, rgba(edge, p.dark ? 0.4 : 0.3))
    belly.addColorStop(1, rgba(edge, 0))
    ctx.fillStyle = belly
    ctx.fillRect(-2, -1.8, 4, 2.4)
    // Światło lampy padające na futro: koło wokół płomienia, przycięte do sylwetki.
    const glowX = (bx - lx) / R
    const glowY = (ly - ground) / (R * breath)
    const glow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, (h * 0.95) / R)
    glow.addColorStop(0, rgba(p.warm, Math.min(0.6, 0.75 * k)))
    glow.addColorStop(0.45, rgba(p.warm, Math.min(0.3, 0.38 * k)))
    glow.addColorStop(1, rgba(p.warm, 0))
    ctx.fillStyle = glow
    ctx.fillRect(-2, -1.8, 4, 2.4)
    ctx.restore()

    // Rąbek światła na czole i karku — krawędź od strony ognia.
    ctx.strokeStyle = rgba(
      mixRgb(p.drop, p.warm, Math.min(0.8, 0.35 + k * 0.6)),
      (p.dark ? 0.6 : 0.42) * Math.min(1, 0.45 + k),
    )
    ctx.lineWidth = 1.1 / R
    ctx.beginPath()
    ctx.moveTo(-1.46, -0.18)
    ctx.bezierCurveTo(-1.4, -0.42, -1.3, -0.56, -1.16, -0.66)
    ctx.bezierCurveTo(-1.0, -0.8, -0.82, -0.88, -0.64, -0.86)
    ctx.stroke()

    // Kreski: żuchwa na łapie, krawędź łapy z palcem, tylna łapa, wnętrze ucha. Więcej ich było,
    // ale w skali karty zbiegały się przy pysku w supeł.
    ctx.strokeStyle = rgba(edge, 0.75)
    ctx.lineWidth = 1.1 / R
    ctx.beginPath()
    ctx.moveTo(-1.6, 0.26)
    ctx.bezierCurveTo(-1.42, 0.34, -1.2, 0.3, -1.06, 0.2)
    ctx.moveTo(-1.28, 0.58)
    ctx.bezierCurveTo(-1.12, 0.44, -0.94, 0.4, -0.78, 0.42)
    ctx.moveTo(-1.02, 0.54)
    ctx.lineTo(-0.97, 0.45)
    ctx.moveTo(1.02, 0.36)
    ctx.bezierCurveTo(0.74, 0.08, 0.42, 0.16, 0.34, 0.48)
    ctx.moveTo(-0.74, -0.8)
    ctx.bezierCurveTo(-0.7, -0.9, -0.58, -0.9, -0.55, -0.82)
    ctx.stroke()

    // Oko: śpiąc sama kreska powieki, przy zacinaniu soczewka rosnąca spod niej.
    const eye = this.bearEye * this.bearEye * (3 - 2 * this.bearEye)
    if (eye < 0.04) {
      ctx.beginPath()
      ctx.arc(-1.26, -0.18, 0.13, 0.1 * Math.PI, 0.9 * Math.PI)
      ctx.stroke()
    } else {
      ctx.fillStyle = rgba(edge, 0.92)
      ctx.beginPath()
      ctx.ellipse(-1.26, -0.2, 0.1, 0.13 * eye, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = `rgba(255,255,255,${0.5 * eye})`
      ctx.beginPath()
      ctx.ellipse(-1.29, -0.23, 0.035, 0.045 * eye, 0, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.arc(-1.26, -0.2, 0.14, (0.08 + 0.12 * eye) * Math.PI, (0.92 - 0.12 * eye) * Math.PI)
      ctx.stroke()
    }
    // Nos i kreska pyszczka.
    ctx.fillStyle = rgba(edge, 0.95)
    ctx.beginPath()
    ctx.ellipse(-1.74, 0.08, 0.15, 0.12, -0.3, 0, TAU)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(-1.73, 0.2)
    ctx.bezierCurveTo(-1.7, 0.3, -1.64, 0.32, -1.58, 0.29)
    ctx.stroke()

    // Śnieg, który napadał na grzbiet.
    if (this.bearSnow > 0.25) {
      ctx.strokeStyle = rgba(p.drop, p.dark ? 0.85 : 0.7)
      ctx.lineWidth = (this.bearSnow * 1.1) / R
      ctx.beginPath()
      ctx.moveTo(-0.34, -0.74)
      ctx.bezierCurveTo(-0.08, -1.14, 0.5, -1.44, 1.08, -0.9)
      ctx.stroke()
    }

    ctx.restore()

    // Zaspa jeszcze raz: brzuch i łapy znikają w śniegu.
    this.drawDrift(ctx)
  }

  draw(ctx: CanvasRenderingContext2D) {
    const { w, h, palette: p } = this
    if (!w || !h) return
    const strong = p.dark ? 0.46 : 0.5
    ctx.clearRect(0, 0, w, h)

    // Niebo: jasny welon od góry (śnieg rozprasza światło, nie ciemnieje jak w burzy).
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, rgba(p.cloudFront, 0.1))
    sky.addColorStop(0.75, rgba(p.cloudFront, 0))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    // Szron w górnych kątach.
    for (const x of [0, w]) {
      const g = ctx.createRadialGradient(x, 0, 0, x, 0, h * 0.95)
      g.addColorStop(0, rgba(p.drop, (p.dark ? 0.14 : 0.1) * SNOW.frost))
      g.addColorStop(1, rgba(p.drop, 0))
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }

    this.drawTree(ctx)
    this.drawDrift(ctx)
    this.drawLampLight(ctx)
    this.drawBear(ctx)

    // Płatki: dalekie jako blade kropki, bliskie jako smugi wzdłuż lotu; w świetle lampy cieplejsze.
    const slant = Math.tan(this.wind())
    ctx.lineCap = 'round'
    for (const layer of [0, 1, 2]) {
      const lo = layer / 3
      const hi = (layer + 1) / 3
      const alpha = 0.1 + hi * strong
      for (const f of this.flakes) {
        if (f.z < lo || (layer < 2 && f.z >= hi)) continue
        const k = this.lightAt(f.x, f.y)
        const color = rgba(mixRgb(p.drop, p.warm, k * 0.9), alpha * (1 + k * 0.9))
        if (layer < 2) {
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(f.x, f.y, 0.7 + 1.3 * f.z, 0, TAU)
          ctx.fill()
          continue
        }
        // Smuga wzdłuż lotu — płatek zamazany prędkością, jak krople w deszczu.
        const len = (SNOW.size[0] + SNOW.size[1] * f.z) * 2.2
        ctx.strokeStyle = color
        ctx.lineWidth = 0.6 + hi + k * 0.4
        ctx.beginPath()
        ctx.moveTo(f.x, f.y)
        ctx.lineTo(f.x - slant * len, f.y - len)
        ctx.stroke()
      }
    }

    // Biały welon w porywie.
    if (this.gust > 0) {
      ctx.fillStyle = rgba(p.drop, SNOW.whiteout * this.gust)
      ctx.fillRect(0, 0, w, h)
    }

    // Drobinki z osiadania.
    ctx.fillStyle = rgba(p.drop, strong)
    for (const q of this.puffs) {
      ctx.globalAlpha = 1 - q.life / q.max
      ctx.fillRect(q.x, q.y, 1.2, 1.2)
    }
    ctx.globalAlpha = 1

    drawClouds(ctx, this.clouds, p, 0, 0.78)
    this.drawLamp(ctx)
  }
}
