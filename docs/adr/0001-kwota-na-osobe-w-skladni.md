# Kwota na osobę jako `/os` w składni kwoty, nie osobne pole karty

Kwoty żyją w treści karty (`/+20 EUR`) i są liczone z tekstu przy każdym odczycie, więc „na osobę” zapisujemy tam samo: `/+20 EUR/os`. Sumy mnożą takie kwoty przez **podróżnych** wyjazdu (`trips.travelers`, domyślnie 2); kwota bez `/os` jest za całość, dzięki czemu stare karty liczą się bez zmian. Działa tak samo przy wpisywaniu ręcznym i od AI, jest widoczne w treści, eksporcie i linku dla rodziny, a każda kwota w karcie z kilkoma kwotami ma swój znacznik.

## Considered Options

- **Pole karty „kwota na osobę”** — odrzucone: karta może mieć kilka kwot (bilet na osobę, parking za całość), a jedno pole dotyczyłoby wszystkich naraz; rozjechałoby się też z tekstem, który jest źródłem kwot.
- **AI wpisuje kwotę za wszystkich** — odrzucone: cena z kasy jest na osobę i po zmianie liczby podróżnych trzeba by przeliczać karty.
- **Liczba podróżnych na dzień** — odrzucone na razie: wyjątek (ktoś dojeżdża na kilka dni) wpisuje się jako kwotę za całość.
