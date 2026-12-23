import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineHarness } from '@future-agi/omega-sdk'

export async function buildCapsule({ repo, runsDir, times = 5 }) {
  const root = resolve(repo)
  const { results } = JSON.parse(readFileSync(join(runsDir, 'state.json'), 'utf8'))
  const failing = results.filter((row) => row.status === 'failed')
  const vitest = join(root, 'node_modules/vitest')
  const version = JSON.parse(readFileSync(join(vitest, 'package.json'), 'utf8')).version
  const baseDir = join(root, 'runs/.omega-sandbox')
  mkdirSync(baseDir, { recursive: true })
  const harness = await defineHarness({ name: 'FlakeLab', sandbox: 'local', sandboxOptions: { baseDir } }).start()
  const rows = []
  try {
    for (const { seed } of failing.slice(0, 3)) {
      const agent = harness.defineAgentProcess({
        name: 'Reproducer',
        duty: 'Rerun one failing seed several times.',
        main: async (ctx) => {
          let failed = 0
          for (let i = 0; i < times; i++) {
            const receipt = await ctx.verify({
              command: process.execPath,
              args: [join(vitest, 'vitest.mjs'), 'run', '--root', root, '--config', join(root, 'demo/vitest.config.js'), '--sequence.seed', String(seed), '--reporter=dot']
            })
            if (receipt.status === 'failed') failed++
          }
          return { seed, failed }
        }
      })
      rows.push((await agent.start()).value)
    }
  } finally {
    await harness.stop()
  }
  const lines = [
    '# Repro Capsule', '',
    `Latest batch: ${failing.length} of ${results.length} seeds failed.`,
    `Environment: ${process.platform}, Node ${process.version}, Vitest ${version}`, '',
    ...rows.map((row) => `- Seed ${row.seed}: failed ${row.failed}/${times} reruns. Replay: \`npx vitest run --config demo/vitest.config.js --sequence.seed ${row.seed}\``),
    '', 'Not verified: root cause, fix, or behaviour on other machines.', ''
  ]
  writeFileSync(join(root, 'runs/REPRO_CAPSULE.md'), lines.join('\n'))
  return rows
}
