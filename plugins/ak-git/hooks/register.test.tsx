import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const NOTICES = [
  { kind: 'removed', name: 'agent-a1', branch: 'feat/a', detail: '' },
  { kind: 'removed', name: 'agent-b2', branch: '', detail: '' },
  { kind: 'waiting', name: 'agent-c3', branch: 'fix/c', detail: '' },
  { kind: 'decide', name: 'x', branch: 'feat/x', detail: '2 commit(s) not in main, last: wip' },
  { kind: 'decide', name: 'y', branch: 'feat/y', detail: 'uncommitted changes: M f' },
]
const MODEL =
  'ACTION NEEDED: leftover worktrees hold work. Relay this list to the user and ask what to do with each (keep, merge, or delete):\n  /tmp/p/.claude/worktrees/x (feat/x)'
const SCRIPT = `${MODEL}\n<ak-git-notices>${JSON.stringify(NOTICES)}</ak-git-notices>`

const BAND = {
  plugin: 'ak-git',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 19 },
    view: {},
  },
} as const

const WELCOME = {
  plugin: 'ak-git',
  surface: 'terminal',
  component: 'Welcome',
  props: { version: '2.1.332', model: 'Opus', plan: 'Max', cwd: '~/p', agent: null, isLive: true },
} as const

// The engine beneath: a terminal session, an environment that records writes, the shell hooks' output.
function engine(on: On, surface: 'terminal' | 'desktop', output: string[] = [SCRIPT], version = '2.1.332') {
  const env: Record<string, string | undefined> = {}
  const seen: (string | undefined)[] = []
  const filled: string[] = []
  on('session.surfaces', () => ({ value: [surface] }))
  on('session.version', () => ({ value: { version, base: version } }))
  on('env.set', (_, e) => {
    env[e.name] = e.value
    return { value: {} }
  })
  on('classic.SessionStart', () => {
    seen.push(env.AK_GIT_NOTICES)
    return { additionalContext: output }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  return { env, seen, filled }
}

test('the shell runs with AK_GIT_NOTICES=module and the model keeps its text, untagged', async ($, on) => {
  const { env, seen } = engine(on, 'terminal')
  const result = await $.classic.SessionStart({ source: 'startup' })

  expect(seen).toEqual(['module'])
  expect(env.AK_GIT_NOTICES).toBeUndefined()
  expect(result.additionalContext).toEqual([MODEL])
})

test('the worktree band shows names and branches, never paths, and hands a choice to the prompt', async ($, on) => {
  const { filled } = engine(on, 'terminal')
  await $.classic.SessionStart({ source: 'startup' })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /2 worktrees hold/ }))?.text).toContain('not landed')
  expect((await ui.find({ type: 'Text', text: /feat\/x/ }))?.text).toContain('2 commit(s) not in main, last: wip')
  expect(await ui.find({ type: 'Text', text: /\/tmp\/|\.claude\/worktrees|Relay/ })).toBeUndefined()
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(7)

  expect(await ui.find({ key: 'ship:x' })).toBeUndefined()
  await ui.press({ key: 'merge:x' })
  expect(filled).toEqual(['Merge worktree x (feat/x): commit, push, open its PR and merge it once CI is green. '])
  expect(await ui.find({ key: 'merge:x' })).toBeUndefined()
  expect(await ui.find({ key: 'keep:y' })).toBeDefined()

  await ui.press({ key: 'dismiss' })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('the header block keeps the logo and colours its icons with theme keys', async ($, on) => {
  engine(on, 'terminal')
  await $.classic.SessionStart({ source: 'clear' })
  const ui = await $.ui.mount(WELCOME)

  // the logo is the engine's node, first; the block under it is bordered in a theme key
  expect(await ui.drawn()).toMatchObject({
    type: 'Box',
    children: [{ type: 'engine' }, { type: 'Box', props: { borderColor: 'subtle' } }],
  })
  expect((await ui.find({ type: 'Text', text: /^agent-kit$/ }))?.props.color).toBe('claude')
  expect((await ui.find({ type: 'Text', text: /Removed/ }))?.text).toBe('✓ Removed (work already landed): agent-a1 (feat/a), agent-b2')
  expect((await ui.find({ type: 'Text', text: /^◷$/ }))?.props.color).toBe('suggestion')
  expect((await ui.find({ type: 'Text', text: /^✓$/ }))?.props.color).toBe('success')
  // the band's worktrees stay out of the header
  expect(await ui.find({ type: 'Text', text: /feat\/x/ })).toBeUndefined()
  await ui.unmount()
})

test('no notices: the logo alone and no band', async ($, on) => {
  engine(on, 'terminal', [])
  await $.classic.SessionStart({ source: 'startup' })
  const head = await $.ui.mount(WELCOME)
  expect(await head.find({ type: 'Text', text: /agent-kit/ })).toBeUndefined()
  await head.unmount()
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band.find({ type: 'Button' })).toBeUndefined()
  await band.unmount()
})

test('another surface keeps the plain systemMessage: no env, context untouched, nothing drawn', async ($, on) => {
  const { seen } = engine(on, 'desktop', [MODEL])
  const result = await $.classic.SessionStart({ source: 'startup' })

  expect(seen).toEqual([undefined])
  expect(result.additionalContext).toEqual([MODEL])
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

for (const version of ['2.1.331', '2.0.999']) {
  test(`Claude Code ${version} has no Welcome site: the plain systemMessage stays`, async ($, on) => {
    const { seen } = engine(on, 'terminal', [MODEL], version)
    const result = await $.classic.SessionStart({ source: 'startup' })
    expect(seen).toEqual([undefined])
    expect(result.additionalContext).toEqual([MODEL])
    expect(result.additionalContext[0]).toContain('(keep, merge, or delete)')
  })
}

test('a newer Claude Code draws the notices', async ($, on) => {
  const { seen } = engine(on, 'terminal', [SCRIPT], '2.2.0-dev')
  await $.classic.SessionStart({ source: 'startup' })
  expect(seen).toEqual(['module'])
})
