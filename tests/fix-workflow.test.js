import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test, beforeEach, afterEach } from 'vitest'
import { runFix } from '../src/fix-workflow.js'

const repo = process.cwd()
let runsDir

function writeState(failedSeeds) {
  const results = []
  for (const seed of [3, 9, 12]) {
    results.push({ seed, status: failedSeeds.includes(seed) ? 'failed' : 'passed' })
  }
  writeFileSync(join(runsDir, 'state.json'), JSON.stringify({ repo, results }))
}

beforeEach(() => {
  mkdirSync(join(repo, 'runs'), { recursive: true })
  runsDir = mkdtempSync(join(tmpdir(), 'flakelab-fix-'))
  writeState([3, 9])
})

afterEach(() => {
  rmSync(runsDir, { recursive: true, force: true })
})

describe('fixer with fake Tirion', () => {
  test('fixes on first attempt when tirion succeeds and test passes', async () => {
    const tirionCalls = []
    const runTirion = async (prompt) => {
      tirionCalls.push(prompt)
      return { ok: true, stdout: 'fixed the shared state setup', stderr: '', code: 0 }
    }
    const runCommand = (cmd, args, options = {}) => {
      if (cmd === process.execPath && args.some((a) => a.includes('vitest.mjs'))) {
        return { ok: true, status: 'passed', stdout: 'passed', stderr: '', code: 0 }
      }
      if (cmd === 'git') {
        return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
      }
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand })
    expect(result.seed).toBe(3)
    expect(result.fixResult.fixed).toBe(true)
    expect(result.fixResult.blocked).toBe(false)
    expect(tirionCalls.length).toBe(1)
    expect(tirionCalls[0]).toContain('Do NOT weaken or delete any assertions')
  })

  test('records blocked when tirion is unavailable (ENOENT)', async () => {
    const runTirion = async (prompt) => {
      return { ok: false, stdout: '', stderr: '', code: null, error: { code: 'ENOENT' } }
    }
    const runCommand = (cmd, args, options = {}) => {
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand })
    expect(result.seed).toBe(3)
    expect(result.fixResult.blocked).toBe(true)
    expect(result.fixResult.reason).toBe('model_unavailable')
  })

  test('records blocked when tirion returns non-zero with no executable error', async () => {
    const runTirion = async (prompt) => {
      return { ok: false, stdout: '', stderr: 'tirion not found', code: 127, error: { code: 'ENOENT' } }
    }
    const runCommand = (cmd, args, options = {}) => {
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand })
    expect(result.fixResult.blocked).toBe(true)
  })

  test('fails after max attempts when tirion succeeds but test still fails', async () => {
    const runTirion = async (prompt) => {
      return { ok: true, stdout: 'attempted fix', stderr: '', code: 0 }
    }
    const runCommand = (cmd, args, options = {}) => {
      if (cmd === process.execPath && args.some((a) => a.includes('vitest.mjs'))) {
        return { ok: false, status: 'failed', stdout: 'test failed', stderr: '', code: 1 }
      }
      if (cmd === 'git') {
        return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
      }
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand })
    expect(result.seed).toBe(3)
    expect(result.fixResult.fixed).toBe(false)
    expect(result.fixResult.blocked).toBe(false)
    expect(result.fixResult.reason).toBe('max_attempts_reached')
    expect(result.fixResult.attempts).toBe(2)
  })

  test('succeeds on second attempt when first tirion fix does not make test pass', async () => {
    let attempt = 0
    const runTirion = async (prompt) => {
      attempt++
      return { ok: true, stdout: `fix attempt ${attempt}`, stderr: '', code: 0 }
    }
    let vitestCall = 0
    const runCommand = (cmd, args, options = {}) => {
      if (cmd === process.execPath && args.some((a) => a.includes('vitest.mjs'))) {
        vitestCall++
        return { ok: vitestCall === 2, status: vitestCall === 2 ? 'passed' : 'failed', stdout: '', stderr: '', code: vitestCall === 2 ? 0 : 1 }
      }
      if (cmd === 'git') {
        return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
      }
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand })
    expect(result.seed).toBe(3)
    expect(result.fixResult.fixed).toBe(true)
    expect(result.fixResult.attempts).toBe(2)
  })
})

describe('verifier', () => {
  test('opens draft PR only when all failing seeds pass', async () => {
    const runTirion = async () => ({ ok: true, stdout: '', stderr: '', code: 0 })
    const runCommand = (cmd, args, options = {}) => {
      if (cmd === process.execPath && args.some((a) => a.includes('vitest.mjs'))) {
        return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
      }
      if (cmd === 'git') {
        return { ok: true, status: 'passed', stdout: 'fix/seed-3', stderr: '', code: 0 }
      }
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }
    const ghCalls = []
    const runGh = (args) => {
      ghCalls.push(args)
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand, runGh })
    expect(result.verifyResult.allPassed).toBe(true)
    expect(result.verifyResult.prOpened).toBe(true)
    expect(ghCalls.length).toBe(1)
    expect(ghCalls[0]).toContain('--draft')
    expect(ghCalls[0]).toContain('--base')
    expect(ghCalls[0]).toContain('main')
    expect(ghCalls[0]).not.toContain('--merge')
  })

  test('does not open PR when some seeds still fail', async () => {
    const runTirion = async () => ({ ok: true, stdout: '', stderr: '', code: 0 })
    let vitestCall = 0
    const runCommand = (cmd, args, options = {}) => {
      if (cmd === process.execPath && args.some((a) => a.includes('vitest.mjs'))) {
        vitestCall++
        return { ok: vitestCall === 1, status: vitestCall === 1 ? 'passed' : 'failed', stdout: '', stderr: '', code: vitestCall === 1 ? 0 : 1 }
      }
      if (cmd === 'git') {
        return { ok: true, status: 'passed', stdout: 'fix/seed-3', stderr: '', code: 0 }
      }
      return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 }
    }
    const ghCalls = []
    const runGh = (args) => { ghCalls.push(args); return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 } }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand, runGh })
    expect(result.verifyResult.allPassed).toBe(false)
    expect(result.verifyResult.prOpened).toBe(false)
    expect(ghCalls.length).toBe(0)
  })

  test('does not open PR when there are no failing seeds', async () => {
    writeState([])
    const runTirion = async () => ({ ok: true, stdout: '', stderr: '', code: 0 })
    const runCommand = () => ({ ok: true, status: 'passed', stdout: '', stderr: '', code: 0 })
    const ghCalls = []
    const runGh = (args) => { ghCalls.push(args); return { ok: true, status: 'passed', stdout: '', stderr: '', code: 0 } }

    const result = await runFix({ repo, runsDir, maxAttempts: 2, runTirion, runCommand, runGh })
    expect(result.seed).toBeNull()
    expect(result.message).toBe('No failing seeds to fix')
    expect(ghCalls.length).toBe(0)
  })
})
