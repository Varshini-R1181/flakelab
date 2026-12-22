# FlakeLab – Omega Agent Team

... (existing docs above this section) ...

## Demo Flakes

- All demo flakes live in `/demo/` and are intentionally flaky/order-dependent.
- They are EXCLUDED from CI (GitHub Actions) but INCLUDED in SonarQube analysis for transparency.
- Planted, labeled flakes:
  - demo/order-flake.test.js  — ORDER FLAKE (E2E test only, never CI!)
  - [Five others will be added]

### Coverage Exclusions
- `/demo` is NOT excluded from SonarQube
- `/demo` is excluded from CI using GitHub Actions (see workflow yml)

### Planted Flake Explanation
- Each demo flake is disclosed here, labeled ORDER FLAKE, TIMING FLAKE, etc.

## CI and Quality
- ONLY real tests run in mainline PRs/CI. No demo flakes are part of normal test-execution gate.
