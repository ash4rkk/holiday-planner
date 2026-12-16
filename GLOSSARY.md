# Planer wakacji

Prywatny planer dla dwóch osób: każdy wyjazd to zbiór kart z miejscami, notatkami i plikami, ułożonych w dni.

## Wyjazd

**Wyjazd**:
Nazwany zakres **dni** z **kartami**, wspólny dla obu **osób**.
_Avoid_: podróż, wycieczka, trip

**Osoba**:
Jedna z dwóch osób, które planują razem.
_Avoid_: użytkownik, konto

**Profil**:
Wybór, którą **osobą** jest się na danym urządzeniu.
_Avoid_: konto, login

**Udostępnienie**:
Miejsce wysłane z Map Google do planera, które staje się **pomysłem** w wybranym **wyjeździe**.
_Avoid_: skrzynka, inbox

**Link dla rodziny**:
Podgląd **wyjazdu** tylko do odczytu, wysyłany osobom spoza planera.
_Avoid_: udostępnij wyjazd, share link

## Widoki

**Tablica**:
Widok **wyjazdu**, w którym **karty** leżą swobodnie na płaszczyźnie, w **ramkach dni**.
_Avoid_: board, płótno

**Lista**:
Widok **wyjazdu**, w którym **karty** stoją po kolei w **dniach**, z godzinami i **dojazdami**.
_Avoid_: harmonogram, oś

**Mapa**:
Widok **wyjazdu** z miejscami **kart** i **trasą dnia**.
_Avoid_: mapka

**Dziś**:
Widok bieżącego **dnia** w czasie **wyjazdu**.
_Avoid_: Pulpit, dashboard

## Karty

**Karta**:
Jedna rzecz w wyjeździe: miejsce, nocleg, jedzenie, transport albo notatka.
_Avoid_: kafelek, wpis, element, event

**Ramka dnia**:
Obrys **dnia** na **Tablicy**; ramki powstają same dla każdego dnia od pierwszego do ostatniego dnia **wyjazdu**, a dzień spoza wyjazdu dostaje ramkę z ostrzeżeniem tylko wtedy, gdy leży w nim **karta**.
_Avoid_: ramka-grupa, event, kolumna

**Karta główna**:
**Karta**, która ma **warianty** i jako jedyna z nich ma dzień i może być **w planie**.
_Avoid_: oryginał, wybrana

**Wariant**:
**Karta** bez dnia będąca alternatywą dla **karty głównej**; wybranie wariantu zamienia je miejscami.
_Avoid_: opcja, alternatywa

**Szablon**:
**Karta** zapisana do ponownego użycia w innych **wyjazdach**.
_Avoid_: wzór, gotowiec

**Status karty**:
Czy rzecz z **karty** trzeba zarezerwować: „do rezerwacji” albo „zarezerwowane”; brak statusu znaczy, że nie trzeba niczego załatwiać.
_Avoid_: stan rezerwacji

**Pomysł**:
**Karta** bez dnia, która nie jest **przypięta**, nie jest **wariantem** ani **szkicem**.
_Avoid_: karta bez daty, nieprzypisana, backlog

**Przypięta**:
**Karta** z informacją ważną dla całego wyjazdu (bez dnia) albo dla jednego dnia (stoi na górze dnia), np. kontakt do biura podróży.
_Avoid_: przyklejona, wyróżniona

**W planie**:
Stan **karty**, która się liczy: ma dzień albo jest **przypięta**, i nie jest w **koszu**, **pominięta**, **wariantem** ani **szkicem**.
_Avoid_: aktywna, zaplanowana

**Pominięta**:
**Karta**, która zostaje w swoim dniu przekreślona, ale nie jest już **w planie**.
_Avoid_: anulowana, odwołana

**Rezerwacja**:
Czy do rzeczy z **karty** trzeba kupić bilet albo zarezerwować miejsce, gdzie to zrobić i do kiedy; czy już załatwione, mówi **status karty**.
_Avoid_: booking, bilety

**Kosz**:
Miejsce usuniętych **kart**, z którego można je przywrócić przez 30 dni.
_Avoid_: archiwum, usunięte

## Dojazdy i pieniądze

**Dojazd**:
Przejście lub przejazd między dwiema kolejnymi **kartami** dnia, z trybem, czasem i ewentualnie biletem.
_Avoid_: odcinek, przejazd, leg

**Trasa dnia**:
Wszystkie **dojazdy** jednego **dnia** razem.
_Avoid_: plan trasy

**Przerwa**:
Wolny czas między dwiema kolejnymi **kartami** dnia, po odjęciu **dojazdu**.
_Avoid_: luka, okienko, gap

**Przypomnienie**:
Powiadomienie ustawione na **karcie**, określony czas przed jej godziną.
_Avoid_: alert, alarm

**Czas wyjść**:
Powiadomienie liczone z **dojazdu**: kiedy trzeba ruszyć, żeby zdążyć na następną **kartę**.
_Avoid_: przypomnienie o wyjściu

**Kwota**:
Cena zapisana na **karcie**, w dowolnej walucie; pojedyncza albo jako **widełki**, za całość albo na osobę (wtedy liczy się razy **podróżni**).
_Avoid_: cena, koszt

**Podróżni**:
Ilu ludzi jedzie na dany **wyjazd**; domyślnie dwoje.
_Avoid_: osoby, uczestnicy

**Widełki**:
**Kwota** podana jako zakres „od–do”.
_Avoid_: przedział, szacunek

**Wydatki**:
Suma **kwot** kart **w planie**, przeliczona na złote.
_Avoid_: koszt, budżet

## Dni i urlop

**Dzień**:
Data w kalendarzu w czasie wyjazdu, do której należą **karty**.
_Avoid_: dzień wyjazdu, data

**Dzień urlopu**:
Dzień roboczy zużyty z puli urlopu jednej osoby: bez weekendów i świąt jej regionu.
_Avoid_: dzień wolny

**Region**:
Miejsce pracy **osoby** (Polska albo Brandenburgia), od którego zależą święta nieliczone jako **dni urlopu**.
_Avoid_: kraj, land

**Wydarzenie**:
Wpis z zewnętrznego kalendarza widoczny w planerze urlopów; nigdy nie jest **kartą**.
_Avoid_: event, termin

**Urlop**:
Ciągły zakres dni wolnych od pracy jednej **osoby** albo obu.
_Avoid_: okres urlopu, wolne

**Wspólny urlop**:
**Urlop** obu **osób** zapisany jako jeden, a nie dwa nakładające się urlopy.
_Avoid_: urlop razem

**Status urlopu**:
Czy urlop jest „zatwierdzony” czy „do zatwierdzenia”.
_Avoid_: zatwierdzenie, akceptacja

## AI

**Szkic**:
**Karta** zrobiona przez AI z importu zdjęcia albo PDF-u, która czeka na zatwierdzenie, poprawkę albo odrzucenie.
_Avoid_: draft, propozycja

**Propozycja**:
**Karta** albo zmiana zasugerowana w czacie, której nie ma w wyjeździe, dopóki osoba jej nie doda.
_Avoid_: sugestia, szkic AI

**Propozycja zmiany**:
**Propozycja** dotycząca istniejącej **karty**, z wartościami „było” z chwili, gdy AI ją zaproponowało.
_Avoid_: poprawka, edycja AI

**Lokalny Claude**:
Claude z subskrypcji na komputerze jednej z **osób**, który odpowiada zamiast API, gdy ten komputer jest połączony z planerem, i działa według tych samych zasad co AI planera.
_Avoid_: subskrypcja, bridge, most

**Nieaktualna propozycja zmiany**:
**Propozycja zmiany**, której **karta** zmieniła się w polach tej zmiany od chwili propozycji.
_Avoid_: konflikt, stara zmiana
