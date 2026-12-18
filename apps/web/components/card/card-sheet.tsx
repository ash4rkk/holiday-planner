'use client'

import {
  bookingStale,
  bookingTodo,
  CARD_TYPE_LABELS,
  CARD_TYPES,
  type CardSnapshot,
  cardsOf,
  contentOf,
  duplicateOf,
  type EditableCardFields,
  formatShortDate,
  fragmentLines,
  hasCoords,
  mergeCards,
  moveToIdeas,
  todayLocal,
  trashCard,
  updateCard,
} from '@planer/core'
import type { Editor } from '@tiptap/react'
import { Check, ChevronRight, Lightbulb, Pencil, Pin, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { askChat } from '@/components/ai/chat-panel'
import { sourceLabel } from '@/components/ai/local-claude'
import { askText } from '@/components/confirm-dialog'
import { cx } from '@/components/ui'
import { withUndo } from '@/lib/undo'
import { useHideWhenInactive } from '@/lib/use-hide-when-inactive'
import { useSheet } from '@/lib/use-sheet'
import { useWide } from '@/lib/use-wide'
import { useCards, useTrip } from '@/lib/yjs/trip-doc'
import { CardChips } from './card-chips'
import { CardEditor } from './card-editor'
import { CardSections, FactsLine, Section } from './card-fields'
import { FormatToolbar, useKeyboardInset } from './format-toolbar'
import { LinkPreviewBlock } from './link-preview'
import { PlaceHeader } from './place-header'
import { TYPE_STYLE } from './type-style'
import { AddVariantChip, VariantBar } from './variant-bar'

export const CARD_PANEL_WIDTH = 440

/** Wysokości arkusza na telefonie: pełny ekran i ponad pół. */
const DETENTS = [1, 0.6] as const

/** Pole, które otwiera klawiaturę: wybór daty i godziny ma własne okno systemowe. */
function opensKeyboard(target: EventTarget): boolean {
  return (target as HTMLElement).matches?.(
    '.ProseMirror, .ProseMirror *, textarea, input:not([type=date], [type=time], [type=checkbox], [type=file])',
  )
}

/**
 * Panel karty: na szerokim ekranie stoi z prawej obok planu, na telefonie to arkusz na pół ekranu.
 * Pełny ekran daje pociągnięcie w górę albo pisanie (po zamknięciu klawiatury arkusz wraca); chipy
 * i przyciski wysokości nie zmieniają. Sekcje są wysepkami. Pusta karta znika przy zamknięciu.
 */
export function CardSheet({
  cardId,
  isNew,
  onClose,
  startInEdit = false,
}: {
  cardId: string
  isNew: boolean
  onClose: () => void
  /** Tablica: karta od razu w edycji (tam się planuje); inne widoki zaczynają od podglądu. */
  startInEdit?: boolean
}) {
  const { doc } = useTrip()
  const wide = useWide()
  const card = useCards().find((c) => c.id === cardId)
  const cardMap = cardsOf(doc).get(cardId)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [typing, setTyping] = useState(isNew)
  const tall = expanded || typing
  // Typy jako chipy pod tytułem: od razu w nowej karcie, w starej po dotknięciu kafla typu.
  const [typesOpen, setTypesOpen] = useState(false)
  // Podgląd albo edycja całej karty (ołówek obok kosza); nowa karta od razu w edycji.
  const [editMode, setEditMode] = useState(isNew || startInEdit)
  useEffect(() => {
    setEditMode(isNew || startInEdit)
    setTypesOpen(false)
  }, [cardId, isNew, startInEdit])
  const showTypes = editMode && (isNew || typesOpen)

  const closeRef = useRef(() => {})
  const { closing, dismiss, sheet, backdrop, foot, grip } = useSheet({
    enabled: !wide,
    detents: DETENTS,
    rest: tall ? 0 : 1,
    onRest: (i) => {
      setExpanded(i === 0)
      if (i > 0) setTyping(false)
    },
    onClose: () => closeRef.current(),
  })

  // Bez przewijania strony pod arkuszem; obok panelu plan dalej się przewija.
  useEffect(() => {
    if (wide) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [wide])

  // Klawiaturę można schować bez wyjścia z pola (wstecz na Androidzie), więc blur nie wystarczy.
  const keyboard = useKeyboardInset()
  const hadKeyboard = useRef(false)
  useEffect(() => {
    if (hadKeyboard.current && !keyboard) setTyping(false)
    hadKeyboard.current = keyboard > 0
  }, [keyboard])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dismiss])

  if (!card || !cardMap) return null

  const change = (patch: Partial<EditableCardFields>) => updateCard(doc, cardId, patch)

  const close = () => {
    const blank =
      fragmentLines(contentOf(cardMap)).length === 0 &&
      (card.variantOf !== undefined || (!card.date && !card.time)) &&
      !card.location?.name &&
      !card.status
    if (blank) cardsOf(doc).delete(cardId)
    onClose()
  }

  closeRef.current = close

  // Kosz i pomysły od razu, bez pytania — pasek „cofnij” odwraca zmianę.
  const remove = (label = 'karta w koszu') => {
    withUndo(doc, label, () => trashCard(doc, cardId))
    onClose()
  }

  const toIdeas = () => withUndo(doc, 'karta w pomysłach', () => moveToIdeas(doc, cardId))

  const onMap = hasCoords(card)
  const style = TYPE_STYLE[card.type]
  const TypeIcon = style.icon
  const idea = !card.date && card.variantOf === undefined
  return (
    <SheetPortal>
      {!wide && (
        <button
          ref={backdrop}
          type="button"
          tabIndex={-1}
          aria-label="zamknij kartę"
          onClick={dismiss}
          className="fixed inset-0 z-(--z-sheet) bg-bg/50"
        />
      )}
      <div
        ref={sheet}
        role="dialog"
        aria-modal={!wide}
        aria-label="karta"
        className={cx(
          'fixed z-(--z-sheet) flex flex-col bg-bg',
          wide
            ? cx('inset-y-0 right-0 border-l border-line', closing ? 'panel-out' : 'panel-in')
            : cx(
                // Pod arkuszem ten sam kolor: opór przy pociągnięciu w górę nie odsłania tła.
                'inset-x-0 bottom-0 rounded-t-island border-t border-line after:absolute after:inset-x-0 after:top-full after:h-24 after:bg-bg',
                tall ? 'h-dvh' : 'h-[60dvh]',
              ),
        )}
        style={wide ? { width: CARD_PANEL_WIDTH } : undefined}
      >
        {/* Z mapą pasek leży na niej, mapa sięga krawędzi arkusza. */}
        <div className={cx(onMap ? 'absolute inset-x-0 top-0 z-10' : 'relative shrink-0')}>
          {/* Winieta od góry: tytuł i ikony czytelne na jasnych i ruchliwych kafelkach. */}
          {onMap && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-24 rounded-t-island bg-linear-to-b from-bg via-bg/70 to-transparent"
            />
          )}
          {!wide && (
            <div
              {...grip}
              aria-hidden="true"
              // Uchwyt leży na pasku (wąski, żeby nie zasłaniał tytułu): pasek jest pod samą górą.
              className="absolute top-0 left-1/2 z-10 flex h-6 w-24 -translate-x-1/2 touch-none items-center justify-center"
            >
              {/* Na mapie jaśniejszy, inaczej ginie w ciemnych kafelkach. */}
              <span
                className={cx('h-1 w-10 rounded-full', onMap ? 'bg-muted shadow-float' : 'bg-line')}
              />
            </div>
          )}
          <div
            {...grip}
            className={cx(
              'relative flex shrink-0 items-center gap-1 px-1 pt-1.5 pb-1',
              !wide && 'touch-none',
            )}
          >
            {/* Na telefonie arkusz zamyka przeciągnięcie w dół i dotknięcie obok. */}
            {wide && (
              <button
                type="button"
                onClick={dismiss}
                aria-label="zamknij kartę"
                className="press island flex size-11 items-center justify-center text-muted hover:text-accent"
              >
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            )}
            {/* Ikona typu przed tytułem: dotknięcie rozwija wybór typu pod treścią. */}
            <button
              type="button"
              onClick={() => {
                setEditMode(true)
                setTypesOpen((v) => !editMode || !v)
              }}
              aria-expanded={showTypes}
              aria-label={`typ: ${CARD_TYPE_LABELS[card.type]}, zmień`}
              title={CARD_TYPE_LABELS[card.type]}
              className={cx(
                // Mała, na tle arkusza; obszar dotyku 44 × 44 daje .hit.
                'press hit ml-2 flex size-7 shrink-0 items-center justify-center rounded-small bg-bg',
                style.text,
              )}
            >
              <TypeIcon className="size-4" aria-hidden="true" />
            </button>
            {/* Tytuł to pierwsza linia treści: dotknięcie włącza edycję i przenosi do niej. */}
            <button
              type="button"
              onClick={() => {
                setEditMode(true)
                requestAnimationFrame(() => editor?.commands.focus('start'))
              }}
              className="min-h-11 min-w-0 flex-1 truncate px-1 text-left font-bold"
            >
              {card.title || (isNew ? 'nowa karta' : '')}
            </button>
            <button
              type="button"
              onClick={() => change({ pinned: !card.pinned })}
              aria-pressed={card.pinned}
              aria-label={card.pinned ? 'odepnij' : 'przypnij'}
              title={card.pinned ? 'odepnij' : 'przypnij'}
              className={cx(
                'press flex size-11 items-center justify-center transition-colors hover:text-accent',
                card.pinned ? 'text-accent' : 'text-muted',
              )}
            >
              <Pin className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (editMode) {
                  editor?.commands.blur()
                  setTyping(false)
                  setTypesOpen(false)
                }
                setEditMode(!editMode)
              }}
              aria-pressed={editMode}
              aria-label={editMode ? 'zakończ edycję' : 'edytuj kartę'}
              title={editMode ? 'zakończ edycję' : 'edytuj kartę'}
              className={cx(
                'press flex size-11 items-center justify-center rounded-island transition-colors hover:text-accent',
                editMode ? 'bg-active text-accent' : 'text-muted',
              )}
            >
              {editMode ? (
                <Check className="size-5" aria-hidden="true" />
              ) : (
                <Pencil className="size-5" aria-hidden="true" />
              )}
            </button>
            {/* Kosz zawsze ostatni: inne przyciski mogą znikać, a ten nie zmienia miejsca. */}
            <button
              type="button"
              onClick={() => remove()}
              aria-label="do kosza"
              title="do kosza"
              className="press flex size-11 items-center justify-center text-muted hover:text-red"
            >
              <Trash2 className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          onFocusCapture={(e) => editMode && opensKeyboard(e.target) && setTyping(true)}
          onClickCapture={(e) => editMode && opensKeyboard(e.target) && setTyping(true)}
          onBlurCapture={(e) => {
            if (!e.relatedTarget || !opensKeyboard(e.relatedTarget)) setTyping(false)
          }}
          className="flex flex-1 flex-col gap-2 overflow-y-auto overscroll-y-contain px-1 pb-[calc(96px+var(--sheet-hidden,0px))] [&>*]:shrink-0"
        >
          {/* Podgląd: dzień i godzina na mapie; karta bez miejsca ma je w zwykłym wierszu. */}
          <PlaceHeader card={card} facts={editMode ? undefined : <FactsLine card={card} onMap />} />
          <VariantBar card={card} />
          {!editMode && !onMap && <FactsLine card={card} />}
          <div
            className={cx(
              'island relative overflow-hidden',
              card.aiDraft && 'border-dashed border-accent',
            )}
          >
            {card.aiDraft && (
              <div className="flex flex-wrap items-center gap-2 border-b border-dashed border-accent px-4 py-2 text-xs">
                <span className="flex-1 text-accent">
                  ● szkic z AI — sprawdź dane z dokumentu
                  {card.aiSource && (
                    <span className="text-subtle"> · {sourceLabel(card.aiSource)}</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => remove('szkic odrzucony')}
                  className="min-h-11 rounded-small border border-line px-3 text-muted"
                >
                  odrzuć
                </button>
                <button
                  type="button"
                  onClick={() => change({ aiDraft: undefined })}
                  className="min-h-11 rounded-small bg-accent px-3 font-bold text-on-accent"
                >
                  zatwierdź
                </button>
              </div>
            )}
            {/* Tytuł stoi w pasku u góry; w edytorze widać go dopiero przy pisaniu. */}
            <div className={cx('min-w-0', card.title && 'hide-title')}>
              {/* Panel zostaje przy zmianie karty, żeby nie grał animacji; edytor i pola są per karta. */}
              <CardEditor
                key={cardId}
                cardId={cardId}
                fragment={contentOf(cardMap)}
                autoFocus={isNew}
                editable={editMode}
                onEditor={setEditor}
              />
            </div>
            {card.linkPreview && <LinkPreviewBlock preview={card.linkPreview} />}
          </div>
          <CardChips card={card} onStatus={(status) => change({ status })} />

          {showTypes && (
            <div
              className="fade-in -mx-1 flex gap-1 overflow-x-auto px-1"
              role="group"
              aria-label="typ"
            >
              {CARD_TYPES.map((t) => {
                const { icon: Icon, chip } = TYPE_STYLE[t]
                const active = card.type === t
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      change({ type: t })
                      if (!isNew) setTypesOpen(false)
                    }}
                    className={cx(
                      'press flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm transition-colors',
                      active
                        ? cx('border-transparent font-bold', chip)
                        : 'border-line bg-panel text-muted',
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {CARD_TYPE_LABELS[t]}
                  </button>
                )
              })}
            </div>
          )}

          <CardSections
            key={cardId}
            card={card}
            onChange={change}
            editable={editMode}
            addons={<AddVariantChip card={card} />}
          >
            <BookingSection card={card} />
            <DuplicateSection card={card} />
          </CardSections>
          {editMode && <SaveAsTemplate card={card} editor={editor} />}
        </div>

        <div
          ref={foot}
          className="absolute inset-x-2 bottom-[max(8px,env(safe-area-inset-bottom))] empty:hidden"
        >
          {!typing && (
            <div className="island shadow-float fade-in flex items-center gap-1 rounded-full p-1">
              {card.variantOf === undefined &&
                (idea ? (
                  <span className="flex min-h-11 items-center gap-2 rounded-full bg-active px-4 text-sm text-accent">
                    <Lightbulb className="size-4" aria-hidden="true" />w pomysłach
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={toIdeas}
                    className="press flex min-h-11 items-center gap-2 rounded-full px-4 text-sm text-muted hover:text-accent"
                  >
                    <Lightbulb className="size-4" aria-hidden="true" />
                    do pomysłów
                  </button>
                ))}
              <button
                type="button"
                onClick={dismiss}
                className="press flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-full bg-accent px-4 text-sm font-bold text-on-accent"
              >
                <span className="truncate">
                  {card.date
                    ? `gotowe · ${formatShortDate(card.date)}${card.time ? `, ${card.time}` : ''}`
                    : 'gotowe'}
                </span>
              </button>
            </div>
          )}
        </div>

        {editor && <FormatToolbar editor={editor} />}
      </div>
    </SheetPortal>
  )
}

/**
 * Arkusz w portalu do body: wrapper widoku tworzy kontekst warstw, w którym przegrywał z dolnym
 * menu (zasłaniało pasek formatowania). Z ukrytego widoku (<Activity>) chowa się sam.
 */
function SheetPortal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useHideWhenInactive(ref)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return createPortal(<div ref={ref}>{children}</div>, document.body)
}

/** „Zapisz jako szablon”: treść karty jako Markdown + typ i część pól (bez dat i miejsca). */
function SaveAsTemplate({ card, editor }: { card: CardSnapshot; editor: Editor | null }) {
  const { addTemplate } = useTrip()
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  if (!editor) return null

  const save = async () => {
    const name = await askText({
      title: 'zapisz jako szablon',
      label: 'nazwa szablonu',
      value: card.title || 'szablon',
    })
    if (!name) return
    setState('saving')
    const res = await fetch('/api/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        type: card.type,
        markdown: editor.getMarkdown(),
        defaultFields: {
          ...(card.remindMin && { remindMin: card.remindMin }),
          ...(card.durationMin && { durationMin: card.durationMin }),
          ...(card.status && { status: card.status }),
        },
      }),
    }).catch(() => null)
    setState(res?.ok ? 'saved' : 'error')
    // Bez router.refresh: przy otwartej karcie (?card=) psuje późniejsze zmiany adresu przez history API.
    if (res?.ok) addTemplate(await res.json())
  }

  return (
    <button
      type="button"
      onClick={save}
      disabled={state === 'saving'}
      className="mt-2 min-h-11 self-start px-3 text-xs text-subtle hover:text-accent"
    >
      {state === 'saved'
        ? '• zapisano jako szablon'
        : state === 'error'
          ? '● nie udało się zapisać szablonu'
          : 'zapisz jako szablon ›'}
    </button>
  )
}

/**
 * Druga karta o tym samym tytule albo miejscu: scalenie dokłada jej treść, puste pola i pliki, a ją
 * samą wyrzuca do kosza. Odwracalne, więc od razu i z „cofnij” — bez okna potwierdzenia.
 */
function DuplicateSection({ card }: { card: CardSnapshot }) {
  const { doc } = useTrip()
  const cards = useCards()
  const twin = duplicateOf(card, cards)
  if (!twin) return null
  const when = twin.date ? formatShortDate(twin.date) : 'pomysł'
  return (
    <Section label="duplikat">
      <p className="text-xs text-muted">
        {twin.title || 'bez tytułu'} · {when}
      </p>
      <button
        type="button"
        onClick={() =>
          withUndo(doc, 'karty scalone', () => {
            mergeCards(doc, card.id, twin.id)
          })
        }
        className="press self-start rounded-small border border-accent px-2 py-1 text-xs font-bold text-accent"
      >
        scal w tę kartę ›
      </button>
      <p className="text-2xs text-subtle">
        treść, miejsce, godziny i pliki trafią tutaj; druga karta pójdzie do kosza
      </p>
    </Section>
  )
}

/**
 * Rezerwacja karty: czy trzeba bilet, gdzie go kupić i do kiedy. Sprawdza to AI razem z godzinami
 * otwarcia; „zarezerwowane” zdejmuje się tu samym statusem karty, więc tu jest tylko droga do kasy.
 */
function BookingSection({ card }: { card: CardSnapshot }) {
  const place = card.location?.name ?? card.title
  const booking = card.booking
  if (!booking) return null
  const todo = bookingTodo(card, todayLocal())
  const host = booking.url ? new URL(booking.url).host.replace(/^www\./, '') : undefined
  return (
    <Section label="rezerwacja">
      {booking.required ? (
        <p className={cx('text-sm', todo?.late && 'text-red')}>
          {todo ? todo.label : 'zarezerwowane'}
          {todo?.late && ' — termin minął'}
        </p>
      ) : (
        <p className="text-sm text-muted">bilet niepotrzebny</p>
      )}
      {booking.note && <p className="text-xs text-muted">{booking.note}</p>}
      {booking.url && (
        <a
          href={booking.url}
          target="_blank"
          rel="noreferrer"
          className="press self-start rounded-small border border-accent px-2 py-1 text-xs font-bold text-accent"
        >
          bilety na {host} ›
        </a>
      )}
      <p className="text-2xs text-subtle">
        sprawdzone {formatShortDate(booking.checkedAt.slice(0, 10))}
      </p>
      {bookingStale(booking) && (
        <button
          type="button"
          onClick={() => askChat(`sprawdź godziny otwarcia i bilety: ${place}`)}
          className="press self-start rounded-small border border-amber px-2 py-1 text-xs font-bold text-amber"
        >
          sprawdzone dawno — sprawdź ponownie ›
        </button>
      )}
    </Section>
  )
}
