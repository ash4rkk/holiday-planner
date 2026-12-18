import type Anthropic from '@anthropic-ai/sdk'

// Narzędzia czatu AI. Osobno od trasy, żeby dały się sprawdzić testem: tryb strict psuje się cicho
// (400 na każde pytanie), gdy narzędzia razem przekroczą limit pól z unią typów albo gdy jakieś pole
// wypadnie z `required`.

export const READ_ATTACHMENT: Anthropic.Beta.BetaTool = {
  name: 'read_attachment',
  description:
    'Odczytuje załącznik wyjazdu (bilet, rezerwację, paragon — PDF albo zdjęcie) po identyfikatorze z opisu wyjazdu (att:…). Użyj, gdy pytanie dotyczy szczegółów pliku.',
  input_schema: {
    type: 'object',
    properties: { id: { type: 'string', description: 'identyfikator pliku bez prefiksu att:' } },
    required: ['id'],
    additionalProperties: false,
  },
  strict: true,
  eager_input_streaming: true,
}
export const nullable = (type: 'string' | 'number', description: string) => ({
  type: [type, 'null'],
  description,
})
export const PROPOSE_CARDS: Anthropic.Beta.BetaTool = {
  name: 'propose_cards',
  description:
    'Proponuje nowe karty: każde polecane miejsce lub pomysł. Pokazują się przy odpowiedzi w czacie, a osoba wybiera, czy dodać je do pomysłów albo do planu. Najwyżej 8 kart.',
  input_schema: {
    type: 'object',
    properties: {
      cards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['stay', 'sight', 'food', 'transport', 'note'] },
            title: { type: 'string', description: 'krótki tytuł karty' },
            date: nullable('string', 'YYYY-MM-DD'),
            time: nullable('string', 'HH:MM, czas lokalny miejsca'),
            end_time: nullable(
              'string',
              'transport: HH:MM przyjazdu, czas lokalny celu; inne typy — null',
            ),
            end_date: {
              type: 'string',
              description:
                'YYYY-MM-DD: nocleg — dzień wymeldowania, nocny przejazd — dzień przyjazdu; inaczej pusty tekst',
            },
            duration_min: nullable('number', 'czas trwania w minutach'),
            place: nullable(
              'string',
              'nazwa miejsca z miastem; transport — stacja lub lotnisko odjazdu',
            ),
            destination: nullable(
              'string',
              'transport: stacja lub lotnisko przyjazdu z miastem; inne typy — null',
            ),
            address: nullable('string', 'pełny adres: ulica i numer, kod, miasto'),
            amount: nullable('number', 'jedna główna kwota karty; przy widełkach dolna granica'),
            amount_max: nullable('number', 'górna granica widełek, gdy cena jest orientacyjna'),
            currency: nullable('string', 'kod ISO, np. EUR'),
            // Zwykły boolean, nie nullable — propose_cards ma 15 z 16 pól z unią (limit strict).
            per_person: {
              type: 'boolean',
              description:
                'true = kwota na osobę (bilety wstępu, rejsy, przejazdy, restauracje), false = za całość (nocleg, wynajem auta, taksówka, parking) albo brak kwoty',
            },
            description: nullable('string', '1–2 zdania o miejscu: czym jest i dlaczego warto'),
            notes: nullable(
              'string',
              'praktyczne uwagi: wejście, kolejki, godziny, ubiór — bez powtarzania opisu',
            ),
            tickets_url: nullable('string', 'oficjalna strona kupna biletów lub rezerwacji'),
            needs_booking: {
              type: ['boolean', 'null'],
              description: 'trzeba kupić bilet lub zarezerwować',
            },
            booking_by: {
              type: 'string',
              description:
                'YYYY-MM-DD: do kiedy kupić bilet lub zarezerwować, gdy strona podaje termin; inaczej pusty tekst',
            },
            variant_of: nullable(
              'string',
              'id istniejącej karty, której ta propozycja jest zamiennikiem (np. plan B na deszcz); inaczej null',
            ),
          },
          required: [
            'type',
            'title',
            'date',
            'time',
            'end_time',
            'end_date',
            'duration_min',
            'place',
            'destination',
            'address',
            'amount',
            'amount_max',
            'currency',
            'per_person',
            'description',
            'notes',
            'tickets_url',
            'needs_booking',
            'booking_by',
            'variant_of',
          ],
          additionalProperties: false,
        },
      },
    },
    required: ['cards'],
    additionalProperties: false,
  },
  strict: true,
  eager_input_streaming: true,
}
/** Kwota wskazana w `replace_amount` (stara albo nowa). */
const AMOUNT_OBJECT = {
  type: 'object',
  properties: {
    value: { type: 'number', description: 'kwota; przy widełkach dolna granica' },
    max: nullable('number', 'górna granica widełek'),
    currency: { type: 'string', description: 'kod ISO, np. EUR' },
    per_person: { type: 'boolean', description: 'kwota na osobę (/os)' },
  },
  required: ['value', 'max', 'currency', 'per_person'],
  additionalProperties: false,
}

export const PROPOSE_CHANGES: Anthropic.Beta.BetaTool = {
  name: 'propose_changes',
  description:
    'Proponuje zmiany w istniejących kartach (dzień, godzina, czas, koniec, przyjazd i cel transportu, status, miejsce, tytuł, linie treści, kwota, rezerwacja, typ, przypięcie, pominięcie, do pomysłów). Osoba widzi „było → będzie” i sama zatwierdza każdą zmianę. Pola bez zmiany: null. Kart nie usuwa. Najwyżej 8 zmian.',
  input_schema: {
    type: 'object',
    properties: {
      changes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            card_id: { type: 'string', description: 'identyfikator karty z opisu wyjazdu' },
            reason: { type: 'string', description: 'krótko: dlaczego ta zmiana' },
            date: nullable('string', 'nowy dzień YYYY-MM-DD'),
            time: nullable(
              'string',
              'nowa godzina HH:MM, czas lokalny miejsca; "" = usuń godzinę; transport bez end_time: przyjazd przesuwa się o tyle samo',
            ),
            duration_min: nullable('number', 'nowy czas trwania w minutach; 0 = usuń'),
            end_date: nullable(
              'string',
              'koniec YYYY-MM-DD: wymeldowanie z noclegu, przyjazd innego dnia',
            ),
            end_time: nullable(
              'string',
              'transport: nowa godzina przyjazdu HH:MM, czas lokalny celu',
            ),
            destination: nullable('string', 'transport: nowy cel — stacja lub lotnisko z miastem'),
            // anyOf, nie type: ['string', 'null'] + enum — tryb strict odrzuca wtedy cały schemat (400).
            status: {
              anyOf: [{ type: 'string', enum: ['missing', 'booked', 'none'] }, { type: 'null' }],
              description:
                'missing = do rezerwacji, booked = zarezerwowane, none = bez statusu, null = bez zmiany',
            },
            place: nullable('string', 'nowa nazwa miejsca z miastem'),
            address: nullable('string', 'nowy pełny adres'),
            title: nullable('string', 'nowy tytuł karty (pierwsza linia treści), bez kwoty'),
            replace_line: {
              anyOf: [
                {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { old: { type: 'string' }, new: { type: 'string' } },
                    required: ['old', 'new'],
                    additionalProperties: false,
                  },
                },
                { type: 'null' },
              ],
              description:
                'podmiana linii treści: old = cała istniejąca linia słowo w słowo, new = nowa linia ("" = usuń linię); linii z kwotą /+ nie ruszaj — kwota tylko przez replace_amount',
            },
            append_text: nullable('string', 'dopisek na końcu treści karty (bez kwoty /+)'),
            amount: nullable(
              'number',
              'kwota do dopisania, gdy karta jeszcze żadnej nie ma; przy widełkach dolna granica',
            ),
            amount_max: nullable('number', 'górna granica widełek kwoty'),
            currency: nullable('string', 'waluta kwoty, kod ISO (brak = PLN)'),
            per_person: {
              type: ['boolean', 'null'],
              description:
                'kwota z amount na osobę (bilety wstępu, rejsy, przejazdy, restauracje); false/null = za całość (nocleg, wynajem auta, taksówka, parking)',
            },
            replace_amount: {
              anyOf: [
                {
                  type: 'object',
                  properties: { old: AMOUNT_OBJECT, new: AMOUNT_OBJECT },
                  required: ['old', 'new'],
                  additionalProperties: false,
                },
                { type: 'null' },
              ],
              description:
                'zmiana kwoty, którą karta już ma: old = dokładnie ta kwota z opisu karty (wartość, waluta, na osobę), new = nowa',
            },
            needs_booking: {
              type: ['boolean', 'null'],
              description:
                'true = trzeba kupić bilet lub zarezerwować, false = nie trzeba; null = bez zmiany (link czy termin dla rezerwacji, którą karta już ma, działa i bez tego)',
            },
            tickets_url: nullable('string', 'oficjalna strona kupna biletów lub rezerwacji'),
            booking_by: nullable('string', 'do kiedy kupić lub zarezerwować, YYYY-MM-DD'),
            booking_note: nullable('string', 'jedno zdanie o rezerwacji (np. „bagaż osobno”)'),
            type: {
              anyOf: [
                { type: 'string', enum: ['stay', 'sight', 'food', 'transport', 'note'] },
                { type: 'null' },
              ],
              description: 'nowy typ karty; z transportu na inny znika przyjazd i cel',
            },
            pinned: {
              type: ['boolean', 'null'],
              description: 'true = przypnij kartę, false = odepnij',
            },
            to_ideas: {
              type: ['boolean', 'null'],
              description: 'true = zdejmij kartę z dnia i odłóż do pomysłów (bez daty i godziny)',
            },
            skip: {
              type: ['boolean', 'null'],
              description:
                'true = pomiń kartę w planie (zostaje w dniu, przekreślona), false = przywróć pominiętą',
            },
          },
          required: [
            'card_id',
            'reason',
            'date',
            'time',
            'duration_min',
            'end_date',
            'end_time',
            'destination',
            'status',
            'place',
            'address',
            'title',
            'replace_line',
            'append_text',
            'amount',
            'amount_max',
            'currency',
            'per_person',
            'replace_amount',
            'needs_booking',
            'tickets_url',
            'booking_by',
            'booking_note',
            'type',
            'pinned',
            'to_ideas',
            'skip',
          ],
          additionalProperties: false,
        },
      },
    },
    required: ['changes'],
    additionalProperties: false,
  },
  // Bez strict: API dopuszcza najwyżej 16 pól z unią typów (nullable/anyOf) we wszystkich narzędziach
  // strict razem — propose_cards ma ich 15 (zapas: 1, dlatego jego nowe pola to zwykły tekst, pusty
  // = brak), a to narzędzie ma ich ponad 20 — każde pytanie kończyłoby się 400.
  // normalizeChanges i tak sprawdza każde pole.
}

/**
 * Godziny otwarcia jako tekst na każdy dzień tygodnia: schemat bez unii typów, więc nie zjada
 * limitu pól `nullable` w trybie strict, a `parseOpening` i tak sprawdza każdy przedział.
 */
export const PROPOSE_PLACE_CHECK: Anthropic.Beta.BetaTool = {
  name: 'propose_place_check',
  description:
    'Zapisuje na kartach to, co sprawdzone na oficjalnej stronie obiektu: godziny otwarcia oraz czy trzeba bilet lub rezerwację (z adresem sprzedaży i terminem). Osoba to zatwierdza, a aplikacja sama ostrzega potem, gdy godzina karty nie gra z otwarciem, i pilnuje rezerwacji. Najwyżej 8 kart.',
  input_schema: {
    type: 'object',
    properties: {
      cards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            card_id: { type: 'string', description: 'identyfikator karty z opisu wyjazdu' },
            week: {
              type: 'array',
              items: { type: 'string' },
              description:
                'siedem wpisów od poniedziałku: „10:00-18:00”, „10:00-13:00,14:00-18:00”, „24h” albo pusty tekst, gdy zamknięte',
            },
            exceptions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  date: { type: 'string', description: 'YYYY-MM-DD' },
                  hours: { type: 'string', description: 'jak w week; pusty tekst = zamknięte' },
                },
                required: ['date', 'hours'],
                additionalProperties: false,
              },
              description:
                'godziny świąteczne i inne wyjątki w datach wyjazdu; pusta tablica, gdy brak',
            },
            note: {
              type: 'string',
              description:
                'jedno zdanie, gdy godziny są warunkowe (np. ostatnie wejście); inaczej pusty tekst',
            },
            source: { type: 'string', description: 'adres oficjalnej strony z godzinami' },
            needs_booking: {
              type: 'boolean',
              description:
                'czy trzeba kupić bilet albo zarezerwować wcześniej (false = wchodzi się bez tego)',
            },
            tickets_url: {
              type: 'string',
              description:
                'oficjalna strona sprzedaży biletów albo rezerwacji; pusty tekst, gdy nie ma albo niepotrzebna',
            },
            booking_by: {
              type: 'string',
              description:
                'do kiedy trzeba kupić albo zarezerwować (YYYY-MM-DD); pusty tekst, gdy bez terminu',
            },
            booking_note: {
              type: 'string',
              description:
                'jedno zdanie o rezerwacji (bilet na konkretną godzinę, taniej dla obywateli UE, limit miejsc); inaczej pusty tekst',
            },
          },
          required: [
            'card_id',
            'week',
            'exceptions',
            'note',
            'source',
            'needs_booking',
            'tickets_url',
            'booking_by',
            'booking_note',
          ],
          additionalProperties: false,
        },
      },
    },
    required: ['cards'],
    additionalProperties: false,
  },
  strict: true,
}

export const WEB_SEARCH: Anthropic.Beta.BetaWebSearchTool20260209 = {
  type: 'web_search_20260209',
  name: 'web_search',
  // Godziny otwarcia sprawdzamy na stronach obiektów — przy „sprawdź godziny” jedno zapytanie
  // na kartę to za mało; limit kosztu pilnuje i tak budżet miesięczny.
  max_uses: 8,
}
/** Wszystkie narzędzia czatu w kolejności, w jakiej dostaje je model. */
export const CHAT_TOOLS = [
  WEB_SEARCH,
  READ_ATTACHMENT,
  PROPOSE_CARDS,
  PROPOSE_CHANGES,
  PROPOSE_PLACE_CHECK,
] as const
