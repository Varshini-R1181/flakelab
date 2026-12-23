import { resolve } from 'node:path'
import { buildCapsule } from '../src/capsule.js'

await buildCapsule({ repo: '.', runsDir: resolve(process.argv[2] ?? 'runs') })
console.log('Wrote runs/REPRO_CAPSULE.md')
