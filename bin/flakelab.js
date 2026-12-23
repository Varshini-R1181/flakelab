#!/usr/bin/env node
import { resolve } from 'node:path'
import { runBatch } from '../src/omega-workflow.js'
import { runFix } from '../src/fix-workflow.js'

function option(args, name, fallback) {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}

function usage() {
  console.log('FlakeLab Omega workflow\n  node bin/flakelab.js run --repo . [--seeds 1-50] [--7hr]\n  node bin/flakelab.js resume --repo . [--seeds 1-50] [--7hr]\n  node bin/flakelab.js fix --repo . [--max-attempts 2]')
}

function seedsFrom(value) {
  const match = /^(\d+)-(\d+)$/.exec(value)
  if (!match) throw new Error(`Invalid seed range: ${value}; expected START-END`)
  const start = Number(match[1])
  const end = Number(match[2])
  if (start < 0 || end < start || end - start > 10000) throw new Error('Seed range must be non-negative and no larger than 10001 seeds')
  return Array.from({ length: end - start + 1 }, (_, index) => start + index)
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === 'help' || !command) return usage()
  if (command !== 'run' && command !== 'resume' && command !== 'fix') throw new Error(`Unknown command: ${command}`)
  const repo = resolve(option(args, '--repo', '.'))
  const seeds = seedsFrom(option(args, '--seeds', args.includes('--7hr') ? '1-15' : '1-50'))
  const sevenHours = args.includes('--7hr')
  const delayMs = sevenHours ? 30 * 60 * 1000 : Number(option(args, '--delay-ms', '0'))
  const runsDir = resolve(repo, 'runs')
  if (command === 'fix') {
    const maxAttempts = Number(option(args, '--max-attempts', '2'))
    const result = await runFix({ repo, runsDir, maxAttempts })
    console.log(`fix: seed=${result.seed} fixResult=${JSON.stringify(result.fixResult)} verifyResult=${JSON.stringify(result.verifyResult)}`)
    return
  }
  const result = await runBatch({ repo, seeds, runsDir, resume: command === 'resume', checkpointDelayMs: delayMs })
  console.log(`${command}: ${result.results.length} seeds completed; report: ${resolve(repo, 'runs/MORNING_REPORT.md')}`)
}

main().catch((error) => {
  console.error(`FlakeLab: ${error.message}`)
  process.exitCode = 1
})
