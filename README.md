# FlakeLab

FlakeLab is an Omega workflow that exercises the deliberately order-dependent Vitest demo over explicit sequence seeds and writes a replay-oriented morning report. It does not diagnose or repair application code, contact alerting services, or call a language model.

## Requirements

- Node.js 22.18 or later (required by installed Omega SDK 1.9.0).
- Install dependencies with `npm.cmd ci` on Windows (or `npm ci` elsewhere).

## Run

```powershell
node bin/flakelab.js run --repo .
node bin/flakelab.js resume --repo .
```

Runs use seeds 1 through 50 by default. Set an explicit inclusive range with `--seeds 10-30`. A checkpoint is saved by Omega after each workflow superstep and FlakeLab records a durable completion entry after each seed. Resume skips seeds already recorded as complete. Timestamped JSON-line events are written to `runs/run.log`; current state and Omega's latest checkpoint are under `runs/`.

`--7hr` runs seeds 1–15, beginning immediately and spacing starts by 30 minutes; the fifteenth starts at the seven-hour mark. It is a long-running mode, not seven hours of CPU work. The test runner and report are local. The report is `runs/MORNING_REPORT.md` and lists only observed failing seeds with replay commands.

To run the demo test directly:

```sh
npm run test:demo -- --sequence.seed 12
```

The demo is excluded from the normal CI test command because it is intentionally order-dependent. Main tests are run with coverage by CI. SonarQube scanning is configured in `.github/workflows/test-and-sonar.yml` and requires the repository's configured SonarCloud project and token.

## Omega integration and limits

Hunter and Reporter are Omega SDK `defineAgentProcess` processes. `AgentWorkflowRunner` owns the seed workflow and writes checkpoints; Hunter's Vitest command is verified through the SDK harness. The report is based on process receipts, not model-generated claims. No LLM/provider call is configured.

This is a seed-based smoke harness, not a general flaky-test detector: results depend on Vitest's actual test-order behavior and on the demo's tests. A zero observed failure rate does not prove the test is non-flaky. Resume avoids repeating completed workflow steps; an in-flight seed may be retried after a crash. On Windows, the installed SDK 1.9.0 local sandbox currently fails to start agent-process workspaces because it attempts to fsync a directory (unsupported by this host/filesystem); `run` therefore cannot complete there until Omega provides a compatible provider or the harness is run on a supported filesystem. This environment failure is not papered over with plain JavaScript.

## Status and limits
- Built: Hunter and Reporter on Omega, checkpoints, resume, replay commands, Repro Capsule, Discord and heartbeat alerts.
- Not built: auto-fix, Verifier, dashboard.
- The flaky test in demo/ is planted on purpose.
- The long run used a shell loop (a batch every 30 minutes) on an earlier version that logged each seed twice.
- Written or edited by hand, without Tirion: resume fix, alert watcher, Repro Capsule, added tests, CI and SonarQube settings, cleanup and the batch loop.

## Extra commands
- Alerts: `node --env-file=.env bin/watch.js runs`
- Repro Capsule: `node bin/capsule.js runs`
