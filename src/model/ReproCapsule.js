// src/model/ReproCapsule.js
/**
 * A Repro Capsule captures enough info to reliably rerun a flaky test.
 * This is a placeholder for the full TypeScript/JS implementation.
 */
module.exports = class ReproCapsule {
  /**
   * @param {Object} params
   * @param {string} testName
   * @param {string} replayCmd
   * @param {Object} conditions
   * @param {number} failureRate
   * @param {Object} beforeResult
   * @param {Object} afterResult
   * @param {string[]} notVerified
   */
  constructor({ testName, replayCmd, conditions, failureRate, beforeResult, afterResult, notVerified }) {
    this.testName = testName
    this.replayCmd = replayCmd
    this.conditions = conditions
    this.failureRate = failureRate
    this.beforeResult = beforeResult
    this.afterResult = afterResult
    this.notVerified = notVerified
  }
};
