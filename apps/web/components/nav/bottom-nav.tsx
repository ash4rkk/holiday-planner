'use client'

import { LayoutDashboard, List, Luggage, Map as MapIcon, Sun } from 'lucide-react'
import Link from 'next/link'
import { useParams, usePathname } from 'next/navigation'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cx } from '@/components/ui'
import { useExit } from '@/lib/exit'
import { useDismiss } from '@/lib/use-dismiss'
import { useScrollHidden } from '@/lib/use-scroll-direction'
import { useNavPill } from './use-nav-pill'

const LAST_TRIP_KEY = 'planer-last-trip'
const VIEWS = [
  { view: 'today', label: 'dziś', icon: Sun },
  { view: 'list', label: 'lista', icon: List },
  { view: 'board', label: 'tablica', icon: LayoutDashboard },
  { view: 'map', label: 'mapa', icon: MapIcon },
] as const

/** Kierunek przejścia między widokami wyjazdu: nowy widok wjeżdża od strony, w którą idziemy. */
export function navDirection(from: number, to: number): string[] | undefined {
  if (from < 0 || to < 0 || from === to) return undefined
  return [to > from ? 'nav-forward' : 'nav-back']
}
/** Wysepka menu: pełne tło `raised`, obwódka `sel`, cień warstwy pływającej. */
export const NAV_ISLAND =
  'pointer-events-auto flex items-center gap-0.5 rounded-full border border-sel bg-raised p-1 shadow-float'
export const NAV_SLOT = 'nav-slot'
/**
 * Zdarzenie „miejsce na „+” gotowe”. Widok wstawia tam „+” portalem dopiero po hydratacji menu:
 * menu jest w osobnym <Suspense>, więc widok bywa gotowy wcześniej, a obcy element w jeszcze
 * nieuwodnionym menu to błąd hydratacji (React buduje menu od nowa i „+” zostaje w odpiętym węźle).
 */
export const NAV_SLOT_READY = 'nav-slot-ready'

/**
 * Menu wyjazdu w dwóch wysepkach: dziś, lista, „+” widoku, tablica, mapa (pogoda jest w „dziś”). Poza wyjazdem prowadzi do ostatnio
 * otwartego, a bez żadnego wyjazdu do listy wyjazdów. Na wyborze profilu jej nie ma.
 */
/** Wyjazd w przełączniku menu (flaga gotowa z serwera). */
export type NavTrip = { id: string; title: string; sub: string; flag?: ReactNode }

export function BottomNav({
  fallbackTripId,
  trips = [],
}: {
  fallbackTripId?: string
  trips?: NavTrip[]
}) {
  const slot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = slot.current
    if (!el) return
    el.dataset.ready = '1'
    window.dispatchEvent(new Event(NAV_SLOT_READY))
    return () => {
      delete el.dataset.ready
    }
  })
  const pathname = usePathname()
  const params = useParams<{ tripId?: string }>()
  // Na Tablicy i Mapie menu się nie chowa — przesuwanie palcem rusza widokiem.
  const hidden = useScrollHidden(!/\/(board|map)$/.test(pathname), pathname)
  const [lastTrip, setLastTrip] = useState<string>()
  useEffect(() => {
    try {
      if (params.tripId) localStorage.setItem(LAST_TRIP_KEY, params.tripId)
      setLastTrip(localStorage.getItem(LAST_TRIP_KEY) ?? undefined)
    } catch {}
  }, [params.tripId])
  const tripId = params.tripId ?? lastTrip ?? fallbackTripId
  const tripHref = (view: string) => (tripId ? `/trips/${tripId}/${view}` : '/trips')

  // Pozycja podświetla się od razu po dotknięciu, zanim przyjdzie nowy widok.
  const [tapped, setTapped] = useState<string>()
  useEffect(() => setTapped(undefined), [pathname])
  const current = tapped ?? pathname
  const items = VIEWS.map((v) => ({
    ...v,
    href: tripHref(v.view),
    active: current.endsWith(`/${v.view}`),
  }))
  const island = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  useNavPill(island, pill, items.find((i) => i.active)?.view)
  const activeIndex = VIEWS.findIndex((v) => pathname.endsWith(`/${v.view}`))

  if (pathname === '/') return null

  return (
    <nav
      aria-label="menu"
      className={cx(
        'bottom-nav fixed inset-x-0 bottom-0 z-(--z-nav) flex justify-center pb-[max(8px,env(safe-area-inset-bottom))]',
        'pointer-events-none transition-transform duration-200 motion-reduce:transition-none',
        hidden && 'translate-y-[calc(100%+8px)]',
      )}
    >
      {/* Dwie wysepki z „+” pośrodku. Siatka 1fr · auto · 1fr trzyma „+” na środku ekranu,
          a wysepki rosną na zewnątrz, gdy wybrana pozycja rozwija się z nazwą. */}
      <div
        ref={island}
        className="relative grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 px-4"
      >
        {/* Tła wysepek i pigułka tylko na czas ruchu (use-nav-pill.ts); w spoczynku mają je same
            wysepki i wybrana pozycja. */}
        <IslandSkin />
        <IslandSkin />
        <span
          ref={pill}
          aria-hidden="true"
          className="pointer-events-none absolute origin-left rounded-full bg-active opacity-0 will-change-transform"
        />
        <ul data-island className={cx(NAV_ISLAND, 'justify-self-end')}>
          {items.slice(0, 2).map((item, i) => (
            <NavItem
              key={item.view}
              {...item}
              dir={navDirection(activeIndex, i)}
              onTap={setTapped}
            />
          ))}
        </ul>
        {/* Środek: „+” (AddButton) z widoku. Bez niego (lista wyjazdów, pogoda) flaga wyjazdu,
            do którego prowadzi menu — dotknięcie przełącza wyjazd. */}
        <div className="pointer-events-auto relative flex items-center justify-center [&:has(>#nav-slot:not(:empty))>.trip-switch]:hidden">
          <div
            ref={slot}
            id={NAV_SLOT}
            className="flex size-14 items-center justify-center empty:hidden"
          />
          <TripSwitch
            trips={trips}
            current={tripId}
            view={tripView(pathname)}
            inTrip={!!params.tripId}
          />
        </div>
        <ul data-island className={cx(NAV_ISLAND, 'justify-self-start')}>
          {items.slice(2).map((item, i) => (
            <NavItem
              key={item.view}
              {...item}
              dir={navDirection(activeIndex, i + 2)}
              onTap={setTapped}
            />
          ))}
        </ul>
      </div>
    </nav>
  )
}

/** Wysepka z cienia, dwóch zaokrąglonych końców i środka: zmienia szerokość samym `transform`. */
function IslandSkin() {
  const part = 'absolute inset-y-0 border-sel bg-raised will-change-transform'
  return (
    <span data-skin aria-hidden="true" className="pointer-events-none absolute opacity-0">
      <span className="absolute inset-0 origin-left rounded-full shadow-float will-change-transform" />
      <span className={cx(part, 'left-0 w-[27px] rounded-l-full border border-r-0')} />
      <span className={cx(part, 'inset-x-[26px] origin-left border-y')} />
      <span className={cx(part, 'right-0 w-[27px] rounded-r-full border border-l-0')} />
    </span>
  )
}

function NavItem({
  view,
  href,
  label,
  icon: Icon,
  active,
  dir,
  onTap,
}: {
  view: string
  href: string
  label: string
  icon: (typeof VIEWS)[number]['icon']
  active: boolean
  dir?: string[]
  onTap: (href: string) => void
}) {
  return (
    <li>
      <Link
        data-nav={view}
        href={href}
        transitionTypes={dir}
        onNavigate={() => onTap(href)}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        className={cx(
          // Ikona zawsze 12 px od lewej: stoi w miejscu, gdy nazwa się zwija i rozwija.
          // Bez `.press`: ugięcie wybranej pozycji w trakcie jazdy pigułki trzęsło ikoną i nazwą
          // (pozycja jednocześnie się rozszerza); reakcją na dotyk jest sama pigułka.
          'relative flex h-11 transition-colors duration-150 ease-out items-center gap-1.5 overflow-hidden rounded-full pl-3',
          active ? 'bg-active pr-3.5 text-accent' : 'w-11 text-muted hover:text-text',
        )}
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" strokeWidth={1.8} />
        {/* Litery osobno: przy zmianie pozycji podnoszą się kolejno (use-nav-pill.ts).
            Czytnik ekranu bierze nazwę z aria-label linku. */}
        <span className={cx('text-sm font-bold whitespace-nowrap', !active && 'opacity-0')}>
          {[...label].map((ch, i) => (
            <span key={i} data-letter className="inline-block">
              {ch}
            </span>
          ))}
        </span>
      </Link>
    </li>
  )
}

/** Ostatni człon ścieżki widoku wyjazdu, także pogody (zostaje przy przełączeniu wyjazdu). */
function tripView(pathname: string): string | undefined {
  return /^\/trips\/[\w-]+\/(\w+)$/.exec(pathname)?.[1]
}

/** Flaga wyjazdu w środku menu i lista wyjazdów nad nią. */
function TripSwitch({
  trips,
  current,
  view,
  inTrip,
}: {
  trips: NavTrip[]
  current?: string
  view?: string
  inTrip: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, () => setOpen(false), ref)
  const exit = useExit('pop')
  const trip = trips.find((t) => t.id === current)
  if (!trip) return null
  return (
    <div ref={ref} className="trip-switch relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`wyjazd: ${trip.title} · zmień`}
        title={trip.title}
        className="press flex size-14 items-center justify-center rounded-full border-2 border-accent bg-raised shadow-float"
      >
        {trip.flag ?? <Luggage className="size-5 text-accent" aria-hidden="true" />}
      </button>
      {open && (
        <div
          ref={exit}
          role="menu"
          aria-label="wyjazdy"
          className="island pop-menu shadow-float absolute bottom-[calc(100%+8px)] left-1/2 origin-bottom flex w-64 -translate-x-1/2 flex-col p-1"
        >
          <p className="px-3 pt-1.5 pb-1 text-xs text-subtle italic">menu prowadzi do</p>
          {trips.map((t) => (
            <Link
              key={t.id}
              role="menuitem"
              href={`/trips/${t.id}/${view ?? 'today'}`}
              onClick={() => setOpen(false)}
              aria-current={t.id === current ? 'true' : undefined}
              className={cx(
                'flex min-h-11 items-center gap-2.5 rounded-inner px-3 py-1.5',
                t.id === current ? 'bg-active text-accent' : 'hover:bg-raised',
              )}
            >
              <span className="flex w-6 shrink-0 justify-center">
                {t.flag ?? <Luggage className="size-4 text-subtle" aria-hidden="true" />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold">{t.title}</span>
                <span className="truncate text-xs text-subtle">{t.sub}</span>
              </span>
            </Link>
          ))}
          {inTrip && (
            <Link
              role="menuitem"
              href="/trips"
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center px-3 text-sm text-muted hover:text-accent"
            >
              wszystkie wyjazdy ›
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
