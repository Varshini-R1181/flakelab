import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { runBatch } from '../src/omega-workflow.js'

test('delayed run, then resume with nothing left to do', async () => {
  const repo = process.cwd()
  mkdirSync(join(repo, 'runs'), { recursive: true })
  const runsDir = mkdtempSync(join(tmpdir(), 'flakelab-'))
  try {
    await runBatch({ repo, runsDir, seeds: [1, 2], checkpointDelayMs: 10 })
    rmSync(join(runsDir, 'checkpoint.json'))
    const again = await runBatch({ repo, runsDir, seeds: [1, 2], resume: true })
    expect(again.results.map((row) => row.seed)).toEqual([1, 2])
    expect(again.resumed).toBe(true)
  } finally {
    rmSync(runsDir, { recursive: true, force: true })
  }
}, 120000)
