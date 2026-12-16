# 08: Wdrożenie — token Cloudflare i dokumentacja

**What to build:** Lokalny Claude na komputerze łączy się z planerem na produkcji. Osoba ma instrukcję krok po kroku do założenia tokenu serwisowego Cloudflare Access dla ścieżek pośrednika, sekret jest w env serwera, a dokumentacja opisuje uruchamianie, wyłączanie i usuwanie funkcji. Spec: [../spec.md](../spec.md), „Further Notes”; ADR [0002](../../../docs/adr/0002-lokalny-claude.md).

**Blocked by:** 02

**Status:** ready-for-human

- [ ] Instrukcja (np. kreator) zakładania tokenu serwisowego Access i polityki Service Auth tylko dla ścieżek pośrednika.
- [ ] `LOCAL_CLAUDE_SECRET` w `.env.example` i w env serwera; zmienne pośrednika opisane.
- [ ] `docs/deploy.md`: jak włączyć, jak wyłączyć (usunięcie sekretu), co zrobić przy zmianie zasad Anthropic.
- [ ] `CLAUDE.md`: wpis w „Stan” i pułapka o kolejce w pamięci procesu (jedna replika web).
- [ ] Sprawdzone: program na komputerze łączy się z produkcją, kropka „połączony” na telefonie.
