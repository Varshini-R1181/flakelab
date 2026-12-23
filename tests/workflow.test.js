import { describe, expect, it } from 'vitest'
import { reportText } from '../src/omega-workflow.js'

describe('morning report', () => {
  it('reports the failure rate, failing seeds, and replay command', () => {
    const report = reportText([
      { seed: 1, status: 'passed' },
      { seed: 2, status: 'failed' },
      { seed: 3, status: 'passed' }
    ], 'C:/flakelab')
    expect(report).toContain('Failure rate: 33.3%')
    expect(report).toContain('Failing seeds: 2')
    expect(report).toContain('--sequence.seed 2')
  })

  it('reports an empty run without inventing failures', () => {
    const report = reportText([], '.')
    expect(report).toContain('Failure rate: 0.0%')
    expect(report).toContain('Failing seeds: none')
  })
})
