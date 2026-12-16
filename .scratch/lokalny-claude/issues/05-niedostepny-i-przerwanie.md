# 05: Gdy lokalnego Claude nie ma albo się rozłączy

**What to build:** Przy włączonym przełączniku nic nie idzie po cichu przez API. Gdy komputer nie jest połączony, rozłączy się w trakcie albo skończy się limit subskrypcji, czat pokazuje jasny błąd z przyciskiem „ponów przez API” (jednorazowo, bez wyłączania przełącznika), a tekst, który już przyszedł, zostaje. Przerwanie odpowiedzi przez osobę zatrzymuje też zadanie na komputerze. Lokalny Claude robi najwyżej 2 zadania naraz. Spec: [../spec.md](../spec.md), sekcje „Wybór drogi”, „Kolejka i trasy dla pośrednika”.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Brak połączenia przy pytaniu → błąd „lokalny Claude niepołączony” z „ponów przez API”, bez wywołania API.
- [ ] Zadanie nieodebrane w ok. 30 s albo bez zdarzeń przez dłuższy czas → błąd „rozłączony”; tekst częściowy zostaje w zapisanej odpowiedzi.
- [ ] Pośrednik zgłasza błędy z rodzajem (limit subskrypcji, logowanie, inny) i czat pokazuje właściwy komunikat.
- [ ] „Ponów przez API” zadaje to samo pytanie jednorazowo drogą `api`.
- [ ] Zatrzymanie odpowiedzi dociera do pośrednika, który przerywa zapytanie do Agent SDK.
- [ ] Najwyżej 2 zadania równolegle u pośrednika, kolejne czekają w kolejności; zasada „jedna odpowiedź naraz na wyjazd” bez zmian.
- [ ] Testy z udawanym pośrednikiem dla każdego z powyższych przypadków.
- [ ] Ręcznie: wyłączenie programu w trakcie odpowiedzi → błąd z przyciskiem; ponowienie przez API działa.
