Status: ready-for-agent

# Lokalny Claude: AI planera z subskrypcji na komputerze

Źródło: przepytanie z 16 grudnia 2026. Decyzja i jej powody: [docs/adr/0002-lokalny-claude.md](../../docs/adr/0002-lokalny-claude.md). Pojęcie **Lokalny Claude** w `GLOSSARY.md`. Gałąź `lokalny-claude`.

## Problem Statement

Gdy osoba siedzi przy komputerze i chce coś zmienić w **wyjeździe** z pomocą AI, ma dziś dwie drogi i obie są złe:

- **Czat planera** płaci tokenami API: każde pytanie kosztuje i liczy się do limitu miesięcznego, choć osoba i tak płaci za subskrypcję Claude.
- **Claude Code na komputerze** (z subskrypcji) mógłby zmieniać dane bezpośrednio, ale nie obowiązują go zasady AI planera. Nie ma promptu planera ani narzędzi propozycji. Zmiany nie są **propozycjami** do zatwierdzenia, więc nie ma pewności, co zmieni w bazie ani czy dotrzyma ograniczeń, które pilnuje aplikacja.

Osoba chce pisać w czacie planera (i korzystać z importu i nazw miejsc) tak jak dziś, z tymi samymi zasadami, ale z odpowiedziami z własnej subskrypcji. Funkcja ma dać się łatwo usunąć z kodu, bo zasady Anthropic dotyczące subskrypcji potrafią się zmienić z dnia na dzień.

## Solution

**Lokalny Claude**: mały program uruchamiany ręcznie na komputerze osoby, zalogowany jej własnym `claude login`. Gdy działa, sam łączy się z planerem i czeka na zadania. Planer wysyła mu pytanie razem ze swoim promptem, kontekstem **wyjazdu** i narzędziami. Każde wywołanie narzędzia (propozycja karty, propozycja zmiany, odczyt pliku) wraca na serwer i jest wykonywane tam, tak jak przy API. Lokalny Claude nie ma dostępu do plików, konsoli ani ustawień komputera, tylko do tego, co daje mu planer.

Każda **osoba** ma w czacie i w ustawieniach AI przełącznik „lokalny Claude”. Gdy jest włączony, czat, import i nazwy miejsc tej osoby idą przez jej subskrypcję. Gdy lokalnego Claude nie ma (komputer wyłączony, program niezałączony, limit subskrypcji), **nic nie idzie po cichu przez płatne API**:

- czat pokazuje błąd z przyciskiem „ponów przez API”;
- import zostawia **szkic** w kolejce z dopiskiem „czeka na lokalnego Claude” i przyciskiem „przez API”;
- nazwa miejsca jest pomijana i miejsce trafia do **pomysłów** bez pinezki, z dopiskiem na ekranie **udostępnienia**.

Każda odpowiedź, szkic i nazwa miejsca ma znaczek, czym poszła. Odpowiedzi lokalnego Claude mają koszt 0, nie liczą się do limitu i w ustawieniach AI widać je osobno.

## User Stories

1. Jako osoba przy komputerze chcę uruchomić lokalnego Claude jedną komendą w repo, żeby planer mógł z niego korzystać.
2. Jako osoba chcę, żeby lokalny Claude używał mojego istniejącego logowania Claude Code, żeby nie wpisywać nigdzie tokenów subskrypcji.
3. Jako osoba chcę, żeby lokalny Claude sam łączył się z planerem (bez otwierania portów na komputerze), żeby działał za routerem domowym.
4. Jako osoba chcę, żeby lokalny Claude przechodził przez Cloudflare Access tokenem serwisowym i własnym sekretem, żeby nikt obcy nie podszył się pod niego i nie odbierał zadań.
5. Jako osoba chcę w czacie widzieć kropkę „lokalny Claude połączony / niepołączony”, żeby wiedzieć, czy przełącznik ma sens.
6. Jako osoba chcę włączyć „lokalny Claude” przełącznikiem w czacie, żeby moje pytania szły przez subskrypcję.
7. Jako osoba chcę ten sam przełącznik w ustawieniach AI, żeby zmienić go bez otwierania czatu.
8. Jako osoba chcę, żeby wybór był zapisany dla mojego **profilu** na serwerze, żeby działał na telefonie i komputerze tak samo, także w zadaniach w tle.
9. Jako druga osoba chcę mieć własny przełącznik, żeby korzystać z lokalnego Claude, gdy komputer jest włączony.
10. Jako osoba chcę, żeby wybór jednej osoby nie zmieniał drogi drugiej osoby.
11. Jako osoba chcę, żeby lokalny Claude dostawał ten sam prompt systemowy, kontekst wyjazdu i fakty dnia (pogoda, dojazdy) co API, żeby odpowiadał według tych samych zasad.
12. Jako osoba chcę, żeby lokalny Claude miał te same narzędzia co czat na API (propozycje kart, propozycje zmian, sprawdzenie miejsca, odczyt pliku), żeby mógł robić to samo.
13. Jako osoba chcę, żeby zmiany od lokalnego Claude były zawsze **propozycjami** do zatwierdzenia, żeby nic nie zmieniło się w planie bez mojej decyzji.
14. Jako osoba chcę mieć pewność, że lokalny Claude nie czyta moich plików, nie uruchamia komend i nie bierze moich ustawień ani `CLAUDE.md`, żeby działał tylko w granicach planera.
15. Jako osoba chcę, żeby lokalny Claude mógł szukać w sieci, żeby „sprawdź godziny” i pytania o miejsca działały jak na API.
16. Jako osoba chcę widzieć odpowiedź pojawiającą się na bieżąco, tak jak dziś, żeby nie czekać w ciszy.
17. Jako osoba chcę widzieć stany w trakcie („czytam plik…”, „szukam miejsc na mapie…”), tak jak przy API.
18. Jako osoba chcę, żeby odpowiedź lokalnego Claude dokańczała się i zapisywała w tle, nawet gdy zamknę czat, tak jak dziś.
19. Jako osoba chcę móc przerwać odpowiedź lokalnego Claude tym samym przyciskiem co dziś, żeby zadanie na komputerze też się zatrzymało.
20. Jako osoba chcę, żeby lokalny Claude pamiętał wcześniejszą rozmowę, żeby kolejne pytania miały kontekst.
21. Jako osoba chcę, żeby lokalny Claude widział decyzje osób w historii (dodane, odrzucone propozycje), tak jak API.
22. Jako osoba chcę, żeby „ułóż dzień”, „plan B na deszcz” i „sprawdź godziny” działały przez lokalnego Claude z tym samym poziomem rozumowania co na API.
23. Jako osoba chcę przy każdej odpowiedzi widzieć znaczek, czy przyszła z API, czy od lokalnego Claude.
24. Jako osoba z włączonym lokalnym Claude chcę przy wyłączonym komputerze dostać w czacie jasny błąd i przycisk „ponów przez API”, a nie płatną odpowiedź bez pytania.
25. Jako osoba chcę, żeby rozłączenie komputera w trakcie odpowiedzi kończyło się tym samym błędem i przyciskiem, z zachowanym tekstem, który już przyszedł.
26. Jako osoba chcę, żeby wyczerpany limit subskrypcji kończył się tym samym błędem i przyciskiem, żeby sama zdecydować o płatnym API.
27. Jako osoba chcę, żeby „ponów przez API” zadało to samo pytanie jednorazowo przez API, bez wyłączania przełącznika.
28. Jako osoba chcę importować zdjęcia i PDF-y do **szkiców** przez lokalnego Claude, gdy przełącznik jest włączony.
29. Jako osoba z włączonym lokalnym Claude chcę, żeby import przy wyłączonym komputerze czekał w kolejce z dopiskiem „czeka na lokalnego Claude”, a nie szedł przez API.
30. Jako osoba chcę przy czekającym imporcie przycisk „przez API”, żeby świadomie zapłacić, gdy nie mogę czekać.
31. Jako osoba chcę, żeby czekający import ruszył sam, gdy lokalny Claude się połączy.
32. Jako osoba chcę przy szkicu widzieć, czy odczytało go API, czy lokalny Claude.
33. Jako osoba udostępniająca miejsce z Map Google chcę, żeby nazwa miejsca była ustalana przez lokalnego Claude, gdy mam go włączonego i połączonego.
34. Jako osoba z włączonym lokalnym Claude chcę, żeby przy wyłączonym komputerze udostępnione miejsce trafiło do pomysłów bez pinezki, z dopiskiem „bez pinezki · lokalny Claude niepołączony”, zamiast iść przez API.
35. Jako osoba chcę w ustawieniach AI widzieć, ile odpowiedzi w tym miesiącu poszło przez lokalnego Claude, osobno od kosztów API.
36. Jako osoba chcę, żeby odpowiedzi lokalnego Claude nie zjadały limitu miesięcznego API.
37. Jako osoba chcę, żeby lokalny Claude robił najwyżej dwa zadania naraz, a reszta czekała, żeby obie osoby mogły pytać równocześnie bez zapchania komputera.
38. Jako osoba chcę, żeby zasada „jedna odpowiedź naraz na wyjazd” działała tak samo przy lokalnym Claude.
39. Jako osoba chcę, żeby lokalny Claude używał tych samych modeli co API (główny do czatu i importu, mały do nazw miejsc).
40. Jako osoba chcę, żeby po wyłączeniu programu na komputerze planer w krótkim czasie pokazał „niepołączony”, żeby nowe pytania nie wisiały.
41. Jako osoba chcę, żeby program na komputerze sam łączył się ponownie po utracie sieci, żeby nie pilnować go ręcznie.
42. Jako osoba chcę w terminalu programu widzieć krótko, jakie zadania przyszły i jak się skończyły, żeby wiedzieć, że działa.
43. Jako osoba utrzymująca kod chcę, żeby lokalny Claude był odcięty od reszty tak, by jego usunięcie oznaczało skasowanie programu na komputer, jego części w webie, jednej drogi we wspólnym wejściu do AI i przełącznika.
44. Jako osoba utrzymująca kod chcę, żeby funkcja nie dodawała nowych tabel, żeby po usunięciu nie zostawały w bazie martwe dane (poza oznaczeniem źródła w kosztach).
45. Jako osoba utrzymująca kod chcę, żeby bez ustawionego sekretu lokalnego Claude planer działał dokładnie jak dziś, a przełącznika nie było widać.

## Implementation Decisions

**Wspólne wejście do AI (wykonawca tury)**

- Nowy moduł w webie: jedno wejście, przez które czat, import i nazwy miejsc wykonują turę AI. Przyjmuje model, poziom rozumowania, prompt systemowy (z częściami do cache), narzędzia, wiadomości i opcjonalny schemat wyniku. Dostaje wywołania zwrotne: przyrost tekstu, stan, wywołanie narzędzia (nazwa i wejście → wynik narzędzia) oraz sygnał przerwania. Zwraca tekst, ustrukturyzowany wynik (gdy był schemat), źródła z wyszukiwania, powód końca, zużycie i źródło (`api` | `local`).
- Droga **api** to obecna pętla rund przeniesiona z trasy czatu: sprawdzanie limitu przed każdą rundą z szacunkiem wejścia, `pause_turn`, odmowa, ucięcie, cache promptu, zapis zużycia, wyszukiwanie w sieci jako narzędzie serwerowe API, zapasowy model. Zachowanie API ma się nie zmienić.
- Obsługa narzędzi czatu (propozycje kart z geokodowaniem, propozycje zmian, sprawdzenie miejsca, odczyt pliku) przechodzi do wywołania zwrotnego „narzędzie” w trasie czatu i jest wspólna dla obu dróg. Wynik narzędzia ma kształt bloku wyniku narzędzia z Messages API (tekst albo blok pliku, ewentualnie błąd).
- Droga **local** wrzuca zadanie do kolejki lokalnego Claude i przekazuje zdarzenia od pośrednika do tych samych wywołań zwrotnych.
- Import i nazwy miejsc przechodzą przez to samo wejście ze schematem wyniku zamiast bezpośredniego klienta API.

**Wybór drogi**

- Czysta funkcja: ustawienie profilu (włączony lokalny Claude albo nie), czy pośrednik jest połączony, rodzaj zadania (`chat` | `import` | `place`) i jednorazowe „przez API” → `api` | `local` | `unavailable`. Przy włączonym lokalnym Claude i braku połączenia wynik to zawsze `unavailable`, nigdy `api`, chyba że osoba wprost wybrała „przez API”.
- `unavailable` znaczy: czat zwraca błąd z możliwością ponowienia przez API; import zwraca odpowiedź, po której kolejka w telefonie trzyma szkic jako „czeka na lokalnego Claude” i ponawia po połączeniu; nazwa miejsca zwraca „brak” (jak dziś przy błędzie AI), a ekran udostępnienia dostaje powód i pokazuje dopisek.
- Rozłączenie albo limit subskrypcji w trakcie zadania są traktowane jak `unavailable` dla tej tury: czat zachowuje dotychczasowy tekst i dokleja błąd z przyciskiem.

**Ustawienie na profil**

- Zapisane w istniejącej tabeli ustawień aplikacji pod jednym kluczem: mapa imię profilu → włączony. Bez nowej tabeli. Odczyt i zapis przez akcję serwera i trasę statusu.
- Bez sekretu lokalnego Claude w env serwera funkcja jest wyłączona: wybór zawsze `api`, przełącznika i kropki nie ma.

**Kolejka i trasy dla pośrednika (web)**

- Kolejka zadań w pamięci procesu web, tak jak rejestr trwających odpowiedzi czatu (jedna replika web). Bez nowych tabel.
- Pośrednik łączy się przez HTTP, nie przez WebSocket (trasy Next.js nie obsługują WebSocketa):
  - długie zapytanie o następne zadanie (trzymane ok. 25 s, pod limitem 100 s Cloudflare); każde takie zapytanie odświeża „widziany ostatnio”, a pośrednik jest „połączony”, gdy był widziany w ostatnich ok. 40 s;
  - odesłanie zdarzeń zadania: przyrost tekstu, wywołanie narzędzia (z identyfikatorem), wynik końcowy (tekst, ustrukturyzowany wynik, źródła, powód końca), błąd (rozłączenie, limit subskrypcji, inny);
  - odbiór wyniku narzędzia: wywołanie narzędzia czeka na serwerze na obsługę i zwraca wynik w odpowiedzi;
  - przerwanie: zatrzymanie odpowiedzi czatu oznacza zadanie jako przerwane, a pośrednik dowiaduje się o tym przy następnym zdarzeniu albo z odpowiedzi na zapytanie o przerwania i przerywa zapytanie do Agent SDK.
- Uwierzytelnienie tras pośrednika: nagłówek z sekretem `LOCAL_CLAUDE_SECRET` porównywany w stałym czasie; po stronie Cloudflare token serwisowy Access dla tych ścieżek. Trasy pośrednika nie korzystają z `x-user-email` i nie są dostępne dla przeglądarki.
- Zadanie, którego pośrednik nie odebrał w rozsądnym czasie (np. 30 s) albo który nie dostał zdarzenia przez dłuższy czas, kończy się błędem „rozłączony”.
- Najwyżej 2 zadania naraz u pośrednika; kolejne czekają w kolejce w kolejności przyjścia.
- Zadanie zawiera: rodzaj, model, poziom rozumowania, prompt systemowy (połączone części), narzędzia planera jako schematy JSON (bez wyszukiwania z API), wiadomość dla modelu, opcjonalny schemat wyniku, opcjonalne pliki jako bloki treści (import: zdjęcie albo PDF).

**Historia rozmowy dla lokalnego Claude**

- Agent SDK nie przyjmuje gotowych tur asystenta, więc historia (te same ostatnie wiadomości i notatki o decyzjach co dla API) trafia do zadania jako zapis rozmowy w jednej wiadomości użytkownika, przed bieżącym pytaniem z faktami dnia. Formatowanie zapisu to czysta funkcja w webie.

**Pośrednik na komputerze (nowa aplikacja w monorepo)**

- Jedyne miejsce z zależnością Agent SDK. Uruchamiany ręcznie komendą `pnpm local-claude` (WSL), na istniejącym logowaniu Claude Code. Bez autostartu i bez obrazu Docker.
- Konfiguracja z env: adres planera, sekret, identyfikator i sekret tokenu serwisowego Access.
- Pętla: zapytanie o zadanie → wykonanie w Agent SDK → odsyłanie zdarzeń → kolejne zapytanie; najwyżej 2 zadania równolegle; ponowne łączenie z narastającą przerwą po błędach sieci; krótki dziennik w terminalu.
- Czysta funkcja „zadanie → opcje Agent SDK” zamyka lokalnego Claude w zasadach planera:
  - prompt systemowy planera jako własny prompt (nie preset Claude Code);
  - `settingSources: []` (bez ustawień, `CLAUDE.md`, hooków użytkownika i projektu);
  - z wbudowanych narzędzi tylko WebSearch i WebFetch; wszystkie inne wyłączone;
  - narzędzia planera zarejestrowane jako serwer MCP w procesie, ze schematami z zadania; obsługa każdego to odesłanie wywołania na serwer i zwrócenie jego wyniku;
  - wszystkie dozwolone narzędzia zatwierdzane automatycznie, bez pytań w terminalu;
  - model i poziom rozumowania z zadania; schemat wyniku jako `outputFormat` typu `json_schema`; przyrosty tekstu przez `includePartialMessages`;
  - katalog roboczy pusty, tymczasowy.
- Schematy narzędzi przychodzą jako JSON Schema; pośrednik zamienia je na postać wymaganą przez SDK bez znajomości planera (żadnego importu z webu ani z core poza ewentualnymi typami protokołu).
- Limit subskrypcji, błąd logowania i inne błędy SDK pośrednik zgłasza jako błąd zadania z rodzajem, żeby serwer pokazał właściwy komunikat.

**Koszty i limit**

- Migracja addytywna: kolumna `source` w `ai_usage` (`api` | `local`, domyślnie `api`). Odpowiedzi lokalnego Claude zapisywane z kosztem 0 i tokenami, jeśli SDK je poda.
- Limit miesięczny liczy tylko `api`; sprawdzanie limitu odbywa się tylko w drodze `api`.
- Ustawienia AI pokazują liczbę odpowiedzi lokalnego Claude w miesiącu osobno od kosztów po rodzaju.

**Interfejs**

- Czat: przełącznik „lokalny Claude” z kropką połączenia (widoczny tylko, gdy funkcja jest skonfigurowana), znaczek źródła przy odpowiedzi, błąd „lokalny Claude niepołączony” z przyciskiem „ponów przez API”.
- Ustawienia AI: ten sam przełącznik ze stanem połączenia i licznik odpowiedzi.
- Import: stan szkicu w kolejce „czeka na lokalnego Claude” z przyciskiem „przez API”; znaczek źródła przy szkicu.
- Ekran udostępnienia: dopisek „bez pinezki · lokalny Claude niepołączony”, gdy nazwa miejsca została pominięta z tego powodu.
- Etykiety małymi literami, po polsku; kolory i wygląd według `docs/wyglad.md` (kropka połączenia: zieleń / wygaszony tekst, bez czerwieni, bo to nie błąd).

**Odcięcie**

- Kod lokalnego Claude w webie w jednym katalogu w module AI i jednej grupie tras; we wspólnym wejściu jedna gałąź `local`; w wyborze drogi jedna reguła. Pośrednik jako osobna aplikacja. Usunięcie funkcji nie wymaga migracji (kolumna `source` może zostać).

## Testing Decisions

- Dobry test sprawdza zachowanie widoczne z zewnątrz modułu (co dostaje czat, co trafia do zapisu, jaki jest wynik wyboru), a nie wewnętrzne kroki. Bez prawdziwego API i bez prawdziwego Agent SDK.
- **Wspólne wejście do AI, droga local, z kolejką**: udawany pośrednik w teście odbiera zadanie przez tę samą warstwę, której używają trasy, przysyła przyrosty tekstu, wywołuje narzędzie i kończy. Sprawdzamy: tekst dochodzi do wywołania zwrotnego, wywołanie narzędzia trafia do obsługi i jej wynik wraca do pośrednika, wynik końcowy ma źródło `local`, ustrukturyzowany wynik przy schemacie. Przypadki brzegowe: pośrednik nie odbiera zadania (błąd „rozłączony”), znika w trakcie (zachowany tekst i błąd), zgłasza limit subskrypcji, przerwanie przez osobę dociera do pośrednika, trzecie zadanie czeka, gdy dwa trwają, zły sekret jest odrzucany.
- **Wybór drogi**: test tabelkowy wszystkich kombinacji ustawienia, połączenia, rodzaju zadania i „przez API”, w tym że przy włączonym lokalnym Claude i braku połączenia nigdy nie wychodzi `api`, oraz że bez sekretu zawsze `api`.
- **Opcje Agent SDK z zadania**: test pilnuje zasad: brak źródeł ustawień, prompt planera, z wbudowanych tylko WebSearch i WebFetch, narzędzia planera z zadania, model, poziom rozumowania i schemat wyniku z zadania.
- **Zapis rozmowy dla lokalnego Claude**: test czystej funkcji (kolejność, role, notatki o decyzjach, bieżące pytanie z faktami na końcu).
- **Droga api**: istniejące testy narzędzi i tury czatu muszą dalej przechodzić; obsługa narzędzi przeniesiona do wspólnego wywołania zwrotnego jest objęta testem tury tak jak dziś.
- Wzory w repo: test pełnej tury czatu na udawanej odpowiedzi modelu, test zasad trybu strict narzędzi, testy połączeń z serwerem sync bez tokenu.
- Po wdrożeniu ręcznie: pytanie z telefonu przy włączonym komputerze, wyłączenie programu w trakcie odpowiedzi, import zdjęcia przy wyłączonym komputerze i ruszenie po włączeniu, udostępnienie miejsca bez połączenia.

## Out of Scope

- Uruchamianie pośrednika na serwerze, w Dockerze albo z autostartem (ADR: świadomie nie).
- Token subskrypcji na serwerze i wywołania API z nim.
- Przeglądarka rozmawiająca z komputerem przez `localhost`.
- Trwała kolejka zadań w bazie i praca przy kilku replikach web.
- Automatyczne przejście na API przy braku lokalnego Claude.
- Ponawianie ustalenia pinezki później, gdy lokalny Claude się połączy.
- Lokalny Claude dla innych zadań AI niż czat, import i nazwy miejsc (np. `check:ai`).
- Claude Code w terminalu z bezpośrednim dostępem do bazy.

## Further Notes

- Zasady Anthropic (stan z grudnia 2026, strona „Legal and compliance” Claude Code): logowanie z planów Pro/Max służy zwykłemu, indywidualnemu korzystaniu z Claude Code i Agent SDK. Korzystanie z subskrypcji przez drugą osobę to świadomy wybór właściciela. Gdy zasady się zmienią, funkcję wyłącza się, usuwając sekret z env, a usuwa zgodnie z „Odcięcie”.
- Token serwisowy Access trzeba założyć ręcznie w panelu Cloudflare (polityka Service Auth dla ścieżek pośrednika); do tego przyda się instrukcja krok po kroku.
- Lista źródeł z wyszukiwania przy lokalnym Claude jest „jeśli się da”: zależy od tego, co Agent SDK zwraca z WebSearch.
- Po zrobieniu: wpis w stanie w `CLAUDE.md` i pułapka o kolejce w pamięci procesu (jak przy rejestrze odpowiedzi czatu).
