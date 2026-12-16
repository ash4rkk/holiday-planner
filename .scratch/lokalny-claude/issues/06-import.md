# 06: Import przez lokalnego Claude

**What to build:** Przy włączonym przełączniku import zdjęcia albo PDF-u do **szkicu** idzie przez lokalnego Claude (plik jako blok treści, wynik według tego samego schematu co na API). Gdy komputer nie jest połączony, szkic czeka w kolejce z dopiskiem „czeka na lokalnego Claude” i przyciskiem „przez API”, a po połączeniu import rusza sam. Przy szkicu widać, czym go odczytano. Spec: [../spec.md](../spec.md), sekcje „Wybór drogi”, „Interfejs”.

**Blocked by:** 03, 05

**Status:** ready-for-agent

- [ ] Zadanie importu zawiera plik jako blok treści i schemat wyniku; pośrednik przekazuje schemat jako `outputFormat` typu `json_schema` i odsyła ustrukturyzowany wynik.
- [ ] Wynik przechodzi przez tę samą walidację pól co przy API (daty, godziny, kwota, przyjazd transportu, geokodowanie).
- [ ] `unavailable` przy imporcie: odpowiedź, po której kolejka w telefonie trzyma szkic jako „czeka na lokalnego Claude” (bez zużywania ponowień) i ponawia, gdy lokalny Claude jest połączony.
- [ ] Przycisk „przez API” przy czekającym imporcie wysyła go jednorazowo drogą `api`.
- [ ] Znaczek źródła przy szkicu; zużycie zapisane z właściwym `source`.
- [ ] Test drogi `local` z udawanym pośrednikiem dla ustrukturyzowanego wyniku; test wyboru drogi obejmuje import.
- [ ] Ręcznie: import zdjęcia przy wyłączonym komputerze czeka, po starcie programu szkic się pojawia.
