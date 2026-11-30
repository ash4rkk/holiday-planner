# Audyt AI w Planerze — listopad 2026

Zakres: wszystkie miejsca, w których aplikacja woła model Claude — czat wyjazdu, import dokumentów,
rozpoznawanie nazw miejsc — razem z kontekstem, narzędziami modelu, limitem kosztów, zapisem historii
i interfejsem. Czytane z gałęzi `ruch`. Bez uruchamiania wywołań na produkcji: koszty rzeczywiste
trzeba sprawdzić w `/settings/ai`.

## Podsumowanie

Całość jest zbudowana wokół jednej zasady: **model nie zmienia planu**. Każda karta i każda zmiana
przechodzi przez przycisk osoby, a jedyny wyjątek (karta-szkic z importu) jest oznaczony `aiDraft`
i czeka na „zatwierdź / popraw / odrzuć”. Klucz nie wychodzi na klienta, załączniki są sprawdzane
po `tripId`, linki od modelu przez `safeUrl`, kwoty tylko w polach (składnia `/+` wycinana z tekstu),
koszt każdego wywołania w `ai_usage` z twardym limitem miesięcznym liczonym po najgorszym przypadku.
To solidny fundament.

Najwięcej do ugrania nie w bezpieczeństwie, a w **jakości rad i w koszcie**: model planuje dzień
nie znając prawdziwych czasów dojazdu ani prognozy (aplikacja jedno i drugie ma), zadania
wielokrokowe („ułóż dzień”, „plan B”) chodzą na `effort: 'low'`, a trywialne zapytanie o nazwę
miejsca płaci cenę Opusa. `propose_changes` nie umie zdjąć daty ani pominąć karty, więc AI potrafi
tylko dostawiać i przesuwać — nigdy nie powie „na to nie ma czasu, do pomysłów”.

| # | Waga | Obszar | Rzecz |
|---|------|--------|-------|
| 1 | średnia | jakość | kontekst bez czasów dojazdu i bez prognozy — „ułóż dzień” liczy kolejność na oko |
| 2 | średnia | koszt | nazwa miejsca i import płacą cenę Opusa; brak taniego modelu do prostych zadań |
| 3 | średnia | jakość | czat na `effort: 'low'` także przy układaniu dnia i planie B |
| 4 | średnia | zakres | `propose_changes` bez „do pomysłów” i bez „pomiń” — AI nie potrafi odchudzić dnia |
| 5 | niska | koszt | limit wspólny i twardy: cisza do końca miesiąca bez ostrzeżenia zawczasu |
| 6 | niska | koszt | wyścig na limicie: importy z dwóch urządzeń i `place` w tle sprawdzają limit przed sobą |
| 7 | niska | wygoda | odpowiedź dokańcza się w tle, ale nikt o tym nie wie (push jest pod ręką) |
| 8 | niska | offline | pytania nie wchodzą do kolejki — bez zasięgu czat jest tylko do czytania |
| 9 | niska | wgląd | `/settings/ai` pokazuje jedną sumę; `ai_usage` wie więcej (rodzaj, osoba, cache) |
| 10 | niska | bezpieczeństwo | treść załącznika i wynik wyszukiwania mogą wrócić jako dopisek do karty |
| 11 | info | skalowanie | `chat-runs.ts` w pamięci procesu — przy drugiej replice web dwie odpowiedzi naraz |
| 12 | info | braki | urlopy, lista pakowania i import z wklejonego tekstu bez AI (dobre miejsca na dalej) |

---

## Co AI robi dzisiaj

Cztery wywołania, wszystkie po stronie serwera (`lib/ai/client.ts`, `server-only`, klucz tylko
w env). Model domyślnie `claude-opus-5-5`, zmiana przez `ANTHROPIC_MODEL`, po odmowie klasyfikatora
API samo ponawia na modelu zapasowym (`fallbacks: 'default'`).

| miejsce | plik | effort / `max_tokens` | co robi |
|---|---|---|---|
| czat wyjazdu | `app/api/ai/chat/route.ts` | low / 16000, do 6 rund | czyta plan, liczy, szuka w sieci, proponuje karty i zmiany |
| import dokumentu | `app/api/ai/import/route.ts` | medium / 16000 | zdjęcie albo PDF → szkic karty (wyjście ustrukturyzowane) |
| nazwa miejsca | `lib/ai/place-name.ts` | low / 1000 | polska nazwa z Map Google → nazwa oryginalna do geokodera |
| — | | | (wołane z `lib/maps-resolve.ts` i `/api/places/find`) |

Czat jest dostępny z pięciu widoków (Lista, Tablica, Mapa, Pogoda, „dziś”) jako iskierka w górnym
pasku, zawsze przez portal do `body`. Dwa pytania wysyła aplikacja sama, po dotknięciu przycisku:

- „ułóż dzień” z osi dnia na Liście (`components/list/trip-list.tsx:391`),
- „plan B?” przy dniu z deszczem (`components/weather.tsx:163`) — z godzinami deszczu i listą kart,
  które w nich wypadają; co jest pod gołym niebem, ocenia już model.

Pusty czat podpowiada pytania zależne od chwili (`lib/chat-suggestions.ts`): przed wyjazdem braki
i rezerwacje, w trakcie „co mamy dziś”, najbliższy przejazd i wolny dzień, po wyjeździe sumy.

## Co model widzi

`tripContext` z `@planer/core` (`src/trip-context.ts`) składa cały wyjazd w tekst: nagłówek z datami,
walutami, strefą i kursami NBP, potem przypięte, dni po kolei z kartami, a na końcu „Pomysły”.
Każda karta to typ, tytuł, `card:ID`, godzina, przyjazd, czas trwania, status, miejsce z adresem
i współrzędnymi, kwoty, link, warianty i lista plików jako `att:ID` — plus treść karty jako cytat.
Limit 60 tys. znaków (~15 tys. tokenów): nad nim treść kart tnie się do 3 linii, potem do tytułów,
a karta mówi modelowi, ile linii zostało pominiętych. Kontekst idzie w prompcie systemowym z
`cache_control`, więc kolejne pytania czytają go z cache.

Czego w kontekście **nie ma**: prognozy pogody, czasów dojazdu i przerw w dniu (`dayLegs`, `gaps`,
`@planer/core/routes`), biletów dnia, listy pakowania, wydarzeń z kalendarzy, urlopów, innych
wyjazdów. Dane bieżące — data, godzina w strefie wyjazdu, kto pyta — trafiają do treści pytania,
nie do promptu systemowego (inaczej cache by nie działał).

## Co model może zmienić

Nic bezpośrednio. Ma cztery narzędzia, z czego dwa tylko pokazują propozycje:

- **`propose_cards`** (do 8) — typ, tytuł, data, godzina, przyjazd, czas trwania, miejsce, cel
  transportu, adres, kwota, opis, uwagi, link do biletów, „do rezerwacji”, `variant_of`. Serwer
  normalizuje wszystko sam (`packages/core/src/proposals.ts`): zła data = pomysł bez terminu, data
  spoza wyjazdu odrzucona, kwota tylko w polu, link tylko `http(s)`, kwoty wycięte z tekstów.
  Potem każda propozycja idzie przez geokoder, żeby karta miała pinezkę. W czacie: „do planu”,
  „do pomysłów” albo „pomiń”, z „cofnij” i ostrzeżeniem „już to masz” przy duplikacie.
- **`propose_changes`** (do 8) — dzień, godzina, czas trwania, status, miejsce, adres, dopisek do
  treści. Tylko dla kart istniejących i niewyrzuconych. Osoba widzi „było → będzie” wiersz po
  wierszu i klika „zastosuj” (też z „cofnij”); zmiana zrobiona już ręcznie pokazuje się jako
  zastosowana.
- **`read_attachment`** — PDF w całości albo zdjęcie zmniejszone do 2000 px; plik musi być
  w dokumencie tego wyjazdu (`attachmentInDoc`) i w `attachments` z tym `tripId`.
- **`web_search`** — 3 zapytania na rundę, źródła (do 8) zapisane pod odpowiedzią.

Decyzje osób trzymane są w `ai_messages.decisions` (`p0`, `c1`…), wspólne dla obu osób i wracają po
ponownym otwarciu czatu. Do modelu w następnym pytaniu idzie krótki `proposalsSummary`, nie pełne
bloki — dlatego „dodaj tę drugą” działa.

Jedyne miejsce, gdzie AI tworzy coś bez pytania, to import: plik z udostępnienia lub „+” wchodzi do
kolejki w IndexedDB, po uploadzie idzie do `/api/ai/import`, a wynik staje się od razu kartą
z `aiDraft: true` i statusem „zarezerwowane”. Okienko przeglądu pokazuje świeże szkice do
zatwierdzenia, poprawienia albo odrzucenia. To rozsądny kompromis (karta z biletem ma być widoczna
od razu), ale warto pamiętać, że ta jedna ścieżka zapisuje do dokumentu bez kliknięcia.

## Czego AI nie może

- Tworzyć, kasować i zmieniać kart samo; przesuwać kart na Tablicy; dotykać ramek i strzałek.
- Zdjąć daty (przenieść do pomysłów), pominąć karty, zmienić tytułu, typu, kwoty ani godziny
  przyjazdu istniejącej karty.
- Dodać załącznika, wysłać pusha, zmienić ustawień, rezerwować czegokolwiek, otwierać stron.
- Czytać innych wyjazdów, cudzych plików, bazy ani kalendarzy; wyszukiwanie w sieci jest po stronie
  Anthropic, aplikacja nie pobiera z niego nic sama.
- Odpowiadać po wyczerpaniu limitu miesięcznego — wtedy milczy do końca miesiąca.

## Koszt i limity

`lib/ai/budget.ts` + `packages/core/src/ai-cost.ts`: cennik per model (wejście, wyjście, cache,
dłuższy prompt), wyszukiwanie 0,01 USD, nieznany model liczony po najdroższym z tabeli. Każde
wywołanie zapisuje tokeny i koszt w złotych (kurs USD z NBP, zapas 4,20). Limit domyślnie 20 zł
na miesiąc (`AI_MONTHLY_BUDGET_PLN`); zła wartość w env nie wyłącza limitu, tylko wraca do
domyślnego. Wywołanie startuje tylko wtedy, gdy w limicie mieści się jego **najgorszy** koszt
(`WORST_CASE`), a kolejna runda czatu sprawdza limit od nowa — przerwanie w połowie dopisuje
dopisek do odpowiedzi. Zużycie z przerwanych strumieni też jest księgowane.

Rozmowa jest cięta skokami po 20 wiadomości (`HISTORY_STEP`), więc do modelu idzie od 20 do 39
ostatnich — początek historii zostaje ten sam przez 10 pytań i trafia w cache. „Nowa rozmowa”
oznacza stare wiadomości jako `archived` (zostają w bazie, nie idą do modelu).

## Bezpieczeństwo i prywatność

Dobrze zrobione: wszystkie trasy `/api/ai/*` za `getCurrentUser()` i za proxy Access; `tripId`
sprawdzany przez `getTrip`; załącznik tylko z tego wyjazdu; odpowiedź modelu nigdy nie idzie do
`dangerouslySetInnerHTML` — czat ma własny mały renderer bez HTML, a treść kart idzie przez
`blocksToHtml`; `safeUrl` odrzuca `javascript:` i `data:`; `status` z modelu czytany przez
`Object.hasOwn`, więc `constructor` nie przejdzie; `variant_of` przez wzorzec; wszystkie teksty
obcięte na długości.

Do świadomości, nie do naprawy: treść załącznika i wynik wyszukiwania w sieci to dane
niezaufane, a model może je przepisać do `append_text` albo `tickets_url` w propozycji. Osoba to
zatwierdza i widzi w podglądzie, link jest tylko `http(s)` — ryzyko małe, ale dopisek w karcie może
pochodzić z PDF-a przysłanego przez kogoś obcego. Drobiazg: `DELETE /api/ai/chat` nie sprawdza,
czy wyjazd istnieje (każda zalogowana osoba może zarchiwizować rozmowę dowolnego wyjazdu — w aplikacji
dla dwóch osób bez znaczenia, ale niespójne z `GET` i `POST`).

## Niezawodność

Odpowiedź nie zależy od połączenia przeglądarki: liczy się i zapisuje w tle, zamknięcie czatu jej
nie przerywa, przerywa tylko „stop”. Jedna odpowiedź na wyjazd naraz (409 z imieniem osoby, która
pyta), wpis „zawieszony” po 10 minutach przestaje blokować. Strumień pinguje co 15 s, żeby
Cloudflare nie zerwał połączenia przy długim wyszukiwaniu. Po zerwaniu połączenia klient nie dubluje
pytania — sprawdza, czy jest już na serwerze. Błędy API mają ludzkie komunikaty (przeciążenie,
limit, brak sieci). Rozmowa jest w `localStorage` (60 ostatnich) do czytania bez zasięgu. Import
ponawia najwyżej 3 razy i pliki czekają w kolejce do powrotu sieci.

Testy: `proposals.test.ts`, `trip-context.test.ts`, `ai-cost.test.ts` pokrywają czyste funkcje
(normalizacja, kontekst, cennik). Tras API nikt nie testuje — tak jak reszta `app/api` (punkt 15
poprzedniego audytu).

---

## Sugestie

### 1. Dać modelowi czasy dojazdu i prognozę (średnia)

Dziś przy „ułóż dzień” prompt każe liczyć kolejność ze współrzędnych w nawiasach i doliczać „ok.
15 min zapasu”, a przy planie B godziny deszczu wędrują w treści pytania. Tymczasem aplikacja zna
prawdziwe czasy (`@planer/core/routes`, `choosePlan`, `dayLegs`, `/api/route/plan`, `route_cache`)
i prognozę (`/api/weather`, `forecast.ts`).

Dwie drogi, do wyboru:

- **W kontekst**: pod nagłówkiem dnia dopisać prognozę (max/min, godziny deszczu) i odcinki dnia
  z czasem i środkiem transportu. Tanio (kilkaset tokenów na dzień, wchodzi do cache), nic nie
  zmienia w pętli narzędzi, od razu poprawia każdą odpowiedź o dniu.
- **Jako narzędzie** `route_time(from, to, mode)` na współrzędnych z kart. Dokładniejsze przy
  nowych miejscach, ale każde wywołanie to runda modelu i zapytanie do Google — a te mają osobny
  dzienny limit (`routes_daily`).

Zacząłbym od kontekstu; narzędzie dopiero, gdy okaże się, że model pyta o dojazd do miejsc, których
jeszcze nie ma w planie.

### 2. Tani model do prostych zadań (średnia)

`place-name.ts` prosi o jedno zdanie („Halászbástya, Budapest”) i płaci za to cenę Opusa 5.5
(4/20 USD za mln). Haiku 5.5 to 0,1/0,5 — czterdzieści razy taniej na wejściu, a zadanie jest
dokładnie w jego klasie. Import jest pośrodku: odczyt biletu to OCR plus trochę rozumowania,
Sonnet 5.5 wystarczyłby prawdopodobnie bez straty jakości.

Propozycja: `AI_MODEL_SMALL` (domyślnie `claude-haiku-5-5`) dla `kind: 'place'` i osobny
`AI_MODEL_IMPORT`. `costUsd` już liczy po modelu z odpowiedzi, `recordUsage` zapisuje nazwę modelu,
więc zmiana jest w jednym miejscu plus `WORST_CASE` dla tych rodzajów. Przy okazji warto po
miesiącu zajrzeć w `ai_usage` po `kind` i sprawdzić, co faktycznie zjada limit.

### 3. Effort zależny od pytania (średnia)

Czat chodzi na `effort: 'low'` z komentarzem „czat nie potrzebuje głębokiego rozumowania”. To prawda
dla „co mamy dziś” i „ile wydaliśmy”, ale nieprawda dla dwóch rzeczy, które aplikacja sama wysyła:
ułożenie dnia (kolejność, dojazdy, godziny otwarcia, brak kolizji) i plan B na deszcz (ocena, co
jest pod gołym niebem, plus zamienniki w pobliżu). To zadania wielokrokowe i właśnie tam niski
effort najbardziej boli.

Propozycja: `effort: 'medium'`, gdy pytanie zaczyna się od „ułóż dzień” albo „plan B na deszcz”
(te teksty i tak generuje aplikacja, więc rozpoznanie jest pewne — wystarczy flaga w `POST`), low
dla reszty. Koszt pilnuje limit, a takie pytania są rzadkie.

### 4. `propose_changes`: „do pomysłów” i „pomiń” (średnia)

Model może dziś przesunąć kartę i zmienić jej status, ale nie może **zdjąć** jej z dnia ani
oznaczyć jako pominiętej. Skutek jest widoczny przy układaniu dnia: gdy w dniu jest za dużo, AI nie
ma jak powiedzieć „ta jedna do pomysłów, nie zdążycie” — może tylko dostawiać i przesuwać.

Propozycja: dwa pola w `propose_changes` — `to_ideas: boolean` (zdejmuje datę i godzinę) i
`skip: boolean` (`skipped`). Oba są odwracalne w planie (kosz, pomysły i pominięcie i tak chodzą
przez `withUndo`), a i tak czekają na „zastosuj”, więc nie naruszają zasady „AI nic nie zmienia”.
Wiersze „było → będzie” trzeba dopisać w `changeRows`. Przy okazji rozważyć `title` i `amount`:
przy „dopisz cenę biletu z Google” model dziś musi upychać kwotę w dopisku zamiast w polu.

### 5. Ostrzeżenie przed końcem limitu (niska)

Dziś limit działa twardo: do ostatniej chwili wszystko jest normalnie, potem czat odpowiada „limit
AI na ten miesiąc wyczerpany” i milczy do pierwszego. `GET /api/ai/chat` zwraca już `budget`, więc
w panelu czatu wystarczy pasek „zostało 3 zł z 20 zł” od, powiedzmy, 80% i jedno zdanie, kiedy
limit się odnowi.

### 6. Wyścig na limicie (niska)

`budgetAllows` czyta sumę przed wywołaniem, `recordUsage` dopisuje koszt po nim. Czat jest
bezpieczny (jedna odpowiedź na wyjazd), ale importy z dwóch telefonów i wywołania `place` w tle
mogą sprawdzić limit „obok siebie” i przekroczyć go o kilka wywołań. Przy zapasie `WORST_CASE` to
groszowa sprawa; gdyby przeszkadzała, wystarczy miesięczny licznik w bazie z `insert … on conflict`
jak `routes_daily`.

### 7. Push po skończonej odpowiedzi (niska)

Odpowiedź dokańcza się po zamknięciu czatu — i nikt o tym nie wie, dopóki nie otworzy czatu
ponownie. Infrastruktura jest (`push_subscriptions`, worker, `/settings/reminders`): push „AI
odpowiedziało na: <pierwsze słowa pytania>” do osoby, która pytała, gdy przeglądarka nie czyta już
strumienia (`connected === false`). Osobny przełącznik w ustawieniach przypomnień.

### 8. Pytanie w kolejce offline (niska)

Bez zasięgu czat jest tylko do czytania, a pole wysyłki zablokowane. Kolejka w IndexedDB już
istnieje (`outbox` dla udostępnień, `imports` dla plików) — pytanie mogłoby czekać i polecieć po
powrocie sieci, z odpowiedzią gotową przy następnym otwarciu (i pushem z punktu 7). Niska waga:
w podróży bez zasięgu odpowiedź i tak przyjdzie później, więc to wygoda, nie brak.

### 9. Więcej w `/settings/ai` (niska)

Ekran pokazuje sumę miesiąca, limit, pasek i nazwę modelu. `ai_usage` wie dużo więcej: rodzaj
(`chat` / `import` / `place`), osobę, tokeny wejścia i wyjścia, trafienia w cache, liczbę wyszukiwań.
Rozbicie „czat / import / miejsca” i „ile z tego poszło z cache” to jedno zapytanie `group by`,
a bez niego nie wiadomo, co optymalizować (patrz punkt 2).

### 10. Dopiski z niezaufanych źródeł (niska)

Patrz „Bezpieczeństwo”. Nic nie trzeba naprawiać, ale w podglądzie zmiany warto pokazywać przy
dopisku domenę linku (`bilety: tickets.example.com ›`), żeby „zastosuj” nie wklejało w kartę adresu,
na który nikt nie spojrzał.

### 11. Rejestr odpowiedzi w bazie przy drugiej replice (info)

`chat-runs.ts` to mapa w pamięci procesu — przy jednej replice web wystarcza i tak jest dziś. Już
zapisane w `CLAUDE.md`; przy skalowaniu web trzeba przenieść wpis i `stop` do bazy, inaczej dwie
osoby dostaną równoległe odpowiedzi widzące historię bez siebie.

### 12. Miejsca, gdzie AI jeszcze nie ma (info)

Trzy naturalne, w kolejności stosunku pożytku do pracy:

- **Import z wklejonego tekstu.** `IMPORT_INSTRUCTIONS` i cały schemat wyjścia nadają się do tekstu
  bez zmian — maile z potwierdzeniem rezerwacji przychodzą częściej jako tekst niż jako PDF.
  Najmniejsza robota z tej trójki: nowa trasa biorąca `text` zamiast `attachmentId` i wejście
  w „+” → „z zewnątrz”.
- **Lista pakowania z planu.** Jest mapa `packing` w dokumencie, `/api/packing` i kopiowanie
  z innego wyjazdu, ale pusta lista startuje od zera. Plan plus prognoza plus długość wyjazdu to
  dokładnie to, z czego model zrobi sensowną listę — jako propozycja do zatwierdzenia, jak karty.
- **Urlopy.** `/leave` zna święta dwóch regionów, kalendarze i wyjazdy; „kiedy wziąć 5 dni, żeby
  wyszło 11 wolnych i nie wpadło w cudzy wyjazd” to pytanie, na które pełne dane już są w bazie,
  a dziś trzeba je wyklikać ręcznie. Wymaga osobnego kontekstu (nie `tripContext`), więc
  najwięcej pracy.

Czego bym **nie** robił: wieczornego podsumowania przez AI. Dziś `composeBriefing` składa je bez
sieci, bez bazy i bez kosztu, jest testowalne i działa zawsze; model dałby ładniejsze zdania za dwa
wywołania dziennie na osobę i ryzyko ciszy po wyczerpaniu limitu.

---

## Dopisek: co pokazują dane z produkcji (30 listopada 2026)

Odczyt z bazy (`ai_messages`, `ai_usage`) i dokumenty wyjazdów z `trip_docs` rozpakowane lokalnie.

**Jak AI jest używane.** 18 wiadomości od 7 listopada, 9 odpowiedzi, dwa wyjazdy. Pytania są prawie
zawsze o to samo: „Dodaj opisy do wszystkich miejsc”, „Dodaj z pomysłów do planów”, „ułóż dzień”,
„dodasz koszt biletów i linki”. Stąd proporcje: **69 zaproponowanych zmian** (45 z dopiskiem, 28
z datą, godziną i czasem trwania, 2 ze statusem, **0 z miejscem**) i tylko 8 propozycji nowych kart.
Decyzje: **67 razy „zastosuj”, ani razu „pomiń”**.

**Koszt.** Listopad: 3,49 zł z 20 zł. Czat 3,22 zł (24 wywołania, 229 tys. tokenów z cache wobec
10,8 tys. świeżych — cache działa jak należy), import 0,20 zł (3 pliki), nazwy miejsc 0,06 zł
(11 wywołań). Wniosek dla sugestii 2: **na tanim modelu oszczędza się grosze** — wymiana
`place` na Haiku to kilka groszy miesięcznie, importu na Sonneta ok. 10 groszy. Opusa w czacie
zostawiłbym; limit nie jest dziś ograniczeniem, jakość rad jest.

**Godziny otwarcia brane z pamięci (potwierdzone).** 32 z 45 dopisków ma „zwykle”, „bywa”, „przybl.”
albo wprost „Godzin nie sprawdzono”, a wyszukiwań w sieci było **5 na 24 wywołania czatu**. Model
sam dopisuje „Sprawdź godziny świąteczne 28.12” — wie, że nie wie. Jedna z kart dostała w planie
poniedziałek, mimo że muzeum w poniedziałki jest zamknięte (złapała to osoba, nie aplikacja).

**Kwot przy atrakcjach nie ma (potwierdzone).** Żadna z ~24 kart „zwiedzanie”/„jedzenie” w Budapeszcie
nie ma kwoty; sumy wyjazdu to tylko pociągi i nocleg. Ceny są, ale jako proza w dopisku („bilet ok.
3 000–4 000 HUF (przybl.)”). Przyczyny trzy: `propose_changes` **nie ma pola kwoty**, prompt mówi
„kwotę tylko, gdy ją znasz”, a widełek nie da się zapisać jedną liczbą — no i `withoutAmounts`
wyciąłoby z dopisku składnię `/+` bez śladu.

Decyzja (30 listopada): **kwota może być widełkami**. Składnia w treści karty `/+3000-4000 HUF`
(dywiz albo półpauza), model `Amount = { value, max?, currency }` z `value` jako dolną granicą —
wszystko, co dziś czyta `value`, działa dalej. Sumy liczą się od dolnej i górnej granicy osobno
(„11 000–14 000 Ft”), wykres wydatków i push biorą środek widełek. W narzędziach AI dochodzą
`amount` i `amount_max` (także w `propose_changes`), a prompt dostaje wprost: przy atrakcji zawsze
podaj orientacyjną cenę wstępu na osobę, widełkami, gdy nie znasz dokładnej.

**Znikające opisy — co się naprawdę stało.** W kodzie nie ma ścieżki, która usuwa treść karty
(`appendCardText` tylko dopisuje akapity). Ale w danych są dwa realne przypadki:

1. **Zastosowana zmiana, która nie trafiła do dokumentu.** Dopisek „Zarezerwuj stolik i sprawdź menu
   sylwestrowe.” dla karty „Twentysix Budapest Restaurant” ma w bazie decyzję `applied`
   (30 listopada 11:36), a karta w dokumencie (migawka z 11:41) ma samo `updatedAt` z 28 listopada
   i jedną linię — dopisku nie ma. Dwa pozostałe dopiski z tego samego kliknięcia są na swoich
   kartach. Przyczyny nie da się odtworzyć z danych, ale źródło problemu jest jasne: **zapis nie ma
   jak się nie udać w sposób widoczny**. `appendCardText` przy treści innego typu po cichu wychodzi,
   `applyCardChange` nie zwraca niczego, a PATCH z decyzją ma `.catch(() => {})`. Czat napisze
   „zastosowano” także wtedy, gdy w karcie nie zmieniło się nic.
2. **Duplikat.** Karta „Zamek Królewski w Budapeszcie”, którą AI opisało 11 listopada (dwa akapity,
   wszystko na miejscu), jest **w koszu od 13 listopada**, a w planie na 27 grudnia stoi druga karta
   o tym samym tytule — z samym tytułem i bez opisu. Czat ostrzega „● już to masz”, ale niczego nie
   scala, a zmiana idzie do jednego `card_id`. Z zewnątrz wygląda to dokładnie jak „AI usunęło opis”.

**Czego dane nie potwierdzają.** Żaden dopisek nie został obcięty (najdłuższy 271 znaków przy
limicie 1000), żaden nie zgubił linii, a zmiana miejsca (ryzyko utraty `mapsUrl` i współrzędnych
z sugestii 10) nie zdarzyła się ani raz — ryzyko zostaje teoretyczne.

### Wnioski dla kolejności prac

Punkty 1–6 są już zrobione (30 listopada 2026); z listy wyżej zostały tylko trzy nowe funkcje
z punktu 12 (import z wklejonego tekstu, lista pakowania z planu, doradzanie przy urlopach)
i scalanie duplikatów w interfejsie — AI widzi je teraz w kontekście i mówi o nich, ale scalić
karty trzeba samemu.

| # | Co | Dlaczego teraz |
|---|----|----------------|
| 1 | zapis zmiany potwierdzany odczytem karty; `applyCardChange` i `appendCardText` zwracają wynik | zdarzyło się naprawdę: „zastosowano” bez zmiany w karcie |
| 2 | godziny otwarcia sprawdzane w sieci i zapisane na karcie + etykieta, gdy godzina nie gra | 32 z 45 dopisków z pamięci; poniedziałek w zamkniętym muzeum |
| 3 | kwoty jako widełki (`/+3000-4000 HUF`) w treści, w sumach i w narzędziach AI | sumy wyjazdu bez atrakcji; ceny wstępu znane tylko z grubsza |
| 4 | „wprowadź wszystkie” przy zmianach i propozycjach | 67 z 67 decyzji to „zastosuj” |
| 5 | scalanie duplikatów (albo informacja o nich w kontekście AI) | opis na karcie w koszu, pusta karta w planie |
| 6 | czasy dojazdu i prognoza w treści pytania (tylko z `route_cache`, bez nowych zapytań) | „ułóż dzień” liczy kolejność na oko |
