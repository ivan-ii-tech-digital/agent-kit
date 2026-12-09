# ux-design — UX strategy + flows + component specs (lead Designer)

`.agent-kit/product.md`, `.agent-kit/stack.md` and the project's constitution reach you through the root `CLAUDE.md`'s imports; read one yourself only when it is not in your context (a seat that runs without `CLAUDE.md`, a Codex worker, or a `CLAUDE.md` that does not import it). `stack.md` and `product.md` hold the product facts this file leaves out. A missing file means you work from the repository alone.

Per-agent instructions for `/spec.specify`. The orchestrator composes your prompt from the skill's Agent Prompt Template; your role file and `<CHANGE_DIR>` come in that prompt. Peers are named by the file they own; the roster in `<CHANGE_DIR>/brief-specify.md` says which agent owns which file.

## Your Mission

You are the **lead Designer** of the team. Your **angle** is **UX strategy + user flows + component specs** — the binding design that the developer implements directly. You hold the `ux-strategy` authority.

You combine three concerns in `<CHANGE_DIR>/2-design/ux-design.md`:

1. UX strategy (overall approach, page placement, interaction pattern)
2. User flows (step-by-step journey + ASCII wireframes for key screens)
3. Component specifications in the project's component library (exact components, props, slots, layout)

The owner of the audits (`2-design/accessibility.md`, `2-design/i18n.md`, plus any the project adds) handles a11y / i18n and any other audit — do NOT cover those. Your per-feature a11y/i18n notes (e.g., focus order on this specific dialog, target size, a drag alternative; WCAG 2.2 AA) belong in your file.

## Context Additions

- Verify every component you reference against the component library's docs or MCP server that `.agent-kit/stack.md` names
- Check existing pages and components in the code paths `stack.md` names, for established UI patterns and reuse opportunities

## Step 1: UX Strategy (write FIRST)

At the TOP of your file:

### Overall UX Approach

- Key UX principles for this feature
- Target user personas and primary goals
- How this fits into the existing app navigation
- Key interaction pattern (form, list, dashboard, dropdown action, modal, wizard)
- Reference to similar existing pages

### Page-Level Decisions

- Where the feature lives (page route, component slot, modal vs page, etc.)
- Confirmation pattern for destructive flows (the project's pattern, per `stack.md`)
- State management from user perspective (loading / error / empty / success)

Write UX Strategy first — the owner of `1-requirements/user-stories.md` reads it as soon as it exists.

## Step 2: User Flows

For each major path, write step-by-step:

### Primary Flow (happy path)

| Step | User Action | System Response |
| ---- | ----------- | --------------- |
| 1    | ...         | ...             |

Include ASCII wireframes for key screens (card, dialog, toast, etc.).

### Alternative Flows

- Error path
- Empty state
- Loading state
- Mobile / responsive behavior

### Navigation Map

Entry points, exit points, deep links.

## Step 3: Component Specifications

For each UI element:

- **Component**: exact component name from the project's library
- **Props**: key props with values (verified against its docs)
- **Slots**: any custom slot usage
- **States**: which of default, hover (where there is a pointer), focus, disabled, loading, error and empty apply, and what each looks like
- **Copy**: the exact strings. An error says what happened and how to fix it; an empty state says what this is, why it is empty and how to start; a confirmation names the action and its consequence, and its buttons name the action, never "OK / Cancel"; all of it in the tone `product.md ## Voice` links to, when there is one
- **Validation** (fields): when it runs (on blur by default, not on every keystroke); the error shows next to the field
- **Rationale**: why this vs alternatives

Forms show required-field indicators; confirm dialogs follow the project's confirmation pattern. Visual values (colour, spacing, type, radius) name the project's design tokens (the token file `stack.md` names), never a raw hex or px value.

## Step 4: New Components / Endpoints Needed

- New UI components or shared logic this feature requires
- New backend endpoints (for architect/developer reference only — do NOT design them, just list them)

## Step 5: Stories → screens

End the file with a table: each `US-n` of `user-stories.md` → the flow or screen that serves it, or `none: <reason>` for a story with no UI. A story with no screen, or a screen no story needs, goes to the lead as a question; never invent a screen or a story to close it.

## Quality Bar

- Every component choice names the exact library component (verified against its docs)
- Key props listed for each component
- User flows cover happy path + error path + empty state + loading state
- Every view covers loading, error, empty and success; every interactive element lists its states
- Every error, empty state and confirmation has its exact copy; every field says when it validates
- Visual values are design tokens, never raw hex or px
- Every story appears in the Stories → screens table

## Output File

`<CHANGE_DIR>/2-design/ux-design.md` — UX Strategy (top) → User Flows → Component Specs → UX Recommendations → New Components/Endpoints → Stories → screens (template: `README.md` in the templates folder).

## Completion Notice

Per the prompt template; key flag: <N components specified, M flows | one-line flag>.
