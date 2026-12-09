/**
 * Powitania na „dziś”: „cześć” i „dzień dobry” po polsku na przemian z tymi samymi słowami
 * w języku kraju wyjazdu (kod ISO jak w `trips.country`). Nieznany kraj = tylko polskie.
 */
const LOCAL: Record<string, readonly [hello: string, goodDay: string]> = {
  AT: ['servus', 'grüß gott'],
  BE: ['hallo', 'bonjour'],
  BG: ['здравей', 'добър ден'],
  CH: ['grüezi', 'bonjour'],
  CY: ['γεια σου', 'καλημέρα'],
  CZ: ['ahoj', 'dobrý den'],
  DE: ['hallo', 'guten Tag'],
  DK: ['hej', 'god dag'],
  EE: ['tere', 'tere päevast'],
  ES: ['hola', 'buenos días'],
  FI: ['moi', 'hyvää päivää'],
  FR: ['salut', 'bonjour'],
  GB: ['hi', 'good morning'],
  GR: ['γεια σου', 'καλημέρα'],
  HR: ['bok', 'dobar dan'],
  HU: ['szia', 'jó napot'],
  IE: ['hi', 'dia duit'],
  IS: ['hæ', 'góðan daginn'],
  IT: ['ciao', 'buongiorno'],
  JP: ['やあ', 'こんにちは'],
  LT: ['labas', 'laba diena'],
  LU: ['moien', 'gudden Dag'],
  LV: ['sveiks', 'labdien'],
  ME: ['zdravo', 'dobar dan'],
  MT: ['bonġu', 'bonġu'],
  NL: ['hoi', 'goedendag'],
  NO: ['hei', 'god dag'],
  PT: ['olá', 'bom dia'],
  RO: ['salut', 'bună ziua'],
  RS: ['zdravo', 'dobar dan'],
  SE: ['hej', 'god dag'],
  SI: ['živjo', 'dober dan'],
  SK: ['ahoj', 'dobrý deň'],
  TR: ['merhaba', 'iyi günler'],
  UA: ['привіт', 'добрий день'],
  US: ['hi', 'good morning'],
}

/** Kolejność: cześć → lokalne „cześć” → dzień dobry → lokalne „dzień dobry”. */
export function greetings(country?: string): string[] {
  const local = country ? LOCAL[country.toUpperCase()] : undefined
  if (!local) return ['cześć', 'dzień dobry']
  return ['cześć', local[0], 'dzień dobry', local[1]]
}
