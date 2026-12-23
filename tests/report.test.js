import { expect, test } from 'vitest'
import { reportText } from '../src/omega-workflow.js'

test('report says none when every seed passed', () => {
  const text = reportText([{ seed: 1, status: 'passed' }], process.cwd())
  expect(text).toContain('Failing seeds: none')
  expect(text).toContain('No failing seeds to replay.')
})
