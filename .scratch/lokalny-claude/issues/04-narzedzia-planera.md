# 04: Narzędzia planera u lokalnego Claude

**What to build:** Lokalny Claude ma te same narzędzia co czat na API: propozycje kart, propozycje zmian, sprawdzenie miejsca (godziny i rezerwacja), odczyt pliku, oraz wyszukiwanie w sieci. Każde wywołanie narzędzia wraca na serwer i jest obsłużone tym samym kodem co przy API, więc zmiany pozostają **propozycjami** do zatwierdzenia. „Ułóż dzień”, „plan B na deszcz” i „sprawdź godziny” działają przez lokalnego Claude. Spec: [../spec.md](../spec.md), sekcje „Kolejka i trasy dla pośrednika”, „Pośrednik na komputerze”.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Zadanie zawiera narzędzia planera jako JSON Schema (bez narzędzia wyszukiwania z API); pośrednik rejestruje je jako serwer MCP w procesie bez znajomości planera, z automatycznym zatwierdzaniem.
- [ ] Wywołanie narzędzia: pośrednik odsyła je z identyfikatorem, serwer obsługuje je wspólnym wywołaniem zwrotnym i zwraca wynik (tekst, blok pliku albo błąd) w odpowiedzi.
- [ ] Stany w czacie („szukam miejsc na mapie…”, „czytam plik…”) i zdarzenia propozycji pojawiają się jak przy API.
- [ ] Źródła z WebSearch dołączane do odpowiedzi, jeśli Agent SDK je zwraca.
- [ ] Test opcji SDK obejmuje narzędzia planera z zadania; test drogi `local` z udawanym pośrednikiem: wywołanie narzędzia trafia do obsługi, a jej wynik wraca do pośrednika.
- [ ] Ręcznie: „ułóż dzień” daje propozycje do zatwierdzenia; odczyt PDF-u biletu działa.
