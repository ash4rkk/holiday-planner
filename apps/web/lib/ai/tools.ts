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
            amount: nullable('number', 'koszt na osobę; przy widełkach dolna granica'),
            amount_max: nullable('number', 'górna granica widełek, gdy cena jest orientacyjna'),
            currency: nullable('string', 'kod ISO, np. EUR'),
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
export const PROPOSE_CHANGES: Anthropic.Beta.BetaTool = {
  name: 'propose_changes',
  description:
    'Proponuje zmiany w istniejących kartach planu (godzina, dzień, czas trwania, status, miejsce, dopisek). Osoba widzi „było → będzie” i sama zatwierdza każdą zmianę. Pola bez zmiany: null. Najwyżej 8 zmian.',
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
            time: nullable('string', 'nowa godzina HH:MM, czas lokalny miejsca'),
            duration_min: nullable('number', 'nowy czas trwania w minutach'),
            // anyOf, nie type: ['string', 'null'] + enum — tryb strict odrzuca wtedy cały schemat (400).
            status: {
              anyOf: [{ type: 'string', enum: ['missing', 'booked', 'none'] }, { type: 'null' }],
              description:
                'missing = do rezerwacji, booked = zarezerwowane, none = bez statusu, null = bez zmiany',
            },
            place: nullable('string', 'nowa nazwa miejsca z miastem'),
            address: nullable('string', 'nowy pełny adres'),
            append_text: nullable('string', 'dopisek na końcu treści karty, np. „bilety: <link>”'),
            amount: nullable(
              'number',
              'kwota do dopisania, gdy karta jeszcze żadnej nie ma; przy widełkach dolna granica',
            ),
            amount_max: nullable('number', 'górna granica widełek kwoty'),
            currency: nullable('string', 'waluta kwoty, kod ISO (brak = PLN)'),
            to_ideas: {
              type: ['boolean', 'null'],
              description: 'true = zdejmij kartę z dnia i odłóż do pomysłów (bez daty i godziny)',
            },
            skip: {
              type: ['boolean', 'null'],
              description: 'true = pomiń kartę w planie (zostaje w dniu, przekreślona)',
            },
          },
          required: [
            'card_id',
            'reason',
            'date',
            'time',
            'duration_min',
            'status',
            'place',
            'address',
            'append_text',
            'amount',
            'amount_max',
            'currency',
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
  // = brak), z tymi 7 byłoby 22 i każde pytanie kończyłoby się 400.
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
