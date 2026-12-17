import test from 'node:test'
import assert from 'node:assert/strict'
import { run, pointArgs } from './decision.mjs'
import { plan } from './planner.mjs'

const task = {
  app: 'Panel',
  pid: 1,
  window_id: 2,
  goal: 'Open reports',
  actions: [{ op: 'click', label: 'Reports' }],
  expect: { role: 'AXStaticText', label: 'Ready' },
}
const button = { label: 'Reports', role: 'AXButton', actions: ['AXPress'], element_token: 's1:1' }
const state = {
  pid: 1,
  window_id: 2,
  app_name: 'Panel',
  snapshot_id: 's1',
  ui_tree_revision: 10,
  elements: [button],
}
const done = { ...state, observations: [{ role: 'AXStaticText', label: 'Ready' }] }
const answer = (choice = 'a0', p = 0.94) => ({ next: { choice, probabilities: { [choice]: p } } })
const observation = (s) => ({ ok: true, steps: [{ ok: true }], observation: { ok: true, state: s } })

const noPi = (request, thinking) => plan(request, thinking, () => ({ error: { code: 'ENOENT' } }))
function simulate(
  t = task,
  { initial = state, after = done, ask = () => answer(), execute = true, planner = noPi } = {},
) {
  const calls = []
  const driver = (tool, args) => {
    calls.push({ tool, args })
    if (tool === 'get_window_state')
      return args.include_screenshot ? { ...initial, shot: { imgshot: {} } } : initial
    return observation(after)
  }
  return run(t, { driver, ask, execute, planner }).then((result) => ({ ...result, calls }))
}

function piReply(model, steps) {
  const message = {
    role: 'assistant',
    provider: 'magpie',
    model,
    stopReason: 'stop',
    content: [{ type: 'text', text: JSON.stringify({ steps }) }],
  }
  return { status: 0, stdout: JSON.stringify({ type: 'message_end', message }) }
}

test('Terra medium plans once, only that stage can act after a fresh read', async () => {
  const t = { ...task, actions: [...task.actions, { op: 'click', label: 'Other' }] }
  const initial = { ...state, elements: [button, { ...button, label: 'Other', element_token: 's1:2' }] }
  const planner = (req, level) =>
    plan(req, level, (cmd, args, opts) => {
      assert.equal(cmd, 'pi')
      assert.equal(args[args.indexOf('--thinking') + 1], 'medium')
      assert.ok(args.includes('auto/gpt-6.1-terra'))
      for (const flag of ['--no-tools', '--no-mcp', '--no-session', '--no-skills'])
        assert.ok(args.includes(flag))
      assert.equal(opts.env.PI_MODEL, undefined)
      assert.equal(opts.env.ZENMUX_API_KEY, undefined)
      return piReply('auto/gpt-6.1-terra', [['a0']])
    })
  const r = await simulate(t, {
    initial,
    planner,
    ask: (_m, _s, q) => {
      assert.deepEqual(Object.keys(q.next.criteria), ['stop', 'a0'])
      return answer()
    },
  })
  assert.equal(r.verified, true)
  assert.equal(r.controller.source, 'pi')
  assert.equal(r.controller.attempts.length, 1)
  assert.deepEqual(
    r.calls.map((c) => c.tool),
    ['get_window_state', 'get_window_state', 'run_steps'],
  )
})

test('vision uses Terra high, DeepSeek V4.1 Flash fallback stays high and receives no image or fill value', async () => {
  const value = 'only-local'
  const t = { ...task, mode: 'vision', screenshots: true, actions: [{ op: 'fill', label: 'Reports', value }] }
  const initial = { ...state, elements: [{ ...button, role: 'AXTextField', value: 'previous' }] }
  const planner = (req, level) =>
    plan(req, level, (_cmd, args, opts) => {
      assert.equal(args[args.indexOf('--thinking') + 1], 'high')
      assert.doesNotMatch(opts.input, /only-local|previous|imgshot|element_token/)
      if (args.includes('auto/gpt-6.1-terra')) return { status: 1 }
      assert.ok(args.includes('auto/deepseek-v4.1-flash'))
      return piReply('auto/deepseek-v4.1-flash', [['a0']])
    })
  const r = await simulate(t, { planner, initial })
  assert.equal(r.verified, true)
  assert.equal(r.controller.attempts.length, 2)
})

test('only missing Pi delegates to current caller. Refusals, failures and invented IDs never execute', async () => {
  assert.equal((await simulate()).controller.source, 'current')
  for (const [reply, n] of [
    [{ status: 1 }, 2],
    [{ error: { code: 'ETIMEDOUT' } }, 2],
    [piReply('auto/gpt-6.1-terra', []), 1],
    [piReply('auto/gpt-6.1-terra', [['a999']]), 2],
  ]) {
    const r = await simulate(task, { planner: (req, level) => plan(req, level, () => reply) })
    assert.equal(r.controller.source, 'pi')
    assert.equal(r.controller.attempts.length, n)
    assert.equal(r.status, 'handoff')
    assert.equal(r.calls.length, 1)
    assert.equal(r.trace.length, 0)
  }
})

test('never replan or fall back after an action, even if verification fails', async () => {
  let attempts = 0
  const r = await simulate(
    { ...task, thinking: 'high' },
    {
      after: state,
      planner: (req, level) =>
        plan(req, level, () => {
          attempts++
          assert.equal(level, 'high')
          return piReply('auto/gpt-6.1-terra', [['a0']])
        }),
    },
  )
  assert.equal(r.status, 'handoff')
  assert.equal(attempts, 1)
  assert.equal(r.calls.filter((c) => c.tool === 'run_steps').length, 1)
})

test('only observed postcondition completes, preview sends no input', async () => {
  const preview = await simulate(task, { execute: false })
  assert.equal(preview.status, 'preview')
  assert.equal(preview.calls.length, 1)
  const already = await simulate(task, { initial: done })
  assert.equal(already.verified, true)
  assert.equal(already.trace.length, 0)
  const noop = await simulate(task, { after: state })
  assert.equal(noop.status, 'handoff')
  assert.equal(noop.calls.length, 2)
  const result = await simulate()
  assert.equal(result.verified, true)
  const action = result.calls[1].args
  assert.equal(action.foreground_fallback, false)
  assert.equal(action.observe.since, null)
  assert.equal(action.steps[0].args.element_token, 's1:1')
  assert.equal(action.steps[0].args.ui_tree_revision, 10)
})

test('wrong target, stale tokens, duplicates, secure fields and uncertain or invented choices refuse input', async () => {
  for (const initial of [
    { ...state, pid: 99 },
    { ...state, window_id: 3 },
    { ...state, app_name: 'Other' },
    { ...state, snapshot_id: 's2' },
    { ...state, truncated: true },
    { ...state, since_status: 'diff' },
    { ...state, elements: [button, button] },
    { ...state, elements: [button, { subrole: 'AXSecureTextField' }] },
  ]) {
    const r = await simulate(task, { initial })
    assert.equal(r.status, 'handoff')
    assert.equal(r.calls.length, 1)
  }
  for (const reply of [answer('stop'), answer('other'), answer('a0', 0.2), answer('a0', 2), {}]) {
    const r = await simulate(task, { ask: () => reply })
    assert.equal(r.status, 'handoff')
    assert.equal(r.calls.length, 1)
  }
  await assert.rejects(simulate({ ...task, actions: [{ op: 'click', label: 'Delete' }] }), /sensitive/)
  await assert.rejects(simulate({ ...task, mode: 'vision' }), /screenshots/)
})

test('hybrid gets a new snapshot on uncertainty, sends only supported questions to Gemini', async () => {
  const r = await simulate(
    { ...task, screenshots: true },
    {
      ask: (model, state, q, image) => {
        assert.deepEqual(Object.keys(q), ['next'])
        assert.equal(q.next.type, 'choice')
        return image ? answer() : answer('stop')
      },
    },
  )
  assert.equal(r.verified, true)
  assert.deepEqual(
    r.trace.map((e) => [e.model, e.image]),
    [
      ['typesafe/jev-1.16', false],
      ['google/gemini-decision-2', true],
    ],
  )
})

test('fill keeps the value local and verifies the new value, scroll stays on its token', async () => {
  const field = { ...button, role: 'AXTextField', value: 'old' }
  const value = 'test-only-value'
  const r = await simulate(
    { ...task, actions: [{ op: 'fill', label: 'Reports', value }], expect: { label: 'Reports', value } },
    {
      initial: { ...state, elements: [field] },
      after: { ...state, elements: [{ ...field, value }] },
      ask: (...parameters) => {
        assert.ok(!JSON.stringify(parameters).includes(value))
        return answer()
      },
    },
  )
  assert.equal(r.verified, true)
  assert.equal(r.calls[1].args.steps[0].args.value, value)
  const area = { ...button, role: 'AXTextArea', label: 'private body' }
  const scroll = await simulate(
    { ...task, actions: [{ op: 'down', label: area.label }] },
    {
      initial: { ...state, elements: [area] },
      ask: (...params) => {
        assert.ok(!JSON.stringify(params).includes(area.label))
        return answer()
      },
    },
  )
  assert.ok(!JSON.stringify(scroll.trace).includes(area.label))
  assert.equal(scroll.calls[1].args.steps[0].args.direction, 'down')
})

test('a permitted point is plannable before visual verification without an AX token', async () => {
  const t = {
    ...task,
    screenshots: true,
    actions: [{ op: 'point', label: 'blue circle', within: [0.1, 0.1, 0.9, 0.9] }],
  }
  const planner = (req, level) => {
    assert.equal(req.actions.a0.available, true)
    assert.equal(level, 'high')
    return plan(req, level, () => piReply('auto/gpt-6.1-terra', [['a0']]))
  }
  const r = await simulate(t, {
    planner,
    initial: {
      ...state,
      capture_id: 'cap',
      screenshot_frame_valid: true,
      screenshot_width: 800,
      screenshot_height: 600,
    },
    ask: (_model, _state, q) =>
      q.next
        ? answer()
        : { visible: { noul: 1 }, locate: { box: { left: 0.3, right: 0.5, top: 0.2, bottom: 0.4 } } },
  })
  assert.equal(r.verified, true)
  assert.deepEqual(
    r.trace.map((x) => x.model),
    ['google/gemini-decision-2', 'typesafe/jev-1.16'],
  )
  assert.equal(r.calls.at(-1).args.steps[0].args.capture_id, 'cap')
})

test('Box must be visible, entirely in bounds and bound to a valid capture', () => {
  const s = {
    capture_id: 'cap',
    screenshot_frame_valid: true,
    screenshot_width: 1000,
    screenshot_height: 600,
  }
  const a = { visible: { noul: 0.96 }, locate: { box: { left: 0.2, top: 0.3, right: 0.4, bottom: 0.5 } } }
  const within = [0.1, 0.2, 0.5, 0.6]
  assert.deepEqual(pointArgs(s, a, within), { capture_id: 'cap', x: 300, y: 240 })
  assert.throws(() => pointArgs(s, a, [0, 0, 0.3, 1]))
  assert.throws(() => pointArgs({ ...s, capture_id: null }, a, within))
  assert.throws(() => pointArgs(s, { ...a, visible: { noul: 0.4 } }, within))
})
