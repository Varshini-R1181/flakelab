import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { checkRun, post } from '../src/alerts.js'

test('sends a summary, then one stall alert', async () => {
  const runsDir = mkdtempSync(join(tmpdir(), 'alerts-'))
  writeFileSync(join(runsDir, 'run.log'), 'x')
  writeFileSync(join(runsDir, 'state.json'), JSON.stringify({ results: [{ seed: 1, status: 'failed' }] }))
  const sent = []
  const send = async (url, message) => { sent.push(message); return true }
  const last = {}
  expect(await checkRun({ runsDir, last, send, env: {} })).toBe('ok')
  const later = Date.now() + 60 * 60 * 1000
  expect(await checkRun({ runsDir, last, send, env: {}, now: later })).toBe('stalled')
  await checkRun({ runsDir, last, send, env: {}, now: later })
  expect(sent).toEqual([undefined, 'FlakeLab batch: 1 seeds, 1 failed', 'FlakeLab: no log activity for 35 minutes'])
  rmSync(runsDir, { recursive: true })
})

test('post reports success and failure', async () => {
  expect(await post('', 'x')).toBe(false)
  expect(await post('u', 'x', async () => ({ ok: true }))).toBe(true)
  expect(await post('u', undefined, async () => { throw new Error('offline') })).toBe(false)
})
