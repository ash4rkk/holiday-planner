/**
 * Pytania wielokrokowe: te, które aplikacja wysyła sama („ułóż dzień”, „plan B”, „sprawdź
 * godziny”), i te same prośby napisane ręcznie — dostają głębsze rozumowanie (`effort: medium`).
 * Granice słów liczone po literach Unicode: `\b` w JS zna tylko ASCII, więc po „ż” w „ułóż” nie
 * widział końca słowa i „ułóż dzień” szło jak zwykłe pytanie.
 */
const PLANNING =
  /(?<![\p{L}\p{N}])(ułóż|uloz|rozplanuj|plan b|sprawdź godziny|sprawdz godziny)(?![\p{L}\p{N}])/iu

export function isPlanningQuestion(message: string): boolean {
  return PLANNING.test(message)
}
