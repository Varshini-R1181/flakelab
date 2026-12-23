import * as fsx from 'node:fs'
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineHarness } from '@future-agi/omega-sdk'

const stateFile = (dir) => resolve(dir, 'state.json')
const blockedFile = (dir) => resolve(dir, 'blocked.json')

const atomicJson = (path, value) => {
  const temporary = `${path}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(temporary, path)
}

const logEvent = (dir, event) => appendFileSync(resolve(dir, 'run.log'), `${JSON.stringify({ timestamp: new Date().toISOString(), ...event })}\n`)

// ---- command execution (overridable in tests) ----

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options })
  return {
    ok: result.status === 0,
    status: result.status === 0 ? 'passed' : 'failed',
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    code: result.status,
    error: result.error
  }
}

function defaultRunTirion(prompt, timeoutMs) {
  const result = spawnSync('tirion', [
    '--prompt', prompt,
    '--format', 'result-json',
    '--ephemeral',
    '--timeout', String(Math.min(Math.floor(timeoutMs / 1000), 300))
  ], { encoding: 'utf8', timeout: timeoutMs })
  return {
    ok: result.status === 0,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    code: result.status,
    error: result.error
  }
}

function defaultRunGh(args, options = {}) {
  return runCommand('gh', args, options)
}

// ---- demo test runner ----

function runDemoTest(repo, seed, runCommand = globalRunCommand) {
  return runCommand(process.execPath, [
    resolve(repo, 'node_modules/vitest/vitest.mjs'),
    'run', '--root', repo,
    '--config', resolve(repo, 'demo/vitest.config.js'),
    '--sequence.seed', String(seed),
    '--reporter=dot'
  ], { cwd: repo })
}

const globalRunCommand = runCommand

function getFailingSeeds(runsDir) {
  try {
    const state = JSON.parse(readFileSync(stateFile(runsDir), 'utf8'))
    return state.results.filter((row) => row.status === 'failed').map((row) => row.seed)
  } catch {
    return []
  }
}

// ---- Fixer agent process ----

function fixerFor(harness, repo, runsDir, seed, maxAttempts, { runTirion = defaultRunTirion, runCommand: rc = globalRunCommand }) {
  const fixer = harness.defineAgentProcess({
    name: 'Fixer',
    duty: `Fix the root cause of the flaky demo test for sequence seed ${seed} in demo/ without weakening or deleting assertions, on a new branch.`,
    main: async (ctx) => {
      const branch = `fix/seed-${seed}`
      const blockedPath = blockedFile(runsDir)
      const currentBranch = rc('git', ['branch', '--show-current'], { cwd: repo }).stdout.trim() || 'main'

      try {
        const createBranch = rc('git', ['checkout', '-b', branch], { cwd: repo })
        if (!createBranch.ok) {
          ctx.log('failed to create branch', { branch, stderr: createBranch.stderr })
          return { seed, branch, fixed: false, blocked: false, reason: 'branch_creation_failed', output: createBranch.stderr }
        }

        let lastOutput = ''
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const prompt = `Fix the order-dependent flaky test in demo/order-flake.test.js that fails with Vitest sequence seed ${seed}. The test sets shared state in one test and consumes it in another; when Vitest shuffles test order, the consumer can run before the preparer. Fix the root cause in demo/ so the test passes reliably under any sequence seed. Do NOT weaken or delete any assertions. Do not modify the test's expect statements. Fix the shared state setup instead (e.g., initialize state before the describe block or use beforeEach). Make the minimal change to demo/ files only. Attempt ${attempt} of ${maxAttempts}. Prior output: ${lastOutput}`

          ctx.log('running tirion prompt', { attempt, seed })
          const tirionResult = await runTirion(prompt, 120000)

          if (!tirionResult.ok) {
            // tirion itself could not run (model/provider unavailable, storage, network, etc.):
            // record blocked and stop trying rather than burning attempts on an unavailable model.
            const blocked = {
              seed,
              branch,
              reason: 'model_unavailable',
              message: 'tirion --prompt could not be executed (model or provider unavailable)',
              timestamp: new Date().toISOString(),
              attempt,
              stderr: tirionResult.stderr || ''
            }
            mkdirSync(runsDir, { recursive: true })
            atomicJson(blockedPath, blocked)
            logEvent(runsDir, { event: 'fixer-blocked', seed, branch, reason: 'model_unavailable' })
            return { seed, branch, fixed: false, blocked: true, reason: 'model_unavailable' }
          }

          // Check if the test passes now
          const testResult = runDemoTest(repo, seed, rc)
          if (testResult.ok) {
            rc('git', ['add', 'demo/'], { cwd: repo })
            rc('git', ['commit', '-m', `fix: stabilize demo order-flake test for seed ${seed}`], { cwd: repo })
            ctx.log('fix committed', { seed, branch })
            return { seed, branch, fixed: true, blocked: false, attempts: attempt }
          }

          lastOutput = testResult.stdout + testResult.stderr
          ctx.log('test still failing', { attempt, seed })
        }

        return { seed, branch, fixed: false, blocked: false, reason: 'max_attempts_reached', attempts: maxAttempts, output: lastOutput }
      } finally {
        if (currentBranch) {
          rc('git', ['checkout', currentBranch], { cwd: repo })
        }
      }
    }
  })
  return fixer
}

// ---- Verifier agent process ----

function verifierFor(harness, repo, runsDir, { runCommand: rc = globalRunCommand, runGh = defaultRunGh }) {
  const verifier = harness.defineAgentProcess({
    name: 'Verifier',
    duty: 'Rerun all recorded failing demo seeds; if every one passes, open a draft PR.',
    main: async (ctx) => {
      const state = JSON.parse(readFileSync(stateFile(runsDir), 'utf8'))
      const failing = state.results.filter((row) => row.status === 'failed')

      const results = []
      let allPassed = true

      for (const { seed } of failing) {
        const testResult = runDemoTest(repo, seed, rc)
        const passed = testResult.ok
        results.push({ seed, passed })
        if (!passed) allPassed = false
        ctx.log('verified seed', { seed, passed })
      }

      if (allPassed && failing.length > 0) {
        const branchResult = rc('git', ['branch', '--show-current'], { cwd: repo })
        const branch = branchResult.stdout.trim()

        const pushResult = rc('git', ['push', '-u', 'origin', branch], { cwd: repo })
        const prResult = runGh([
          'pr', 'create', '--draft',
          '--title', `Fix flaky demo tests (${failing.length} seeds)`,
          '--body', 'All recorded failing seeds now pass. Ready for review.',
          '--base', 'main',
          '--head', branch
        ], { cwd: repo })

        ctx.log('draft PR opened', { branch, prOpened: prResult.ok })
        return { allPassed: true, prOpened: prResult.ok, branch, results }
      }

      ctx.log('not all seeds passed, no PR opened', { allPassed, failingCount: failing.length })
      return { allPassed: false, prOpened: false, results }
    }
  })
  return verifier
}

// ---- orchestrator ----

export async function runFix({ repo, runsDir = resolve(repo, 'runs'), maxAttempts = 2, runTirion, runCommand, runGh }) {
  const root = resolve(repo)
  const dir = resolve(runsDir)
  mkdirSync(dir, { recursive: true })

  const failing = getFailingSeeds(dir)
  if (failing.length === 0) {
    return { message: 'No failing seeds to fix', seed: null, results: [] }
  }

  const seed = failing[0]

  const sandboxBase = resolve(dir, '.omega-sandbox')
  mkdirSync(sandboxBase, { recursive: true })
  const harness = await defineHarness({ name: 'FlakeLab', sandbox: 'local', sandboxOptions: { baseDir: sandboxBase } }).start()

  try {
    const fixer = fixerFor(harness, root, dir, seed, maxAttempts, { runTirion, runCommand })
    const fixOutcome = await fixer.start()

    const verifier = verifierFor(harness, root, dir, { runCommand, runGh })
    const verifyOutcome = await verifier.start()

    return { seed, fixResult: fixOutcome.value, verifyResult: verifyOutcome.value, failing }
  } finally {
    await harness.stop()
  }
}
