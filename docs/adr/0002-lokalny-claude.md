# Lokalny Claude jako pośrednik na komputerze, nie token subskrypcji na serwerze

AI planera może odpowiadać z subskrypcji Claude zamiast z płatnego API. Robi to **lokalny Claude**: proces z Agent SDK (`apps/claude-bridge`) uruchamiany ręcznie na komputerze osoby, zalogowany jej własnym `claude login`. Sam pyta serwer o zadania i odsyła wyniki, a prompt, narzędzia i ich wykonanie zostają na serwerze. Regulamin Anthropic (Claude Code, „Legal and compliance”, stan z grudnia 2026) przeznacza logowanie z planów Pro/Max do zwykłego, indywidualnego korzystania z Claude Code i Agent SDK. Zabrania przy tym przechowywania tokenów sesji claude.ai i pośredniczenia nimi poza oficjalnym logowaniem, a zasady te potrafią się zmienić z dnia na dzień. Dlatego funkcja jest odcięta tak, żeby dało się ją usunąć w całości: pośrednik, `lib/ai/local/`, `app/api/ai/local/`, jedna gałąź w wyborze wykonawcy AI i jedno ustawienie na profil. Bez nowych tabel; w bazie zostaje tylko `ai_usage.source`.

## Considered Options

- **Token OAuth subskrypcji (`claude setup-token`) w env serwera i wywołania z serwera** — odrzucone: to przechowywanie danych logowania i wysyłanie przez nie zapytań w imieniu osób, czego regulamin wprost zabrania. Działałoby też 24/7, czyli daleko od „zwykłego, indywidualnego korzystania”.
- **Pośrednik jako kontener na serwerze** — odrzucone z tego samego powodu; kod pośrednika tego nie wyklucza, ale nie jest tak wdrażany.
- **Przeglądarka rozmawia z `localhost`** — odrzucone: działałoby tylko w karcie na tym komputerze, a odpowiedź czatu ma się dokańczać w tle (`chat-runs.ts`).
- **Claude Code w terminalu z dostępem do bazy** — od tego zaczęło się pytanie: bez zasad AI planera (propozycje do zatwierdzenia, ten sam prompt i narzędzia) nie ma pewności, co zmieni.

## Consequences

- Gdy lokalny Claude jest włączony, a pośrednika nie ma (albo skończył się limit), nic nie idzie po cichu przez API. Czat pokazuje błąd z „ponów przez API”, import czeka w kolejce z „przez API”, a nazwa miejsca jest pomijana (miejsce bez pinezki).
- Odpowiedzi lokalnego Claude mają koszt 0 i nie liczą się do limitu miesięcznego.
