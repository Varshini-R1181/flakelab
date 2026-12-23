import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { runBatch, reportText } from '../src/omega-workflow.js'

const repo = process.cwd()
let runsDir

beforeAll(() => {
  mkdirSync(join(repo, 'runs'), { recursive: true })
  runsDir = mkdtempSync(join(tmpdir(), 'flakelab-'))
})
afterAll(() => rmSync(runsDir, { recursive: true, force: true }))

test('runs seeds through Omega and resumes only the missing one', async () => {
  const first = await runBatch({ repo, runsDir, seeds: [1, 2, 3] })
  expect(first.results.map((row) => row.seed)).toEqual([1, 2, 3])

  const stateFile = join(runsDir, 'state.json')
  const state = JSON.parse(readFileSync(stateFile, 'utf8'))
  state.results.pop()
  writeFileSync(stateFile, JSON.stringify(state))
  rmSync(join(runsDir, 'checkpoint.json'))

  const second = await runBatch({ repo, runsDir, seeds: [1, 2, 3], resume: true })
  expect(second.results.map((row) => row.seed)).toEqual([1, 2, 3])
  expect(reportText(second.results, repo)).toContain('Seeds run: 3')
}, 120000)
