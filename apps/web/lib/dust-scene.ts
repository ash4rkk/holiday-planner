// Tło „pył w świetle”: rzadkie drobinki unoszą się powoli do góry, dryfują w bok i lekko migoczą.
// Sama matematyka i rysowanie na canvasie; pętlę, motyw i „ogranicz ruch” trzyma
// `components/dust-background.tsx`.

export type Rgb = [number, number, number]

type Mote = {
  x: number
  y: number
  r: number
  vx: number
  vy: number
  /** Faza i tempo migotania. */
  phase: number
  pulse: number
}

const TAU = Math.PI * 2
/** Jedna drobinka na tyle px² ekranu — na telefonie ok. 40, na desktopie najwyżej `MAX`. */
const AREA_PER_MOTE = 9000
const MAX = 70
const rand = (a: number, b: number) => a + Math.random() * (b - a)

export class DustScene {
  private w = 0
  private h = 0
  private t = 0
  private motes: Mote[] = []

  constructor(
    private color: Rgb,
    /** Najwyższa krycie drobinki; na jasnym tle mniejsze, bo kolor akcentu jest tam ciemny. */
    private alpha: number,
  ) {}

  setColor(color: Rgb, alpha: number) {
    this.color = color
    this.alpha = alpha
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    const count = Math.min(MAX, Math.round((w * h) / AREA_PER_MOTE))
    this.motes = Array.from({ length: count }, () => this.mote(rand(0, h)))
  }

  private mote(y: number): Mote {
    return {
      x: rand(0, this.w),
      y,
      r: rand(0.6, 1.8),
      // px na sekundę: w górę, lekko w bok
      vx: rand(-5, 5),
      vy: rand(-11, -2.5),
      phase: rand(0, TAU),
      pulse: rand(0.4, 1),
    }
  }

  step(dt: number) {
    this.t += dt
    for (const m of this.motes) {
      m.x += m.vx * dt
      m.y += m.vy * dt
      if (m.y < -4) Object.assign(m, this.mote(this.h + 4))
      if (m.x < -4) m.x = this.w + 4
      else if (m.x > this.w + 4) m.x = -4
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.clearRect(0, 0, this.w, this.h)
    const [r, g, b] = this.color
    for (const m of this.motes) {
      const a = this.alpha * (0.45 + 0.55 * Math.sin(this.t * m.pulse + m.phase))
      if (a <= 0.01) continue
      ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(m.x, m.y, m.r, 0, TAU)
      ctx.fill()
    }
  }
}
