import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['demo/order-flake.test.js'],
    sequence: {
      shuffle: {
        tests: true
      }
    }
  }
})
