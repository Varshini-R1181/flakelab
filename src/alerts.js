import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export async function post(url, message, fetcher = fetch) {
  if (!url) return false
  const options = message ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: message }) } : undefined
  try {
    return (await fetcher(url, options)).ok
  } catch {
    return false
  }
}

export function summary(runsDir) {
  const { results } = JSON.parse(readFileSync(join(runsDir, 'state.json'), 'utf8'))
  const failed = results.filter((row) => row.status === 'failed').length
  return `FlakeLab batch: ${results.length} seeds, ${failed} failed`
}

export async function checkRun({ runsDir, last, now = Date.now(), env = process.env, send = post }) {
  const changed = statSync(join(runsDir, 'run.log')).mtimeMs
  if (now - changed > 35 * 60 * 1000) {
    last.stalled ||= await send(env.DISCORD_WEBHOOK_URL, 'FlakeLab: no log activity for 35 minutes')
    return 'stalled'
  }
  last.stalled = false
  if (!await send(env.HEALTHCHECK_URL)) console.log('heartbeat not sent')
  if (changed !== last.changed) {
    if (await send(env.DISCORD_WEBHOOK_URL, summary(runsDir))) last.changed = changed
    else console.log('Discord message not sent')
  }
  return 'ok'
}
