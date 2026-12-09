// ak-git hooks module (Claude Code >= 2.1.287): draws ak-cleanup-worktrees' SessionStart report as an
// agent-kit block under the welcome logo, and the worktrees that need a decision as a band above the prompt.
// AK_GIT_NOTICES=module, set only while the shell hooks run, makes the script send the report as a tagged
// additionalContext line instead of a systemMessage; this module strips the tag, so nothing shows twice.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { AkGitNotice } from '../types'

const notices = atom({ plugin: 'ak-git', key: 'notices' } as const, [] as AkGitNotice[])
const TAG = /\n?<ak-git-notices>([\s\S]*)<\/ak-git-notices>/

// One header line per kind: its icon, the theme colour of the icon, what it says.
const HEADER = [
  { kind: 'removed', icon: '✓', color: 'success', says: 'Removed (work already landed)' },
  { kind: 'waiting', icon: '◷', color: 'suggestion', says: 'Landed, left for now (changed in the last 30 min)' },
  { kind: 'stopped', icon: '■', color: 'warning', says: 'Stopped a leftover process in' },
  { kind: 'kept', icon: '●', color: 'permission', says: 'In use or locked, kept' },
  { kind: 'unchecked', icon: '⚠', color: 'warning', says: 'Not cleaned (this OS cannot tell if a session uses it)' },
] as const

const label = (n: AkGitNotice) => (n.branch ? `${n.name} (${n.branch})` : n.name)

// The Welcome site came with Claude Code 2.1.332: an older build keeps the script's plain systemMessage.
const WELCOME_SINCE = [2, 1, 332]
const hasWelcome = (base = '') => {
  const v = base.split(/[.-]/).map(Number)
  const i = WELCOME_SINCE.findIndex((want, k) => (v[k] ?? 0) !== want)
  return i < 0 || (v[i] ?? 0) > (WELCOME_SINCE[i] ?? 0)
}

export const register: Register = on => {
  on('classic.SessionStart', async ($, e, next) => {
    // Other surfaces draw no welcome logo: they keep the plain systemMessage too.
    if (
      (e.source !== 'startup' && e.source !== 'clear') ||
      (await $.session.surfaces())[0] !== 'terminal' ||
      !hasWelcome((await $.session.version()).base)
    ) {
      return next(e)
    }
    await $.env.set('AK_GIT_NOTICES', 'module')
    let result
    try {
      result = await next(e)
    } finally {
      await $.env.set('AK_GIT_NOTICES', undefined)
    }
    let found: AkGitNotice[] = []
    const context = (result.additionalContext ?? []).flatMap(text => {
      const json = TAG.exec(text)?.[1]
      if (json === undefined) return [text]
      found = JSON.parse(json) as AkGitNotice[]
      const rest = text.replace(TAG, '')
      return rest ? [rest] : []
    })
    await update($, notices, () => found)
    return result.additionalContext ? { ...result, additionalContext: context } : result
  }).catch(($, e, next) => next(e)) // a failure here never holds up the session start

  on('ui.render', { component: 'Welcome' }, async ($, e, next) => {
    const logo = await next(e)
    const all = await read($, notices)
    const lines = HEADER.map(row => ({ ...row, names: all.filter(n => n.kind === row.kind).map(label) })).filter(
      row => row.names.length > 0,
    )
    if (!e.props.isLive || lines.length === 0) return logo
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {logo}
        <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1}>
          <Text bold color="claude">
            agent-kit
          </Text>
          {lines.map(row => (
            <Text>
              <Text color={row.color}>{row.icon}</Text> {row.says}: {row.names.join(', ')}
            </Text>
          ))}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const open = (await read($, notices)).filter(n => n.kind === 'decide')
    if (e.props.hasSurvey || open.length === 0) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const done = (name?: string) =>
      update($, notices, ns => ns.filter(n => n.kind !== 'decide' || (name !== undefined && n.name !== name)))
    // The choice goes to the prompt as the person's own words; Claude acts once they send it.
    const hand = (n: AkGitNotice, words: string) => async () => {
      await $.prompt.fill({ text: `${words.replace('%s', () => label(n))} `, mode: 'append' })
      await done(n.name)
    }

    return (
      <Box flexDirection="column">
        <Text>
          <Text bold color="claude">
            agent-kit
          </Text>{' '}
          <Text color="warning">◆</Text> {open.length === 1 ? 'A worktree holds' : `${open.length} worktrees hold`}{' '}
          work that is not landed. Pick what to do; it goes to your prompt.
        </Text>
        {open.map(n => (
          <Box flexDirection="row">
            <Text>
              {'  '}
              {n.name} <Text dimColor>{[n.branch, n.detail].filter(Boolean).join(' · ')}</Text>{' '}
            </Text>
            <Button key={`keep:${n.name}`} label="Keep" onPress={hand(n, 'Keep worktree %s as it is.')} />
            <Button
              key={`merge:${n.name}`}
              label="Merge"
              variant="primary"
              onPress={hand(n, 'Merge worktree %s: commit, push, open its PR and merge it once CI is green.')}
            />
            <Button
              key={`delete:${n.name}`}
              label="Delete"
              onPress={hand(n, 'Delete worktree %s and its branch.')}
            />
          </Box>
        ))}
        <Button key="dismiss" label="Dismiss" role="dismiss" onPress={() => done()} />
      </Box>
    )
  })
}
