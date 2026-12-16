Status: ready-for-agent

# Porządki po usunięciu ramek-grup

## Problem Statement

Ręczne ramki-grupy zniknęły z **Tablicy**: jedyną ramką jest teraz **ramka dnia**, która powstaje sama z dat **wyjazdu**. Po tej zmianie zostały ślady starego modelu, które wprowadzają w błąd kolejną osobę czytającą kod albo dokumentację:

- zasady wyglądu nadal mówią, że kolor lawendowy jest zajęty przez ramki na Tablicy, choć używa go już tylko tramwaj na mapie;
- kilka komentarzy w kodzie opisuje „karty, ramki, strzałki” albo „nazwę ramki”, jakby ramki-grupy dalej istniały;
- warunek „**dzień** poza datami wyjazdu” jest napisany osobno na Tablicy i na **Liście**, więc oba widoki mogą zacząć pokazywać ostrzeżenie w różnych sytuacjach;
- test odporności dokumentu na złe dane wciąż wymienia ramki w nazwie i wkłada wartość do mapy ramek, której nic już nie czyta.

## Solution

Dokumentacja i komentarze opisują tylko obecny model (ramki dni z dat wyjazdu). Tablica i Lista rozstrzygają „dzień poza wyjazdem” jedną wspólną regułą, więc ostrzeżenie „● poza datami wyjazdu” pokazuje się w obu widokach dokładnie dla tych samych dni. Test odporności sprawdza tylko mapy, które dokument naprawdę czyta.

## User Stories

1. Jako osoba zmieniająca wygląd, chcę, żeby zasady wyglądu mówiły, że kolor lawendowy jest wolny poza tramwajem na mapie, żebym mógł go świadomie użyć do czegoś nowego.
2. Jako osoba czytająca rdzeń dokumentu wyjazdu, chcę, żeby opis „cofnij” wymieniał tylko to, co naprawdę obejmuje (karty, strzałki, lista pakowania, załączniki), żebym nie szukał obsługi ramek.
3. Jako osoba czytająca porządkowanie dnia, chcę, żeby opis mówił, że ręcznie ułożony dzień to karty w różnych miejscach, bez wzmianki o ramkach, żebym rozumiał, kiedy dzień zostaje nietknięty.
4. Jako osoba czytająca „ułóż wg dni”, chcę, żeby opis mówił, że karty bez daty i strzałki zostają na miejscu, bez wzmianki o ramkach.
5. Jako osoba czytająca migawki dokumentu w aplikacji, chcę, żeby opis wymieniał mapy, które są naprawdę czytane.
6. Jako osoba czytająca okno z polem tekstowym, chcę, żeby przykłady użycia nie wymieniały nazwy ramki, której już nie ma.
7. Jako osoba planująca, chcę widzieć „● poza datami wyjazdu” na Tablicy i na Liście dla tych samych dni, żeby oba widoki mówiły mi to samo o karcie z datą spoza wyjazdu.
8. Jako osoba planująca wyjazd bez ustawionych dat, nie chcę widzieć ostrzeżenia przy żadnym dniu, bo żaden dzień nie jest wtedy „poza wyjazdem”.
9. Jako osoba planująca, chcę, żeby pierwszy i ostatni dzień wyjazdu nigdy nie były oznaczone jako „poza wyjazdem”.
10. Jako osoba planująca wyjazd z datą początku bez daty końca, chcę, żeby tylko dzień początku liczył się jako dzień wyjazdu.
11. Jako osoba utrzymująca testy, chcę, żeby test odporności na złe dane nazywał i sprawdzał tylko karty, strzałki, widżety, pliki i pakowanie.

## Implementation Decisions

- Rdzeń (`@planer/core`) dostaje jedną czystą funkcję rozstrzygającą, czy dzień leży poza wyjazdem: przyjmuje datę i daty wyjazdu (początek, opcjonalny koniec), zwraca `true` tylko wtedy, gdy wyjazd ma datę początku, a dzień nie należy do zakresu. Opiera się na istniejącym liczeniu numeru dnia wyjazdu, żeby „numer dnia” i „poza wyjazdem” nie mogły się rozjechać.
- Tablica (węzły ramek dni) i Lista (nagłówek dnia) wołają tę funkcję zamiast własnych warunków. Wygląd ostrzeżenia bez zmian: bursztyn, znak ●, tekst „poza datami wyjazdu”.
- Zasady wyglądu: kolor lawendowy opisany jako wolny, z jedynym obecnym użyciem w tramwaju na mapie.
- Komentarze o ramkach-grupach poprawione w: opisie porządkowania dnia, opisie „cofnij”, opisie „ułóż wg dni”, opisie migawek map dokumentu i przykładach okna z polem tekstowym. Komentarz o mapie `frames` i polu `frameId` pozostawionych w starych dokumentach zostaje — jest prawdziwy i potrzebny.
- Mapa `frames` i pole `frameId` zostają w starych dokumentach; nie ma migracji ani czyszczenia danych.
- Plan produktu (historia etapów) nie jest poprawiany: opisuje, co planowano wtedy.

## Testing Decisions

- Dobry test sprawdza zachowanie widoczne z zewnątrz funkcji (wejście → wynik), nie sposób liczenia.
- Testowana jest tylko nowa funkcja rdzenia, w pliku testów dokumentu wyjazdu obok testów grup Listy. Przypadki: dzień w środku zakresu, pierwszy i ostatni dzień, dzień przed i po wyjeździe, wyjazd bez dat, wyjazd z samą datą początku.
- Widoki (Tablica, Lista) nie dostają własnych testów — tak jak reszta tych komponentów; wystarczy, że wołają przetestowaną funkcję.
- Test odporności na złe dane: usunięte wzmianki o ramkach z nazwy i wkładanie wartości do mapy ramek.
- Prior art: testy grup Listy i liczenia numeru dnia w testach dokumentu wyjazdu; testy dat w rdzeniu.
- Na koniec: lint, typecheck i wszystkie testy zielone.

## Out of Scope

- Zmiany nazw sekcji w eksporcie („Pomysły”, „Szkice”) i w kontekście AI — zostają, jak są.
- Zachowanie porządkowania dnia dla starych kart z datą, które leżały w ramkach — zostaje nowe (dzień się porządkuje).
- Usuwanie mapy `frames` i pola `frameId` ze starych dokumentów.
- Poprawki planu produktu.
- Inne miejsca, gdzie słowo „ramka” znaczy obramowanie elementu (karta, wysepka, oś wyjazdów) — to nie ramki-grupy.

## Further Notes

- Pochodzenie: przegląd kodu (`/code-review main`) po usunięciu ramek-grup, punkty 1–4 osi Standards.
- Słownictwo według `GLOSSARY.md`: **ramka dnia**, **dzień**, **wyjazd**, **Tablica**, **Lista**.

## Comments

- 2026-12-16: zrobione — `outsideTrip` w `packages/core/src/trip-doc.ts` (testy w `trip-doc.test.ts`), Tablica i Lista go wołają; komentarze i `docs/wyglad.md` poprawione.
