// demo/order-flake.test.js
// ORDER FLAKE – This is an intentionally flaky test for FlakeLab E2E demo only.
// This file is EXCLUDED from standard CI but INCLUDED in SonarQube scan.
let state = 0
import { describe, it, expect, beforeEach } from 'vitest'

describe('ORDER FLAKE (demo)', () => {
  beforeEach(() => { state = (state + 1) % 2 })
  it('should pass/fail based on test run order', () => {
    expect(state).toBe(0) // will fail half the time due to order
  })
})
