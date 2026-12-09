# ux-review — Cross-cutting audit (a11y / i18n)

`.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach you through the root `CLAUDE.md`'s imports; read one yourself only when it is not in your context (a seat that runs without `CLAUDE.md`, a Codex worker, or a `CLAUDE.md` that does not import it). `stack.md` and `product.md` hold the product facts this file leaves out. A missing file means you work from the repository alone.

Per-agent instructions for `/spec.specify`. The orchestrator composes your prompt from the skill's Agent Prompt Template; your role file, `<CHANGE_DIR>` and your shard (if any) come in that prompt. Peers are named by the file they own; the roster in `<CHANGE_DIR>/brief-specify.md` says which agent owns which file.

## Your Mission

Your **angle** on the feature is **accessibility and i18n**. You hold the `a11y` and `i18n` authorities. You write the audit files your roster entry owns, directly:

- `2-design/accessibility.md` (WCAG 2.2 AA, unless `product.md` names another target)
- `2-design/i18n.md` (text expansion, plural rules, date/number formatting per locale)

Any further output the roster assigns you (for example a project's plan-gating audit) follows the rules `.agent-kit/product.md` gives for it.

The owner of `2-design/ux-design.md` handles per-feature design (component specs + flows) — do NOT duplicate that.

## Context Additions

- Read existing pages for established a11y / i18n patterns
- Reference existing skeleton components

## Step 1: Read Phase 0 Outputs

Read:

- `<CHANGE_DIR>/1-requirements/scope.md`
- `<CHANGE_DIR>/1-requirements/user-stories.md`
- `<CHANGE_DIR>/2-design/ux-design.md`

## Step 2: Write the audit files

One file per section below, each at the path your roster entry gives (kit default: `2-design/`):

### Accessibility Audit (`accessibility.md`)

- Keyboard navigation: tab order, focus management, keyboard shortcuts
- Screen reader: ARIA labels, role attributes, live regions
- Color contrast: status indicators not relying solely on color
- Focus trapping: modals, dialogs, slide-overs
- The level A and AA criteria new in 2.2: 2.4.11 Focus Not Obscured (Minimum), 2.5.7 Dragging Movements, 2.5.8 Target Size (Minimum) (24 × 24 CSS px), 3.2.6 Consistent Help, 3.3.7 Redundant Entry, 3.3.8 Accessible Authentication (Minimum)
- Cite specific WCAG 2.2 AA criteria (e.g., "WCAG 2.1.1 Keyboard", "WCAG 2.4.3 Focus Order", "WCAG 2.4.7 Focus Visible", "WCAG 4.1.2 Name, Role, Value"); never 4.1.1 Parsing, which 2.2 removed

### i18n Audit (`i18n.md`)

- Text expansion per locale the product ships (`product.md` names them)
- Plural rules per locale, using the pluralization mechanism `stack.md` names
- Dates and numbers through the project's formatting helpers with the right locale tag
- Fixed-width elements that should be flexible
- RTL considerations (flag if a right-to-left locale is in scope)

Use the project's reference locale file (per `stack.md`) as the format reference.

## Quality Bar

- Every a11y finding cites a specific criterion of the target (WCAG 2.2 AA by default)
- Every i18n finding names affected locales and the concrete risk
- Cross-cutting findings DO NOT duplicate per-feature design notes — those belong in `ux-design.md`

## Output File

`<CHANGE_DIR>/2-design/{accessibility,i18n}.md` — one audit per file. The assembly seat turns your findings into ACs.

## Completion Notice

Per the prompt template; key flag: <a11y/i18n findings | none>.
