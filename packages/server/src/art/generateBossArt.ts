import 'dotenv/config'
import { generateBossArt, BOSS_ART_ENDPOINT } from './falArt.js'

// Usage (from packages/server):
//   pnpm art:boss "a molten lava golem boss, pixel art, front facing" --confirm
// Without --confirm it only prints what it would send. Each confirmed run is a billable fal job.

const args = process.argv.slice(2)
const confirm = args.includes('--confirm')
const opaque = args.includes('--opaque')
const prompt = args.filter((a) => !a.startsWith('--')).join(' ').trim()

if (!prompt) {
  console.error('Give a prompt, e.g. pnpm art:boss "frost wyrm boss, pixel art" --confirm')
  process.exit(1)
}

console.log(`Endpoint: ${BOSS_ART_ENDPOINT}`)
console.log(`FAL_KEY: ${process.env.FAL_KEY ? 'present' : 'absent'}`)
console.log(`Prompt: ${prompt}`)
console.log(`Background: ${opaque ? 'opaque' : 'transparent'}`)

if (!confirm) {
  console.log('Dry run. Add --confirm to send this billable request.')
  process.exit(0)
}

const result = await generateBossArt({ prompt, transparent: !opaque }, (id) =>
  console.log(`Queued request ${id}. Do not re-run if this stalls; check the request id instead.`),
)
console.log(JSON.stringify(result, null, 2))
