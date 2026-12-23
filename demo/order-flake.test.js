// This order-dependent test is only run with demo/vitest.config.js.
import { describe, expect, it } from 'vitest'

let state = 'unset'

describe('ORDER FLAKE (demo)', () => {
  it('prepares shared state', () => {
    state = 'ready'
  })

  it('consumes shared state', () => {
    expect(state).toBe('ready')
  })
})
