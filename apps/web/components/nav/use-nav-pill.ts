'use client'

import { type RefObject, useLayoutEffect, useRef } from 'react'
import { reducedMotion, springTiming } from '@/lib/motion'

type Box = { left: number; top: number; width: number; height: number }
type Rest = {
  active: string | undefined
  pill: Box | null
  islands: Box[]
  links: Map<string, number>
  label: { box: Box; text: string } | null
}

/** Trochę wolniej niż przyciski i bez odbicia: długa droga przez cały ekran. */
const TIMING = { duration: 0.45, bounce: 0 }
/** Szerokość zaokrąglonego końca wysepki (połowa jej wysokości); środek nachodzi na nie o 1 px. */
const CAP = 27
/** Nazwa wybranej pozycji: odstęp między literami (ms) i skąd się podnoszą (px). */
const LETTER_STAGGER = 18
const LETTER_RISE = 6
/** Ruch jednej litery i opóźnienie nowej nazwy (pigułka musi się zbliżyć). */
const LETTER_MS = 260
const LETTER_DELAY = 80
/** Wejście i ta sama krzywa odwrócona w czasie dla wyjścia: znikanie jest lustrem pojawiania się. */
const LETTER_IN = 'cubic-bezier(.2,.8,.2,1)'
const LETTER_OUT = 'cubic-bezier(.8,0,.8,.2)'

/** Przejście między wysepkami: pigułka chowa się i wyrasta jako kropka tej szerokości (px)… */
const EDGE_NUB = 24
/** …przy wewnętrznej krawędzi wysepki (jej `p-1`). */
const EDGE_INSET = 4
/** Stara pigułka znika szybciej, niż nowa wyrasta. */
const LEAVE_TIMING = { duration: 0.25, bounce: 0 }

/** Która wysepka zawiera środek pudełka (-1, gdy żadna). */
const islandAt = (b: Box, islands: Box[]) =>
  islands.findIndex((i) => {
    const mid = b.left + b.width / 2
    return mid >= i.left && mid <= i.left + i.width
  })

/** `backgroundColor` → `background-color` (do zdejmowania stylu w locie). */
const kebab = (prop: string) => prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

const boxOf = (el: Element, origin: DOMRect): Box => {
  const r = el.getBoundingClientRect()
  return { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height }
}

/**
 * Zmiana pozycji w menu: pigułka jedzie do nowej, wysepki zmieniają szerokość, ikony się przesuwają.
 *
 * Wszystko samym `transform` i `opacity`, więc jedzie w kompozytorze: wątek jest wtedy zajęty
 * rysowaniem nowego widoku i animacja szerokości by się rwała. Docelowy układ wchodzi od razu, a
 * elementy dojeżdżają do niego z poprzednich miejsc. Na czas ruchu tło wysepek i wybranej pozycji
 * przejmują osobne elementy (wysepka z trzech kawałków, żeby skalowanie nie psuło zaokrągleń).
 * Przerwane w połowie rusza z miejsca, w którym jest.
 */
export function useNavPill(
  nav: RefObject<HTMLElement | null>,
  pill: RefObject<HTMLElement | null>,
  active: string | undefined,
) {
  const rest = useRef<Rest | null>(null)
  /** Numer ruchu: po przerwanym przejściu stare sprzątanie nie zdejmuje stylów nowemu. */
  const turn = useRef(0)

  useLayoutEffect(() => {
    const root = nav.current
    const mark = pill.current
    if (!root || !mark) return
    const links = [...root.querySelectorAll<HTMLElement>('[data-nav]')]
    const islands = [...root.querySelectorAll<HTMLElement>('[data-island]')]
    const skins = [...root.querySelectorAll<HTMLElement>('[data-skin]')]
    const target = links.find((l) => l.dataset.nav === active)
    const origin = root.getBoundingClientRect()
    const prev = rest.current
    const moved = prev !== null && prev.active !== active
    const flying = mark.getAnimations().length > 0
    if (!moved && flying) return

    // Bieżące miejsca: w locie z ekranu, w spoczynku te sprzed zmiany.
    const from = flying
      ? {
          pill: boxOf(mark, origin),
          islands: skins.map((s) => {
            const l = boxOf(s.children[1] as Element, origin)
            const r = boxOf(s.children[3] as Element, origin)
            return { ...l, width: r.left + r.width - l.left }
          }),
          links: new Map(links.map((l) => [l.dataset.nav ?? '', boxOf(l, origin).left])),
        }
      : prev

    const letters = [...root.querySelectorAll('[data-letter]')]
    const moving = [
      mark,
      ...links,
      ...islands,
      ...skins,
      ...skins.flatMap((s) => [...s.children]),
      ...letters,
    ]
    for (const el of moving)
      for (const a of el.getAnimations()) if (a.id.startsWith('nav-')) a.cancel()

    const label = target?.querySelector('span')
    const now: Rest = {
      active,
      pill: target ? boxOf(target, origin) : null,
      islands: islands.map((i) => boxOf(i, origin)),
      links: new Map(links.map((l) => [l.dataset.nav ?? '', boxOf(l, origin).left])),
      label: label ? { box: boxOf(label, origin), text: label.textContent ?? '' } : null,
    }
    rest.current = now
    if (!moved || !from?.pill || !now.pill || !target || reducedMotion()) return

    const timing = springTiming(TIMING)
    const run = (el: Element, first: Keyframe, last: Keyframe, id = 'nav-move') =>
      el.animate([first, last], { ...timing, id })
    /**
     * Tło, obramowanie i cień na czas ruchu przejmują osobne elementy, więc oryginałom je zdejmujemy.
     * Wcześniej trzymała je animacja WAAPI o stałej wartości — ale animacja koloru tła na tym samym
     * elemencie, co animacja `transform`, wywracała renderer po powrocie karty z tła (Android:
     * wejście w inną aplikację i powrót do planera, potem zmiana widoku). Teraz to zwykły styl w
     * locie, zdejmowany, gdy pigułka dojedzie.
     */
    const held: { el: HTMLElement; style: Record<string, string> }[] = []
    const hold = (el: HTMLElement, style: Record<string, string>) => {
      Object.assign(el.style, style)
      held.push({ el, style })
    }
    const release = () => {
      for (const { el, style } of held)
        for (const key of Object.keys(style)) el.style.setProperty(kebab(key), '')
    }
    const slide = (dx: number, scale = 1) => `translateX(${dx}px) scaleX(${scale})`

    // Pigułka; tło wybranej pozycji wraca, gdy dojedzie, a poprzedniej nie gaśnie osobno.
    const p = now.pill
    Object.assign(mark.style, {
      left: `${p.left}px`,
      top: `${p.top}px`,
      width: `${p.width}px`,
      height: `${p.height}px`,
    })
    let flight: Animation | null = null
    const fromIsland = islandAt(from.pill, from.islands)
    const toIsland = islandAt(p, now.islands)
    const was = from.islands[fromIsland]
    const into = now.islands[toIsland]
    if (fromIsland !== toIsland && was && into) {
      // Między wysepkami pigułka nie jedzie przez „+”: znika przy krawędzi starej wysepki
      // od strony „+” i wyrasta przy krawędzi nowej, od tej samej strony.
      const right = toIsland > fromIsland
      const nub = Math.min(EDGE_NUB, p.width, from.pill.width)
      const enterAt = right ? into.left + EDGE_INSET : into.left + into.width - EDGE_INSET - nub
      const leaveAt = right ? was.left + was.width - EDGE_INSET - nub : was.left + EDGE_INSET
      flight = run(
        mark,
        { opacity: 0, transform: slide(enterAt - p.left, nub / p.width) },
        { opacity: 1, transform: slide(0) },
        'nav-pill',
      )
      const ghost = document.createElement('span')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.className = mark.className
      Object.assign(ghost.style, {
        left: `${from.pill.left}px`,
        top: `${from.pill.top}px`,
        width: `${from.pill.width}px`,
        height: `${from.pill.height}px`,
      })
      mark.before(ghost)
      ghost
        .animate(
          [
            { opacity: 1, transform: slide(0) },
            {
              opacity: 0,
              transform: slide(leaveAt - from.pill.left, nub / from.pill.width),
            },
          ],
          { ...springTiming(LEAVE_TIMING), id: 'nav-ghost' },
        )
        .finished.catch(() => {})
        .finally(() => ghost.remove())
    } else
      flight = run(
        mark,
        {
          opacity: 1,
          transform: slide(from.pill.left - p.left, from.pill.width / p.width),
        },
        { opacity: 1, transform: slide(0) },
        'nav-pill',
      )
    for (const l of links) hold(l, { backgroundColor: 'transparent' })

    islands.forEach((island, i) => {
      const skin = skins[i]
      const to = now.islands[i]
      const was = from.islands[i]
      if (!skin || !to || !was) return
      Object.assign(skin.style, {
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
      })
      const [shadow, left, middle, right] = [...skin.children]
      if (!shadow || !left || !middle || !right) return
      const dl = was.left - to.left
      const dr = was.left + was.width - to.left - to.width
      const core = (b: Box) => b.width - 2 * CAP + 2
      hold(skin, { opacity: '1' })
      hold(island, {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        boxShadow: 'none',
      })
      run(shadow, { transform: slide(dl, was.width / to.width) }, { transform: slide(0) })
      run(left, { transform: slide(dl) }, { transform: slide(0) })
      run(middle, { transform: slide(dl, core(was) / core(to)) }, { transform: slide(0) })
      run(right, { transform: slide(dr) }, { transform: slide(0) })
    })

    const myTurn = (turn.current += 1)
    void flight?.finished
      .catch(() => {})
      .finally(() => {
        if (turn.current === myTurn) release()
      })

    for (const l of links) {
      const id = l.dataset.nav ?? ''
      const dx = (from.links.get(id) ?? 0) - (now.links.get(id) ?? 0)
      if (Math.abs(dx) > 0.5) run(l, { transform: slide(dx) }, { transform: slide(0) })
    }

    // Nazwa pojawia się, gdy pigułka już się zbliża: litery podnoszą się kolejno. Poprzednia
    // znika tym samym ruchem odwróconym: litery opadają od ostatniej, w tym samym tempie.
    label?.querySelectorAll('[data-letter]').forEach((letter, i) => {
      letter.animate(
        [
          { opacity: 0, transform: `translateY(${LETTER_RISE}px)` },
          { opacity: 1, transform: 'none' },
        ],
        {
          duration: LETTER_MS,
          delay: LETTER_DELAY + i * LETTER_STAGGER,
          easing: LETTER_IN,
          fill: 'backwards',
          id: 'nav-label',
        },
      )
    })
    if (prev?.label && !flying) {
      const old = document.createElement('span')
      old.setAttribute('aria-hidden', 'true')
      old.className = 'pointer-events-none absolute text-sm font-bold whitespace-nowrap text-accent'
      old.style.left = `${prev.label.box.left}px`
      old.style.top = `${prev.label.box.top}px`
      const letters = [...prev.label.text].map((ch) => {
        const span = document.createElement('span')
        span.className = 'inline-block'
        span.textContent = ch
        return span
      })
      old.append(...letters)
      root.append(old)
      const runs = letters.map((letter, i) =>
        letter.animate(
          [
            { opacity: 1, transform: 'none' },
            { opacity: 0, transform: `translateY(${LETTER_RISE}px)` },
          ],
          {
            duration: LETTER_MS,
            delay: (letters.length - 1 - i) * LETTER_STAGGER,
            easing: LETTER_OUT,
            fill: 'both',
          },
        ),
      )
      // Nazwa chowa się w ikonę razem z kurczącą się pozycją, więc sąsiad nie najeżdża na litery.
      runs.push(
        old.animate(
          { clipPath: ['inset(0 0 0 0)', 'inset(0 100% 0 0)'] },
          { ...timing, fill: 'both' },
        ),
      )
      void Promise.all(runs.map((a) => a.finished))
        .catch(() => {})
        .finally(() => old.remove())
    }
  })
}
