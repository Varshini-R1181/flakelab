import * as fsx from 'node:fs'
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineHarness } from '@future-agi/omega-sdk'
import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry } from '@future-agi/omega-core'
import { defineWorkflow, inputStep, outputStep, toolStep } from '@future-agi/omega-core/framework'

const stateFile = (dir) => resolve(dir, 'state.json')
const checkpointFile = (dir) => resolve(dir, 'checkpoint.json')
const atomicJson = (path, value) => {
  const temporary = `${path}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  renameSync(temporary, path)
}
const logEvent = (dir, event) => appendFileSync(resolve(dir, 'run.log'), `${JSON.stringify({ timestamp: new Date().toISOString(), ...event })}\n`)

function createWorkflow(seeds) {
  const steps = [inputStep()]
  for (const seed of seeds) steps.push(toolStep(`hunt_seed_${seed}`, `flakelab_hunt_${seed}`, { arguments: { seed } }))
  steps.push(outputStep('final', { inputFrom: seeds.length ? `nodes.hunt_seed_${seeds.at(-1)}` : 'input' }))
  return defineWorkflow({ id: 'flakelab-seed-batch', name: 'FlakeLab seed batch', steps }).workflow
}

function reporterText(results, repo) {
  const failing = results.filter((result) => result.status !== 'passed')
  const rate = results.length ? (100 * failing.length / results.length).toFixed(1) : '0.0'
  const config = resolve(repo, 'demo/vitest.config.js')
  return [
    '# FlakeLab Morning Report', '',
    `- Seeds run: ${results.length}`,
    `- Failures: ${failing.length}`,
    `- Failure rate: ${rate}%`,
    `- Failing seeds: ${failing.length ? failing.map((row) => row.seed).join(', ') : 'none'}`, '',
    '## Replay commands',
    ...(failing.length
      ? failing.map(({ seed }) => `- \`npm --prefix ${repo} exec vitest -- run --root ${repo} --config ${config} --sequence.seed ${seed}\``)
      : ['- No failing seeds to replay.']), ''
  ].join('\n')
}

async function hunterFor(harness, repo, seed) {
  const hunter = harness.defineAgentProcess({
    name: 'Hunter',
    duty: 'Run the order-flake demo test once under one explicit Vitest sequence seed.',
    main: async (ctx) => {
      const receipt = await ctx.verify({
        command: process.execPath,
        args: [resolve(repo, 'node_modules/vitest/vitest.mjs'), 'run', '--root', repo,
          '--config', resolve(repo, 'demo/vitest.config.js'), '--sequence.seed', String(seed), '--reporter=dot']
      })
      appendFileSync(resolve(repo, 'runs/run.log'), `${JSON.stringify({ timestamp: new Date().toISOString(), event: 'seed-complete', seed, status: receipt.status })}\n`)
      return { seed, status: receipt.status }
    }
  })
  return hunter
}

function unwrapToolOutput(step) {
  const output = step.output
  if (output && typeof output === 'object' && 'content' in output) return output.content
  return output
}

export function reportText(results, repo) {
  return reporterText(results, resolve(repo))
}

export async function runBatch({ repo, seeds, runsDir, resume = false, checkpointDelayMs = 0 }) {
  const root = resolve(repo)
  const dir = resolve(runsDir)
  mkdirSync(dir, { recursive: true })
  let state = { repo: root, results: [] }
  try { state = JSON.parse(readFileSync(stateFile(dir), 'utf8')) } catch { /* first run */ }
  if (!resume) state = { repo: root, results: [] }
  if (!resume) { atomicJson(stateFile(dir), state); fsx.rmSync(checkpointFile(dir), { force: true }) }
  let allSeeds = seeds.filter((seed) => !state.results.some((row) => row.seed === seed))
  if (resume) { try { allSeeds = JSON.parse(readFileSync(checkpointFile(dir), "utf8")).seeds ?? allSeeds } catch { /* no checkpoint yet */ } }
  if (allSeeds.length === 0) return { results: state.results, resumed: resume }

  const sandboxBase = resolve(dir, '.omega-sandbox')
  mkdirSync(sandboxBase, { recursive: true })
  const harness = await defineHarness({ name: 'FlakeLab', sandbox: 'local', sandboxOptions: { baseDir: sandboxBase } }).start()
  try {
    const tools = new ToolRegistry()
    for (const seed of allSeeds) {
      const hunter = await hunterFor(harness, root, seed)
      tools.register({
        name: `flakelab_hunt_${seed}`,
        description: `Run Hunter against the order-flake test with sequence seed ${seed}.`,
        inputSchema: { type: 'object', properties: { seed: { type: 'number' } }, required: ['seed'], additionalProperties: false },
        execute: async () => {
          const done = state.results.find((row) => row.seed === seed)
          if (done) return done
          const result = await hunter.start()
          if (result.record.status !== 'stopped' || !result.value) throw new Error(`Hunter failed for seed ${seed}`)
          state.results.push(result.value)
          atomicJson(stateFile(dir), state)
          return result.value
        }
      })
    }
    const workflow = createWorkflow(allSeeds)
    const runner = new AgentWorkflowRunner({
      runtime: new OmegaRuntime({ tools }),
      durability: 'sync',
      onCheckpoint: async (checkpoint, context) => {
        atomicJson(checkpointFile(dir), { checkpoint, workflowId: context.workflowId, seeds: allSeeds })
        logEvent(dir, { event: 'checkpoint', phase: checkpoint.phase, superstep: checkpoint.superstep, completedNodeIds: checkpoint.completedNodeIds })
        if (checkpointDelayMs && checkpoint.nextNodeIds.some((node) => node.startsWith('hunt_seed_'))) {
          await new Promise((resolveDelay) => setTimeout(resolveDelay, checkpointDelayMs))
        }
      }
    })
    let output
    const saved = resume ? (() => { try { return JSON.parse(readFileSync(checkpointFile(dir), 'utf8')) } catch { return undefined } })() : undefined
    if (saved && resume) {
      if (JSON.stringify(saved.seeds) !== JSON.stringify(allSeeds)) throw new Error('Saved checkpoint seed range does not match this resume request')
      output = await runner.resume(workflow, { input: { seeds: allSeeds } }, { checkpoint: saved.checkpoint })
    } else {
      output = await runner.run(workflow, { input: { seeds: allSeeds } })
    }
    if (output.status !== 'succeeded') throw new Error(`Omega workflow ended ${output.status}`)

    for (const seed of allSeeds) {
      if (state.results.some((row) => row.seed === seed)) continue
      const step = output.steps.find((candidate) => candidate.nodeId === `hunt_seed_${seed}`)
      const record = unwrapToolOutput(step ?? {})
      if (!record || record.seed !== seed || !['passed', 'failed'].includes(record.status)) {
        throw new Error(`Missing Hunter receipt for seed ${seed}`)
      }
      state.results.push(record)
      atomicJson(stateFile(dir), state)
    }

    const reporter = harness.defineAgentProcess({
      name: 'Reporter',
      duty: 'Write the morning report from the completed Hunter test receipts.',
      main: async (ctx) => {
        const path = resolve(root, 'runs/MORNING_REPORT.md')
        writeFileSync(path, reporterText(state.results, root))
        ctx.log('Morning report written', { seeds: state.results.length })
        return { path, count: state.results.length }
      }
    })
    const reportResult = await reporter.start()
    if (reportResult.record.status !== 'stopped') throw new Error('Reporter did not complete')
    logEvent(dir, { event: 'report-written', seeds: state.results.length })
    return { results: state.results, resumed: Boolean(saved) }
  } finally {
    await harness.stop()
  }
}
