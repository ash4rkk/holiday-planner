# 01: Porządki — wspólne wejście do AI

**What to build:** Czat, import i nazwy miejsc wykonują turę AI przez jedno wspólne wejście (wykonawca tury z drogą `api`), a obsługa narzędzi czatu (propozycje kart z geokodowaniem, propozycje zmian, sprawdzenie miejsca, odczyt pliku) jest jednym wywołaniem zwrotnym w trasie czatu. Dla osoby nic się nie zmienia: te same odpowiedzi, stany, limit, cache i koszty. To przygotowanie pod drugą drogę (lokalny Claude). Spec: [../spec.md](../spec.md), sekcja „Wspólne wejście do AI”.

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] Jedno wejście przyjmuje model, poziom rozumowania, prompt systemowy (z częściami do cache), narzędzia, wiadomości, opcjonalny schemat wyniku i wywołania zwrotne (tekst, stan, narzędzie, przerwanie); zwraca tekst, ustrukturyzowany wynik, źródła, powód końca, zużycie i źródło `api`.
- [ ] Pętla rund czatu przeniesiona bez zmian zachowania: limit przed każdą rundą z szacunkiem wejścia, `pause_turn`, odmowa, ucięcie, zapasowy model, zapis zużycia, źródła z wyszukiwania.
- [ ] Import i nazwy miejsc korzystają z tego samego wejścia ze schematem wyniku (z zachowaniem obecnych limitów czasu, braku ponowień i zapisu zużycia przy przerwaniu).
- [ ] Obsługa narzędzi czatu nie zależy od drogi (dostaje nazwę i wejście, zwraca wynik narzędzia).
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` przechodzą; test tury czatu i test narzędzi bez zmian w oczekiwaniach.
- [ ] Ręcznie: pytanie w czacie z propozycją karty, import zdjęcia i udostępnienie miejsca działają jak przed zmianą.

## Comments

- 2026-12-16: zrobione na gałęzi `lokalny-claude` (commit „One AI entry…”). Wejście: `apps/web/lib/ai/runner.ts` (`runTurn`, droga `api` = `runApiTurn`); narzędzia czatu w `handleTool` w `app/api/ai/chat/route.ts`; import i nazwy miejsc przez `runTurn` ze schematem. `pnpm test`, `typecheck`, `lint` przechodzą. **Ręcznie jeszcze nie sprawdzone** (czat z propozycją, import zdjęcia, udostępnienie miejsca).
