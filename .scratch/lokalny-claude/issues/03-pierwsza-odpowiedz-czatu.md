# 03: Pierwsza odpowiedź czatu od lokalnego Claude

**What to build:** Osoba z włączonym przełącznikiem (i połączonym komputerem) pyta w czacie, a odpowiedź przychodzi od lokalnego Claude, na bieżąco, z tym samym promptem, kontekstem wyjazdu, faktami dnia i historią rozmowy co na API. Lokalny Claude od pierwszego zadania jest zamknięty w zasadach planera. Przy odpowiedzi jest znaczek źródła, a w ustawieniach AI licznik odpowiedzi lokalnego Claude poza limitem miesięcznym. Na tym etapie bez narzędzi planera (zadanie 04). Spec: [../spec.md](../spec.md), sekcje „Historia rozmowy dla lokalnego Claude”, „Pośrednik na komputerze”, „Koszty i limit”, „Interfejs”.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] Droga `local` we wspólnym wejściu: zadanie do kolejki, przyrosty tekstu i wynik końcowy od pośrednika trafiają do tych samych wywołań zwrotnych co przy API; odpowiedź dokańcza się i zapisuje w tle jak dziś.
- [ ] Zasady planera w czystej funkcji „zadanie → opcje Agent SDK” z testem: prompt planera jako własny prompt, `settingSources: []`, z wbudowanych narzędzi tylko WebSearch i WebFetch, reszta wyłączona, model i poziom rozumowania z zadania, przyrosty tekstu włączone, pusty tymczasowy katalog roboczy.
- [ ] Historia rozmowy (te same wiadomości i notatki o decyzjach co dla API) jako zapis w jednej wiadomości, przed bieżącym pytaniem z faktami dnia — czysta funkcja z testem.
- [ ] Migracja addytywna: `ai_usage.source` (`api` | `local`, domyślnie `api`); odpowiedzi lokalne z kosztem 0; limit miesięczny liczy tylko `api`.
- [ ] Znaczek źródła przy odpowiedzi w czacie (także po ponownym wczytaniu rozmowy); przełącznik z kropką połączenia w czacie; licznik lokalnych odpowiedzi w ustawieniach AI.
- [ ] Test drogi `local` z udawanym pośrednikiem: tekst dochodzi, wynik ma źródło `local`, zużycie zapisane z kosztem 0.
- [ ] Ręcznie: pytanie z telefonu przy włączonym komputerze dostaje odpowiedź od lokalnego Claude.
