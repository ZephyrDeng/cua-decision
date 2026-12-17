import { readFileSync } from 'node:fs'
import { live, run } from './decision.mjs'

const flags = process.argv.slice(2)
if (flags.length > 1 || (flags.length && flags[0] !== '--execute')) {
  console.error('node scripts/run.mjs [--execute] < task.json  (default: preview one decision)')
  process.exit(1)
}
let io
try {
  let task
  try {
    task = JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    throw Error('Expected JSON on stdin')
  }
  io = await live()
  const result = await run(task, { ...io, execute: flags.includes('--execute') })
  console.log(JSON.stringify(result, null, 2))
  if (result.status === 'handoff') process.exitCode = 2
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
} finally {
  try {
    io?.close()
  } catch {
    console.error('Session cleanup failed')
    process.exitCode = 1
  }
}
