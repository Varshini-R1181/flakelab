import { resolve } from 'node:path'
import { checkRun } from '../src/alerts.js'

const runsDir = resolve(process.argv[2] ?? 'runs')
const last = {}
async function tick() {
  try {
    console.log(new Date().toISOString(), await checkRun({ runsDir, last }))
  } catch (error) {
    console.log('watch error:', error.message)
  }
}
await tick()
setInterval(tick, 5 * 60 * 1000)
