# 02: Lokalny Claude się łączy

**What to build:** Osoba uruchamia na komputerze `pnpm local-claude` (nowa aplikacja w monorepo, na istniejącym `claude login`), a program sam łączy się z planerem i czeka na zadania. W ustawieniach AI każda osoba widzi przełącznik „lokalny Claude” (zapisany dla jej profilu na serwerze) i kropkę „połączony / niepołączony”. Bez sekretu w env serwera planer wygląda i działa dokładnie jak dziś. Spec: [../spec.md](../spec.md), sekcje „Wybór drogi”, „Ustawienie na profil”, „Kolejka i trasy dla pośrednika”, „Pośrednik na komputerze”.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Trasy pośrednika: długie zapytanie o zadanie (ok. 25 s) z nagłówkiem sekretu `LOCAL_CLAUDE_SECRET` porównywanym w stałym czasie; zły albo brak sekretu = odmowa; trasy nie zależą od `x-user-email`.
- [ ] Kolejka zadań w pamięci procesu web; „połączony” = pośrednik widziany w ostatnich ok. 40 s.
- [ ] Program na komputerze: konfiguracja z env (adres planera, sekret, token serwisowy Access), pętla zapytań, ponowne łączenie z narastającą przerwą, krótki dziennik w terminalu.
- [ ] Ustawienie na profil w istniejącej tabeli ustawień aplikacji (jeden klucz, mapa imię profilu → włączony), bez nowej tabeli; przełącznik i kropka w ustawieniach AI tylko, gdy sekret jest ustawiony.
- [ ] Czysta funkcja wyboru drogi (ustawienie, połączenie, rodzaj zadania, jednorazowe „przez API”, czy funkcja skonfigurowana) → `api` | `local` | `unavailable`, z testem tabelkowym: przy włączonym lokalnym Claude i braku połączenia nigdy `api` bez wyraźnego „przez API”; bez sekretu zawsze `api`.
- [ ] Test kolejki z udawanym pośrednikiem: odbiór zadania, odświeżanie „połączony”, wygaśnięcie po ciszy, odmowa przy złym sekrecie.
- [ ] Ręcznie lokalnie: start programu → kropka „połączony”; zatrzymanie → po chwili „niepołączony”.
