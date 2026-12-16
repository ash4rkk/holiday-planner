# 07: Nazwy miejsc przez lokalnego Claude

**What to build:** Przy włączonym przełączniku osoby, która udostępnia miejsce z Map Google, oryginalną nazwę miejsca ustala lokalny Claude (małym modelem). Gdy komputer nie jest połączony, ten krok jest pomijany: miejsce trafia do **pomysłów** bez pinezki, a ekran **udostępnienia** pokazuje dopisek „bez pinezki · lokalny Claude niepołączony”. Nic nie idzie przez API. Spec: [../spec.md](../spec.md), sekcje „Wybór drogi”, „Interfejs”.

**Blocked by:** 03, 05

**Status:** ready-for-agent

- [ ] Nazwa miejsca idzie drogą wybraną dla osoby, która udostępnia (także gdy rozwijanie dzieje się na serwerze bez widoku).
- [ ] `unavailable` → krok AI pominięty jak przy dzisiejszym błędzie AI; wynik rozwinięcia niesie powód, który ekran udostępnienia pokazuje jako dopisek.
- [ ] Wynik pamięci podręcznej nazw działa tak samo dla obu dróg; zużycie zapisane z właściwym `source`.
- [ ] Test wyboru drogi obejmuje nazwy miejsc; test drogi `local` z udawanym pośrednikiem dla ustrukturyzowanego wyniku nazwy.
- [ ] Ręcznie: udostępnienie przetłumaczonej nazwy przy włączonym komputerze daje pinezkę; przy wyłączonym — dopisek i brak pinezki.
