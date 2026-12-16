import { readConfig } from './config'
import { log } from './log'
import { runLoop } from './loop'
import { FatalError, Planer } from './planer'

// Lokalny Claude: `pnpm local-claude` w repo (WSL), na istniejącym `claude login`. Łączy się sam
// z planerem i odpowiada z subskrypcji, w granicach tego, co daje planer (docs/deploy.md).

const config = readConfig()
if ('error' in config) {
  log.warn(`${config.error} — uzupełnij apps/claude-bridge/.env (wzór: .env.example)`)
  process.exit(2)
}

const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    log.info('kończę…')
    stop.abort()
    // Długie zapytanie o zadanie może jeszcze chwilę wisieć — nie czekamy na nie.
    setTimeout(() => process.exit(0), 2000).unref()
  })

log.info(`lokalny Claude → ${config.url}`)
try {
  await runLoop(new Planer(config), stop.signal)
} catch (error) {
  log.warn(error instanceof FatalError ? error.message : String(error))
  process.exit(1)
}
