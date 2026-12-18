import {
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import type { AiKind, AiSource } from '../ai-cost'
import type { DemoWeatherDay } from '../demo-weather'
import type { CardChange, CardProposal, ProposalDecision } from '../proposals'

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
})

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  // kolor kursora na tablicy
  color: text('color').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const trips = pgTable('trips', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  startDate: date('start_date'),
  endDate: date('end_date'),
  // główna waluta wyjazdu pierwsza, np. ['EUR', 'CHF']
  currencies: text('currencies').array().notNull().default([]),
  archived: boolean('archived').notNull().default(false),
  // Kraj wyjazdu (ISO 3166-1 alfa-2, np. 'PT') — flaga przy nazwie na liście wyjazdów.
  country: text('country'),
  // Godziny kart są lokalne dla miejsca wyjazdu; strefa potrzebna do przypomnień push.
  timezone: text('timezone').notNull().default('Europe/Warsaw'),
  // Jak się poruszacie: domyślny sposób dojazdu między kartami i zapas w minutach.
  travelMode: text('travel_mode')
    .$type<'transit' | 'walk' | 'drive'>()
    .notNull()
    .default('transit'),
  travelBufferMin: integer('travel_buffer_min').notNull().default(10),
  // Podróżni: kwoty „na osobę” (`/+20 EUR/os`) liczą się w sumach razy tyle (ADR 0001).
  travelers: integer('travelers').notNull().default(2),
  // Tylko przykładowy wyjazd (`pnpm db:sample`): pogoda na pokaz zamiast Open-Meteo.
  demoWeather: jsonb('demo_weather').$type<DemoWeatherDay[]>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Trwały stan dokumentu Yjs wyjazdu (zapisuje serwer sync). */
export const tripDocs = pgTable('trip_docs', {
  tripId: uuid('trip_id')
    .primaryKey()
    .references(() => trips.id, { onDelete: 'cascade' }),
  state: bytea('state').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Skrzynka miejsc: udostępnione z Google Maps, czekają na rozdzielenie na karty. */
export const inboxItems = pgTable(
  'inbox_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    address: text('address'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    mapsUrl: text('maps_url'),
    note: text('note'),
    // Typ karty wybrany przy udostępnianiu („jedzenie”); brak = atrakcja.
    cardType: text('card_type'),
    // Klucz z kolejki offline klienta: ponowne wysłanie tego samego udostępnienia nie dubluje wpisu.
    clientKey: text('client_key').unique(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Ustawiane, gdy z miejsca powstała karta (albo zostało odrzucone).
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [index('inbox_items_trip_idx').on(t.tripId, t.usedAt)],
)

/** Pliki wyjazdu (bilety, rezerwacje, paragony) na dysku serwera; metadane widzi też dokument Yjs. */
export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    // Ścieżka względem UPLOAD_DIR: <tripId>/<id>
    path: text('path').notNull(),
    sha256: text('sha256').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('attachments_trip_sha_idx').on(t.tripId, t.sha256)],
)

/** Szablony kart, np. „Lot” z polami na numer i terminal. Treść w Markdown. */
export const cardTemplates = pgTable('card_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  markdown: text('markdown').notNull(),
  // Pola karty ustawiane przy tworzeniu, np. { "remindMin": 180, "status": "booked" }
  defaultFields: jsonb('default_fields').$type<Record<string, unknown>>().notNull().default({}),
  sortOrder: integer('sort_order').notNull().default(100),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Cache kursów NBP (tabela A): ile PLN za 1 jednostkę waluty w dniu publikacji. */
export const fxRates = pgTable(
  'fx_rates',
  {
    currency: text('currency').notNull(),
    date: date('date').notNull(),
    ratePln: real('rate_pln').notNull(),
  },
  (t) => [primaryKey({ columns: [t.currency, t.date] })],
)

/** Subskrypcje Web Push (jedna na przeglądarkę/telefon). */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  // Powiadomienia o zmianach drugiej osoby (przypomnienia z kart przychodzą zawsze).
  notifyChanges: boolean('notify_changes').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Przypomnienia z kart (data + godzina − wyprzedzenie); wylicza je serwer sync przy zmianie dokumentu. */
export const reminders = pgTable(
  'reminders',
  {
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    cardId: text('card_id').notNull(),
    fireAt: timestamp('fire_at', { withTimezone: true }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.tripId, t.cardId, t.fireAt] }),
    index('reminders_due_idx').on(t.sentAt, t.fireAt),
  ],
)

/**
 * Czat AI wyjazdu: jedna rozmowa na wyjazd (obie osoby widzą tę samą). `content` to bloki dokładnie
 * tak, jak idą do API (bez bloków rozumowania z zakończonych tur), `text` — to, co widać w panelu.
 */
/** Rozmowa z czatem AI w wyjeździe; historia rozmów jest wspólna dla obu osób. */
export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    // Pierwsze pytanie skrócone do jednej linii.
    title: text('title').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // Ostatnia wiadomość: lista od najświeższej, czat otwiera się na ostatnio używanej.
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ai_conversations_trip_idx').on(t.tripId, t.updatedAt)],
)

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tripId: uuid('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    // Pusta tylko w wierszach sprzed historii rozmów (migracja 0021 przypisała wszystkie).
    conversationId: uuid('conversation_id').references(() => aiConversations.id, {
      onDelete: 'cascade',
    }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    content: jsonb('content').$type<unknown[]>().notNull(),
    text: text('text').notNull(),
    // Źródła z wyszukiwania w sieci (tytuł, adres) pod odpowiedzią.
    sources: jsonb('sources').$type<{ title: string; url: string }[]>().notNull().default([]),
    // Karty zaproponowane w odpowiedzi; wracają po ponownym otwarciu czatu.
    proposals: jsonb('proposals').$type<CardProposal[]>().notNull().default([]),
    // Zmiany istniejących kart zaproponowane w tej odpowiedzi (stosuje je dopiero osoba).
    changes: jsonb('changes').$type<CardChange[]>().notNull().default([]),
    // Decyzje osób przy propozycjach i zmianach (`p0` = karta 0, `c1` = zmiana 1), wspólne dla obu.
    decisions: jsonb('decisions').$type<Record<string, ProposalDecision>>().notNull().default({}),
    // Czym przyszła odpowiedź: API albo lokalny Claude (znaczek w czacie).
    source: text('source').$type<AiSource>().notNull().default('api'),
    // Dawna „nowa rozmowa” (przed historią rozmów); już nieużywane, rozmowy są w `ai_conversations`.
    archived: boolean('archived').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ai_messages_trip_idx').on(t.tripId, t.archived, t.createdAt),
    index('ai_messages_conversation_idx').on(t.conversationId, t.createdAt),
  ],
)

/** Koszt każdego wywołania AI (czat, import, nazwa miejsca) — do limitu miesięcznego. */
export const aiUsage = pgTable('ai_usage', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  kind: text('kind').$type<AiKind>().notNull(),
  model: text('model').notNull(),
  inputTokens: integer('input_tokens').notNull(),
  outputTokens: integer('output_tokens').notNull(),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  webSearches: integer('web_searches').notNull().default(0),
  costPln: real('cost_pln').notNull(),
  // `local` — lokalny Claude (subskrypcja, koszt 0); limit miesięczny liczy tylko `api`.
  source: text('source').$type<AiSource>().notNull().default('api'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Zapytania do Google Routes w miesiącu (YYYY-MM) — twardy limit kosztu; czasów przejazdu tu nie ma. */
export const routesUsage = pgTable('routes_usage', {
  month: text('month').primaryKey(),
  requests: integer('requests').notNull().default(0),
})

/**
 * Zapytania o szczegóły miejsca w Google Places (współrzędne) w miesiącu (YYYY-MM) — twardy limit,
 * żeby zostać w darmowej puli. Wyszukiwanie samego ID miejsca jest darmowe i go nie liczymy.
 */
export const placesUsage = pgTable('places_usage', {
  month: text('month').primaryKey(),
  requests: integer('requests').notNull().default(0),
})

/** Dzienny bezpiecznik zapytań do Google (wspólny dla web i workera; dzień w Europe/Warsaw). */
export const routesDaily = pgTable('routes_daily', {
  day: text('day').primaryKey(),
  requests: integer('requests').notNull().default(0),
})

/** Wysłane przypomnienia „czas wyjść”: raz na odcinek, dzień i godzinę, niezależnie od cache tras. */
export const leaveAlerts = pgTable('leave_alerts', {
  key: text('key').primaryKey(),
  alertedAt: timestamp('alerted_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Wyniki tras (czas, przesiadki, przebieg): wspólne dla obu telefonów, nie zużywają limitu drugi raz. */
export const routeCache = pgTable('route_cache', {
  key: text('key').primaryKey(),
  plan: jsonb('plan').notNull(),
  checkedAt: timestamp('checked_at', { withTimezone: true }).notNull().defaultNow(),
  // Nieużywane od leave_alerts (migracje tylko addytywne).
  alertedAt: timestamp('alerted_at', { withTimezone: true }),
})

/** Linki tylko do odczytu dla rodziny (/p/<token>): długi losowy token, można unieważnić. */
export const shareLinks = pgTable('share_links', {
  token: text('token').primaryKey(),
  tripId: uuid('trip_id')
    .notNull()
    .references(() => trips.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})

/** Wspólne ustawienia aplikacji (dla obu osób), np. domyślne przypomnienia: klucz → JSON. */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Dziennik zdarzeń do „logi i problemy” w ustawieniach: błędy i ostrzeżenia z workera, sync i API
 * oraz udane zadania w tle (np. nocna kopia). Worker usuwa wpisy starsze niż 30 dni.
 */
export const appEvents = pgTable(
  'app_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    level: text('level').$type<'error' | 'warn' | 'ok'>().notNull(),
    // skąd: push, nbp, kopia, sync, pogoda, trasy…
    source: text('source').notNull(),
    message: text('message').notNull(),
  },
  (t) => [index('app_events_at_idx').on(t.at)],
)

/** Planer urlopów: okresy urlopu (wspólne dla obu osób), od–do włącznie. */
export const leavePeriods = pgTable(
  'leave_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    note: text('note'),
    // Czyj urlop: imię profilu (USER_NAMES / DEFAULT_PROFILE); puste = wspólny dla obojga.
    person: text('person'),
    // Urlop zatwierdzony w pracy; nowy (namalowany, dodany) jest „do zatwierdzenia”.
    approved: boolean('approved').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('leave_periods_start_idx').on(t.startDate)],
)

/** Kalendarze zewnętrzne do podglądu w planerze urlopów: plik .ics albo kalendarz TimeTree. */
export const calendars = pgTable('calendars', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  source: text('source').$type<'ics' | 'timetree'>().notNull(),
  // id kalendarza w TimeTree (sync w workerze); dla .ics puste
  externalId: text('external_id'),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Wydarzenia kalendarza już rozwinięte w pojedyncze wystąpienia (powtarzające się liczymy przy
 * imporcie/sync w oknie lat), daty i godziny lokalne (Europe/Warsaw). Import zastępuje całość.
 */
export const calendarEvents = pgTable(
  'calendar_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    calendarId: uuid('calendar_id')
      .notNull()
      .references(() => calendars.id, { onDelete: 'cascade' }),
    // uid wydarzenia + data wystąpienia
    uid: text('uid').notNull(),
    title: text('title').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    startTime: text('start_time'),
    endTime: text('end_time'),
    allDay: boolean('all_day').notNull().default(true),
    // kolor etykiety z TimeTree ('#rrggbb'); puste = kolor wydarzeń z motywu
    color: text('color'),
  },
  (t) => [
    unique('calendar_events_uid_uq').on(t.calendarId, t.uid),
    index('calendar_events_range_idx').on(t.startDate, t.endDate),
  ],
)

export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type Trip = typeof trips.$inferSelect
export type NewTrip = typeof trips.$inferInsert
export type InboxItem = typeof inboxItems.$inferSelect
export type Attachment = typeof attachments.$inferSelect
export type CardTemplate = typeof cardTemplates.$inferSelect
export type AiMessage = typeof aiMessages.$inferSelect
export type AppEvent = typeof appEvents.$inferSelect
export type LeavePeriod = typeof leavePeriods.$inferSelect
export type Calendar = typeof calendars.$inferSelect
export type CalendarEvent = typeof calendarEvents.$inferSelect
