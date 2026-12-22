// src/alerts/alertlog.js
// Log alert (success/fail) for traceability
const fs = require('fs')
const path = require('path')
module.exports = function logAlert(type, detail) {
  const entry = { ts: new Date().toISOString(), type, detail }
  fs.appendFileSync(path.join(process.cwd(), 'runs', 'alert.log'), JSON.stringify(entry) + '\n')
}
