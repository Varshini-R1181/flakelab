import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { buildCapsule } from '../src/capsule.js'

test('confirms a failing seed by rerunning it', async () => {
  const runsDir = mkdtempSync(join(tmpdir(), 'capsule-'))
  writeFileSync(join(runsDir, 'state.json'), JSON.stringify({ results: [{ seed: 1, status: 'passed' }, { seed: 3, status: 'failed' }] }))
  try {
    expect(await buildCapsule({ repo: process.cwd(), runsDir, times: 2 })).toEqual([{ seed: 3, failed: 2 }])
  } finally {
    rmSync(runsDir, { recursive: true, force: true })
  }
}, 120000)
