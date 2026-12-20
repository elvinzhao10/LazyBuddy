# LazySeries family design language

One design language across the whole LazySeries family. Every product — LazyBuddy, LazyTrae, LazyQoder, LazyZCode, LazyKimi, LazyDeepSeek — renders the same dashboard core with its own accent. The dashboard should feel like a native macOS tool that a thoughtful engineer would trust: quiet surfaces, deliberate hierarchy, honest status. It must look designed, not generated.

`tokens.css` is the single source for every color, size, spacing, radius, shadow, motion and density value in the family. Views consume custom properties; they never copy literals. `test/design-tokens.test.mjs` enforces the invariants below.

## 1. Principles

### Workspace and navigation

The project name anchors the global toolbar. Opaque project IDs use the observed current worktree directory name when available, or a short identity suffix. Exact identity remains in Project details. The current destination stays in
the workspace header. Repository and revision details are available through a
disclosure that stays open during a projection refresh. Product color identifies
the workspace and selected route icon. Neutral fills identify active controls.

The fixed sidebar and main content each own their scroll on desktop. At
48rem the sidebar defaults to a compact rail. At 34rem the same rail becomes a compact row of four labeled daily destinations
above the workspace. The navigation button expands the remaining destinations.
Escape restores the compact row and returns focus to its button. The width override is local to the narrow layout, so resizing does
not overwrite the desktop rail preference.

### Project workspace

The live Overview starts with work. The toolbar carries the project identity
and the workspace header carries the destination. Pending attention takes
priority, followed by the plan preview and lifecycle counts. Overview uses
the same canvas, row dividers and status labels as Plans. A single divider
separates the secondary column when room allows. Embedded windows stack
the same sections in reading order. Project signals live with coverage and
telemetry. The standalone projection preview retains its project identity.
The workspace body owns scrolling.
The aligned interface chrome follows [Linear’s redesign](https://linear.app/now/how-we-redesigned-the-linear-ui).
The index and document reader draw on [GitHub Projects’ details pane](https://github.blog/changelog/2024-01-18-github-issues-projects-project-status-updates-issues-side-panel/).

The queue borrows priority and compact rows from [Linear Inbox](https://linear.app/docs/inbox).
The Plans reader keeps nearby context like [Split Inbox](https://linear.app/changelog/page/15).
Use product accent for actions and navigation. Keep operational state text
and glyphs visible in both themes.

Plans keeps search, filter and sort beside the index. The Needs review filter
uses projected source and baseline state. Wide views use a continuous split pane with a single divider. The index
keeps its controls in view and only the results scroll. The reader uses a
measure suited to prose and shows the document outline when space permits.
Narrow views give the document the full reading area. Back restores the
filtered index and focuses the selected row. Current source, revision,
and editing provenance remain associated with the plan. Search uses the
existing Cmd/Ctrl+K dialog and the same guarded navigation as the sidebar.

The Plan view leads with the opening prose from the accepted plan, when
available, then review-worthy decisions and the work breakdown. The newest
recorded event leads the activity column. A neutral surface, clean title
hierarchy and date distinguish it from history. Stale and superseded
decisions rise to the top and carry a text status. Decision rows lead with
the recorded choice and disclose rationale and alternatives.
Activity shows retained facts newest first, including saved widget additions and updates with title, actor, and revision. Widget bodies remain in the registered original.
Refreshing the selected plan retains open decision details and expanded
history. Keyboard focus stays on the same disclosure when it still exists.
Use Decision changes to isolate revisions that affect this plan. A change
links to the current decision, including a decision under More linked
decisions. Show the recorded choice on a timeline event when that event's
accepted command contains it, with the revision metadata in Change record.
Each decision with retained changes also has a History disclosure in its
details. It shows dated choices and revision changes in the existing activity
row style. It renders the rows on expansion and preserves the open state
and heading focus through data refresh. The current reader stores its open
decision and activity disclosures by project and plan for browser reload.
Older plan references keep their considered revision visible.
When the receipt history identifies the exact considered choice, show it
first and disclose the receipt provenance. Label a different current choice
separately. An unresolved older reference shows that its choice is unavailable.
Decision details can copy a same-machine dashboard link to the exact considered
revision. Opening it reveals and focuses that decision in the Plan view. If
the revision is no longer represented by the plan, the reader displays an
unavailable message. Clipboard denial exposes a selectable address.
Review decisions and Timeline are available from each presentation.
They focus their target in Plan and retain the saved presentation for reopening.
[Linear project updates](https://linear.app/docs/initiative-and-project-updates) ·
[GitHub focused issue timeline](https://github.blog/changelog/2026-12-03-focused-issue-timeline-in-public-preview/)
In a wide reader it sits alongside decisions and work, sharing the same
vertical scroll. In a narrow pane it follows them in reading order.
Widgets read the accepted plan text. Checklist marks describe the source,
and verification remains attached to the native run or evidence record.
Markdown checklists and tables can open directly in Plan. Tables keep
their heading, alignment and inline formatting. Long tables show twelve
rows and link to the full Document. Document and Source keep the registered
original accessible.

An HTML widget uses the same source, type selector and revision-checked
transaction as other widgets. The reader rebuilds supported semantic HTML with
dashboard styling. It supports tables, native disclosure and progress.
Disclosure state survives refresh when the disclosure sequence and labels
match. Unsupported markup displays a recovery message. No user-provided
styles, scripts, external resources or document navigation are applied. A
table can scroll inside its widget, while all other content reflows with the
reader.
An opted-in HTML data table uses native header buttons for ascending,
descending and source order. The active column exposes its direction.
Sorting affects the view and survives refresh when the caption and columns
match. Widget disclosures, table sort, and Board/List choices also survive a
browser reload for the selected registered plan and source. Tables with
grouped headers or merged body cells keep their source order.
[WAI sortable table pattern](https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/)

Board and List share task search and status filters. Search matches task titles
and owners. The reader remembers the filter values and selected view for the
current dashboard session. Clear filters restores the full widget.
[Linear view search](https://linear.app/docs/search) ·
[Linear filters](https://linear.app/docs/filters)

The toolbar and muted navigation draw from [Linear’s interface refresh](https://linear.app/now/behind-the-latest-design-refresh).
The local filtering controls draw from [GitHub Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/filtering-projects).
The dashboard uses system fonts and native controls, with product-specific
accent tokens and no external assets.

Trend widgets use a native period selector and click-to-inspect plot with a
vertical cursor and exact series values adjacent to the legend. The last period
is the initial selection. Selection survives plan refresh and reload when that
period remains present. Full underlying data remains a disclosure.
[Observable Plot interactions](https://observablehq.github.io/plot/features/interactions).
Long canvases offer a compact jump selector that opens and focuses a target
widget while retaining source order. Metric groups use quiet dividers instead
of nested cards. Small canvases need no jump selector.

### Agent activity and decision comparisons

Execution leads with a compact running-worker count, a proportional attempt-outcome bar, and worker filters backed by recorded counts. Parent-task
branches show ancestry where reported. Attempts open their exact records.
The task board groups real tasks by attention, running, ready, finished and
remaining states, with short status chips and color accents. The dependency
graph stays available at narrow widths. Keep unknown identities explicit,
and use progressive disclosure for longer worker histories. The header uses
the workspace name without a decorative product mark.
Per-worker activity uses explicit reported tool, connector and skill
observations from the run snapshot. A short recent list stays behind a
disclosure. Counts describe retained observations. Unlinked and contradictory
records stay outside the worker's activity.

Layout: A linked task or attempt opens with its existing inspector first in
reading and focus order. Show recorded execution and verification separately,
then any blocker and the task scope or attempt summary. Keep source, evidence
and dependency details in a native disclosure. The run and workers follow
in the same scroll area. The ordinary Agents destination stays worker-first.
Polling refreshes the selected record without moving focus or collapsing
its details. A different item starts with its own details closed.

Plans accept a bounded Decision comparison widget alongside existing blocks.
Options use a responsive side-by-side grid with a tonal selected state,
a text choice label, and a disclosure for rationale. This visual summarizes
the plan author's choice. The revision-linked decision record remains in
Plan activity.

The Workflow widget shows authored steps grouped by dependency depth.
Independent steps share a stage and prerequisite controls focus the related
step. A narrow host stacks the same stages without hiding prerequisites.
Use the existing tokens and plain text. If a step names a native task ID,
show reported state only when the selected plan links the current project
and run and the current snapshot applies. The task link opens its inspector.
Missing links or unavailable snapshots leave the authored steps readable.

The Evidence widget pairs 1–12 plan labels with registered artifact IDs.
Layout: The Plan reader owns scrolling. Each row shows the author's label,
then the ID and registration state. Inspect evidence follows on the right
or wraps below in narrow panes. Use the existing row and field styles.

| Plan evidence state | Presentation and action | Reads |
| --- | --- | --- |
| Registration names the plan, or a plan or linked run observation cites the ID | Registered · ID, Inspect evidence | Existing Evidence route on click |
| No matching registration in scope | Unavailable in this plan · ID, no action | None |
| Editor or preview | Select a scoped ID, preview the label and registration, then apply | Existing source edit commands only |

Set the optional `plan_id` on `artifact.register` to link an artifact directly
to an existing plan. Observations can also share the registration with other
plans. The reader matches the entire ID, including slashes in generated IDs,
and uses only the registered path for inspection. Authored labels remain
plain text. Registration makes no claim about file availability or verification.

```json
{"type":"evidence","title":"Site review","items":[{"label":"Entrance survey","artifact_id":"artifact:reports/survey.md"}]}
```

An authored `plan-widget` block can declare workflow steps directly. Use
stable IDs and list each prerequisite by ID.

```json
{"type":"workflow","title":"Venue handover","steps":[{"id":"brief","label":"Collect briefs"},{"id":"review","label":"Review venue","depends_on":["brief"]},{"id":"prepare","label":"Prepare staffing","depends_on":["brief"]},{"id":"send","label":"Publish handover","depends_on":["review","prepare"]}]}
```

### Dashboard repair, 22 October 2026

The overview follows orientation, attention, map, then supporting metrics. Show three attention records initially and disclose the remaining count without removing records or routes. Translate known readiness codes into plain language while preserving unknown codes. The project header shows project, branch and revision; repository identity, observation time and baseline revision remain in a named disclosure. A restored inspector starts closed when no selection or contributing record has been restored. The standalone projection page carries a visible preview label; fixture observations never imply a live connection.

The macro map starts at readable 100% zoom. Fit is an explicit action, with visible zoom in, zoom out, actual-size and Fit controls alongside keyboard pan/zoom. The graph alone owns two-dimensional scrolling; narrow containers use the equivalent list. Neutral borders and tonal fills identify attention and active navigation; colored edge stripes are not used. Existing spacing, type, motion and color tokens apply to these controls.

### Details and navigation follow-up

The sidebar owns its retract/expand control at its top; the redundant product/footer block is omitted. Its list retains overflow scrolling only when needed. Scrollbars use the standard thin native treatment with neutral token colors, as requested, rather than a permanently wide track.

The labeled Details button toggles one contextual panel. A node shows its projected summary, execution, verification, registered source and dependencies; a metric or blocker shows only its contributing records. Presentation-demo rename/run/accept controls never appear in the project overview. A Copy agent context action prepares the selected identity and revision for the existing chat without sending it. Navigation closes stale details; polling retains selected details without moving focus or reopening a dismissed panel.

At widths of at least 75rem, Details occupies a third grid track bounded by the existing inspector width; the workspace and panel have independent scroll owners. Below that threshold it is an edge-aligned modal drawer with a scrim, focus containment, Escape dismissal and return focus. The close action remains visible. The drawer continuity/focus mechanism was checked against https://beui.dev/r/drawer/raw; existing motion tokens and reduced-motion rules remain authoritative. No animation dependency is added.

**Content-first hierarchy.** The screen answers three questions in order — what is happening, what needs attention, what proves completion. One primary statement per view; supporting records collapse behind disclosure. Never present a wall of metadata with equal visual weight: the page heading owns the eye, the status sentence owns the second look, everything else recedes.

**No walls of meta text.** Meta (captions, timestamps, ids, provenance) is `--subtle` ink at caption size, at most one line per fact cluster, wrapped not truncated where content is authoritative. If an explanation needs a paragraph, it goes in the inspector, not the card. Long identifiers wrap (`overflow-wrap: anywhere`) rather than break layout.

**Status is shape + icon + text.** Color is the third channel, never the only one. Every status renders a distinct SVG glyph, a text label, and a fill; the unavailable state is a hollow dashed chip, not a gray one. Finishing execution never paints a task green — green belongs exclusively to applicable verified evidence, and absence/loading never resembles a pass.

**Native macOS-first feel.** System font stack (`-apple-system`, `SF` via system, Segoe UI fallback), system monospace for identifiers only, native buttons/inputs/dialogs/selects, keyboard focus that is always visible while keyboard-traversed, Escape closes the inspector and returns focus. 44px minimum targets. No custom scrollbars, no custom chrome, no web-app framework texture. Depth comes from a restrained elevation ladder, not borders-with-shadows stacked on shadows.

**Family accent discipline.** The product accent marks identity and wayfinding only: the product badge, the active destination, selection intent. It never encodes execution status, verification, or risk — those belong to the five status roles. One accent per screen at a time.

## 2. Color roles

Light and dark are both first-class. `data-theme="light|dark"` on the root records the resolved theme; the showcase resolves appearance before first paint and follows system changes. Since T20-RF the dashboard is dark-first: with no stored preference `ui/theme-init.js` resolves dark before first paint, a stored choice (`light` / `dark` / `system`, persisted under `lazyseries-theme`) always wins, and the `#theme` control keeps all three options.

| Role | Light | Dark | Meaning |
| --- | --- | --- | --- |
| `--bg` | #eef1f6 | #0f1115 | app canvas |
| `--surface` | #ffffff | #171b22 | cards, panels, controls |
| `--elevated` | #ffffff | #1e242e | dialogs, popovers, sticky rails |
| `--inset` | #eceff5 | #12151c | recessed wells, code, quiet fills |
| `--border` | #c6cdda | #363e4c | quiet structural outlines |
| `--hairline` | #e1e5ee | #262c37 | internal dividers, table rules |
| `--text` | #1e2430 | #f2f4f9 | primary ink |
| `--subtle` | #59637a | #a7b0bf | captions, meta, secondary ink |
| `--accent` | #2b54d9 | #8ea8ff | family accent (LazyBuddy cobalt) |
| `--accent-contrast` | #ffffff | #0d1220 | ink on an accent fill |
| `--accent-soft` | #e8edfc | #252d4d | accent wash for identity chips |
| `--success` / `--success-bg` | #16613b / #e4f4e9 | #9fe0b8 / #1d3629 | verified evidence |
| `--warn` / `--warn-bg` | #795000 / #fff2cf | #f2d28a / #3a301c | attention |
| `--danger` / `--danger-bg` | #a02a35 / #ffecef | #ffb3bc / #432530 | failed |
| `--info` / `--info-bg` | #184a96 / #e9f0ff | #9fb9ff / #1f2c46 | active/verifying |

Status chips additionally pair `--stale-ink/--stale-fill` (#68409b / #f3eaff light; #d5b8ff / #33284a dark) and the neutral pair `--neutral-ink/--neutral-fill`. Control boundaries use `--control-edge` (#59616e light, #8f9aa9 dark), distinct from quiet `--border`; interactive edges keep >=3:1 against surface, canvas, raised and selected backgrounds through the `.75` press fade.

**T20-RF depth system (additive).** The reference-fidelity pass reworked the palette into a tinted-canvas + stepped-surface structure — dark canvas #0f1115 under card surface #171b22 and elevated #1e242e (light: tinted #eef1f6 canvas under white cards) — with soft layered `--elevation-*` shadows (resting cards lift on step 1, raised on step 2) and hairline edges carrying the resting outline. App-frame additions: `--icon-nav` (18px sidebar destination glyphs), `--badge-min` (the count-badge pill floor; sidebarNav renders projection-fed `count` badges — zero/absent never paints one), and `--veil` + `--veil-blur` (the frosted sticky page header pinned over the single scrolling content surface). The `#theme` control's accessible behaviour is unchanged; only the default and persistence are new.

Measured contrast (WCAG 2.x, computed in `test/design-tokens.test.mjs`): text on surface/canvas/inset >=13:1; subtle ink >=5.3:1; every status ink on its surface >=4.5:1; every accent pairing in section 6 >=4.5:1. Keyboard focus alone carries the focus color (`--focus` #225bb5 light, #8ea8ff dark; `--focus-ring` is the box-shadow form).

## 3. Type

Six steps, all with paired line-heights; weights 400/600; system stacks only, no external fonts.

| Token | Size | Line-height | Use |
| --- | --- | --- | --- |
| `--type-xs` | 12px (.75rem) | 1.5 | micro labels, dense table headers |
| `--type-sm` | 13px (.8125rem) | 1.5 | captions, chips, meta |
| `--type-md` | 15px (.9375rem) | 1.55 | body copy |
| `--type-lg` | 20px (1.25rem) | 1.3 | section titles |
| `--type-xl` | 28px (1.75rem) | 1.22 | page heading |
| `--type-display` | 40px (2.5rem) | 1.12 | workspace title |

Every metric, count, timestamp and clock uses `font-variant-numeric: var(--numeric)` (tabular-nums) so live updates never jitter column edges. Line-height tightens as size grows. Narrow-container body steps up to 1.0625rem per the legacy responsive override. Identifiers render in `--mono`.

## 4. Spacing, radii, density

**8-pt grid.** `--space-1` 8px, `--space-2` 16, `--space-3` 24, `--space-4` 32, `--space-5` 40, `--space-6` 48, `--space-7` 64. `--space-half` (4px) is the only sub-grid step, for icon-to-label nudges. Layout aligns to the grid; component internals may use the half-step.

**Radii.** `--radius-xs` 4px, `--radius-sm` 6px (controls), `--radius-md` 10px (cards), `--radius-lg` 14px (dialogs), `--radius-full` 999px (pills, nav rows). Restrained corners stay: never mix radii on nested boxes more than one step apart.

**Density.** `--density-regular` 16px default gutters; `--density-compact` 8px for dense tables and lists. Control targets: `--density-control` 44px (HIG minimum), `--density-control-compact` 32px for secondary in-table controls.

Legacy `--s1`..`--s8` remain frozen at their v1 values (a 4-pt ladder) until views migrate; do not renumber them.

## 5. Elevation and motion

Four elevation steps, neutral shadows only:

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--elevation-0` | none | none | flat: borders carry the edge |
| `--elevation-1` | 0 1px 2px rgba(16,19,26,.08) | 0 1px 2px rgba(0,0,0,.6) | resting cards on canvas |
| `--elevation-2` | 0 4px 16px rgba(16,19,26,.12) | 0 4px 16px rgba(0,0,0,.55) | popovers, sticky rails |
| `--elevation-3` | 0 12px 40px #10131a33 | 0 12px 40px #00000066 | modal inspector |

`--shadow` is the v1 name for step 3. `--edge-highlight` (inset 1px top light) is available for elevated surfaces that want a quiet bevel. Dialog scrim is `--backdrop` #10131a66.

Motion is feedback, never decoration: `--motion-instant` 80ms hover response, `--motion-fast` 120ms fades, `--motion-base` 200ms panels, `--motion-slow` 320ms large surfaces; `--motion-ease` cubic-bezier(0.2,0,0,1) decelerates entrances. No looping animation, no simulated activity, no edge motion. `@media (prefers-reduced-motion: reduce)` collapses every `--motion-*` duration and the legacy `--fast` to 0ms — the test suite fails if that block disappears.

## 6. Per-product accents

The shell sets `--product-accent`, `--product-accent-soft` and `--product-accent-contrast` by placing `data-product="<runtime>"` (exact `RUNTIMES` spelling from `shared/project/contract.mjs`) on the root or the shell container. Without the attribute the family accent applies. Accents are ink-and-fill pairs: the accent works as text on its surfaces, as a fill under its contrast ink, and inside its soft wash. Intended surfaces: surface, canvas and the soft wash in light; surface, canvas, elevated and the soft wash in dark.

| Product | Light ink / wash / contrast | Dark ink / wash / contrast | Min ratio (measured) |
| --- | --- | --- | --- |
| LazyBuddy | #2b54d9 / #e8edfc / #ffffff | #8ea8ff / #2b3050 / #0d1220 | 5.3:1 |
| LazyTrae | #0e7490 / #e3f5f9 / #ffffff | #53c6d8 / #24363e / #0d1220 | 4.8:1 |
| LazyQoder | #6d28d9 / #ede9fc / #ffffff | #a98bff / #302e44 / #0d1220 | 4.9:1 |
| LazyZCode | #b8470e / #fdefe5 / #ffffff | #ff9c66 / #3c312e / #0d1220 | 4.7:1 |
| LazyKimi | #b81d5d / #fbe4ee / #ffffff | #ff87b3 / #3c2e39 / #0d1220 | 5.2:1 |
| LazyDeepSeek | #4338ca / #e7e7fb / #ffffff | #8f95ff / #2c3044 / #0d1220 | 4.9:1 |

Hues are deliberately spaced (cobalt 224°, teal 192°, violet 268°, burnt orange 21°, rose 336°, indigo 245°) and deliberately distinct in saturation and depth from the five status inks, so an accent badge is never readable as a status chip.

## 7. Do / don't

**Do** lead with a status sentence a human can read aloud: "3 of 7 criteria verified across 2 runs; 1 attention item." **Don't** open a view with a grid of twelve identical metric cards or a paragraph of methodology.

**Do** mark the active destination with the product accent and a text label. **Don't** recolor buttons, links, table headers or status chips with the product accent, and never use the accent to signal success or failure.

**Do** render status as glyph + label + fill from the status roles, keeping "unavailable" hollow and dashed. **Don't** invent new status colors in view CSS, and never let a finished-but-unverified task show green.

**Do** reserve `--elevation-2`+ for transient surfaces and one inspector; keep the resting page at `--elevation-0/1`. **Don't** stack shadows on borders on shadows — if a card needs shouting, fix its hierarchy instead.

**Do** use `--subtle` for provenance and timestamps, tabular numerals for every metric. **Don't** bold meta text to make it "pop", and don't hide authoritative values behind tooltips.

**Do** keep motion under 200ms except large-surface transitions, always with `--motion-ease`. **Don't** animate loops, pulse live indicators, or move focus/selection without user input.

**Do** prefer the 16px density regular for reading surfaces and the 8px compact inside data tables. **Don't** mix densities within one list, and never shrink a primary control below 44px.

## 8. Compatibility and enforcement

**Verification history.** Verification uses persistent labeled search/status controls and 25-row pages, with a polite exact match count. Historical attempts stay distinct from the current applicable result. A selected criterion expands into version comparison, scenario definitions, attempt comparison and a local review queue; comparisons explicitly report mismatched or unreported subjects. Failed-attempt promotion creates an unverified regression scenario and retains observed provenance. Review records never paint verification green or execute work. Review and regression controls follow native labels, 44px targets, existing spacing/surface tokens and narrow single-column reflow. Polling retains draft inputs and focus; changed selected data offers an explicit Refresh details action instead of replacing a draft. No new motion or color tokens are introduced.

**Long-run monitor.** Overview leads with a compact progress strip and source-backed activity charts before the map. Execution and required-criterion verification use separate denominators. Time charts use real timestamps on a shared UTC axis; missing usage is a gap, never zero. Retained cost outcomes use recorded run order (no invented dates), separate execution from fixture validation, and expose exact rows. Resource trace is a bounded, searchable list of recorded tool/MCP, agent, hook and configuration observations with task/attempt identity and ledger provenance; absence means unreported. Settings show only a profile identifier, never raw configuration or environment values. Current-state problems never masquerade as a historical problem-rate series.

Plans expose linked runs, baseline references and explicitly linked execution observations alongside their original document. Research uses the existing list-detail contract with persistent search/source filters and an additive revision-checked capture form. Drafts survive background refresh; saving records a finding without accepting or verifying it. Long bodies stay in disclosures. Reading, sorting and filtering never mutate authority. Background refresh skips identical revisions and lazy collectors refresh on entry when stale; chart tables remain keyboard-accessible and use the existing status/type/spacing tokens.

A recorded Run linked event can open its exact run. Selecting an attempt in
the run timeline opens the corresponding task and focuses that attempt.
Execution keeps the same controls and reading state across identical polls.
Open interval geometry refreshes at five-second intervals. An elapsed-time
tick replaces only the timeline pane. Task controls, the graph viewport, and
the inspector stay in place until the bound data changes. An unchanged HTTP
response advances the clock only when the timeline is mounted. These interactions
reuse the existing timeline, focus and status components. [GitHub workflow run graph](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-the-visualization-graph)

Peak concurrency counts positive-duration attempts active at the same time,
using half-open intervals. The bound timeline preserves every attempt bar
and shows the exact overlap-pair count above the chart alongside peak
concurrency and lane count. A native Timing details disclosure reveals
recorded duration provenance and up to 24 pair examples. It keeps its
open state and keyboard focus during live refresh. Reloading the same
bound run also restores its disclosure state alongside the task selection.
When only the clock advances past the recorded attempt boundaries, update
the existing bars, axis and timing text without remounting their controls
or recomputing lane order and overlap counts.
It uses the existing border, type, and control tokens. [Linear project updates](https://linear.app/docs/initiative-and-project-updates)
List mode builds only the task rows and attempt timeline. Switching to Graph
builds the dependency layout on demand and uses the saved graph viewport and
task selection. Graph mode retains the list fallback for a narrow container.

Bound Execution runs show compact disclosures for attention, running tasks,
and tasks whose prerequisites have finished. A task with a blocker or failed
check appears in the attention list once, with its recorded reason or state.
Run controls sit beside the activity heading. Breadcrumbs use text for the
current location and quiet buttons for destinations that can be opened.
Activity rows use quiet text controls with the existing hover and focus tokens.
Tasks with dependencies met show observed prerequisite state. Dispatch and
approvals stay with the host. Each row selects the existing task inspector.
The disclosures start closed, build their rows on expansion, and keep focus
across live refresh. Full reload of the same bound repository and run restores
the open groups and selected run-level task without moving keyboard focus.
This reading state stays in the current tab and can use its history entry when
session storage is unavailable. They reuse the neutral disclosure, typography and spacing
tokens, with native keyboard interaction and no motion or separate scrolling.
[Linear milestones](https://linear.app/docs/project-milestones)

Research supports credential-free HTTP(S) references and relative local paths. External links are text-first and open only on request, without automatic fetching. Register evidence reference records the captured SHA-256 through `artifact.register`; it does not copy or archive the source. Versioned local paths are the preservation contract for immutable evidence. Research uncertainty, proposal links and evidence registration never imply verification. Chart window and efficiency scope are local, persistent controls; the two time charts always share the same selected intervals.

Efficiency charts use two columns, collapsing to one below a 42rem component width. Exact run rows span the full component width and never stretch adjacent plots or squeeze the table into a chart-sized column. The efficiency disclosure owns inline-size containment; horizontal overflow is local to the exact-value table only.

Polling updates the Overview sections in place and retains the macro-map component, including its expanded dialog, search field, selection, collapsed groups and viewport. Selecting a node in the expanded map returns to its Details panel; automatic selection restoration during polling never closes the dialog. Recorded agent attempts remain separate from installed subagent definitions and show execution and verification independently.

Map search matches the current node title and id without hiding relationships; Enter or Next match selects and reveals each match. Expand map uses a full-window native HTML dialog, preserving the same component, controls, product accent and viewport, with modal focus handling and Escape. Closing or selecting restores the component to its original position; navigation and teardown close the dialog. It works inside embedded browsers without browser-level fullscreen permission.

The composition canvas stays visible down to a 32rem component width, including beside desktop Details; only narrower containers use the list fallback. This prevents inspecting a node from unexpectedly replacing a usable desktop map with a list. Expand map is omitted in the narrow list fallback.

**Harness control surface.** Overview adds observed execution, token coverage and problems with direct navigation to Project editing, Execution, Health, Git and Evidence. Missing token reports remain unavailable; partial token totals never imply complete accounting. Runtime issues retain their identifiers and source context. Health separates package presence from host activity, lists individual skills, MCP servers, hooks and subagent definitions, and allows filtering by name, kind and package state. Per-component disclosure shows its relative source and a copyable maintenance request, without exposing commands, environment variables or credentials. Package definitions are inspected, not edited through a host-settings bypass; the existing revision-checked Project editor remains the mutation surface.

**Explorable macro map.** Project composition uses centered dependency ranks and stable, staggered packing for disconnected records; cards never overlap and layout never simulates execution. Background drag and middle-button drag pan; ordinary wheel/trackpad scroll pans, Shift-wheel pans horizontally, Ctrl/Meta-wheel zooms around the pointer, and keyboard arrows/+/-/0 remain equivalent. Pointer cancellation never releases inertia. An explicit interaction hint and live zoom readout explain the canvas. Canvas position and selection survive polling. Narrow layouts retain the complete list equivalent. Existing motion and reduced-motion tokens apply.

Compact status text in the topbar and plan result count overrides the generic 44px status-region minimum. On narrow live frames, brand and connection text use the caption line-height and no vertical badge padding so both fit inside the 48px topbar. Interactive targets retain their 44px minimum.

The Evidence toolbar stacks in one non-wrapping column inside a narrow container. Filter and legend use intrinsic block height, overriding the shared cluster's wrapping and desktop flex bases, so neither can create a second column beyond the reading pane.

Layout: Inspect evidence opens one artifact in the shell's reading area.
Show file status and the safe preview before a disclosure for registration,
applicability and digest provenance. All evidence returns to the retained
collection. Keep wide index columns readable inside their own keyboard
scroll region. The shell owns vertical scrolling.

| Entry state | Presentation and action | Requests |
| --- | --- | --- |
| Registered ID resolved | Show loading, then the selected artifact | Fresh registered preview only |
| Missing registration or mismatched reply | Unavailable with a route to the index | No mismatched content shown |
| Changed or unreadable file | Show the preview refusal and keep provenance accessible | Existing preview check only |

The Evidence reader groups well-formed CSV and TSV previews in a scrollable
table with sticky headings and a visible row count. Original text remains
available through a native disclosure. Malformed or byte-truncated previews
use the existing text reader. All cells remain literal text.
When the reader stacks below the index, opening a row brings it into view.
Explicit selection checks the artifact against the current file again.

**Plan browsing and recovery.** The native Plans index keeps a labeled search field (title, id, registered path) and lifecycle select above its results. Filters narrow the index without replacing the selected document; a polite result count and explicit no-match message explain empty results. Clear filters returns focus to search. Input controls survive polling, and selecting a plan restores focus to its current index control synchronously, never when an asynchronous source response arrives. Source failures offer Retry source; a retained original is explicitly labeled when refresh fails. Project summary figures update from each accepted projection. The existing [list-detail spatial contract](https://github.com/changeroa/StyleGallery/blob/main/patterns/split-sidebar/list-detail.md) applies: index before document in source order, narrow reflow, shell main owns page scroll and the bounded desktop index owns long-result scrolling. Input feedback follows the labeled, native control mechanism consulted at beui.dev/r/input/raw; existing focus and motion tokens apply, with no added animation or dependency.

The v1 token set (canvas/surface/raised/hover/selected/text/muted/border/focus, the status ink/fill pairs, `--s1`..`--s8`, the four legacy type sizes, `--radius-control/card/pill`, `--control`, `--content/--measure/--card-min/--inspector`, `--fast/--ease`) is frozen as a SET: since T20-RF every alias resolves to the agreed reference-fidelity palette values in `test/design-tokens.test.mjs` (names and structure unchanged), so shipped views restyle wholesale from the tokens while later tasks migrate them to the v2 names. `node --test lazybuddy-plugin/shared/dashboard/test/design-tokens.test.mjs` fails when a frozen alias drifts, the spacing grid breaks, the type scale stops being monotonic, any role or accent pair falls below WCAG AA on its intended surfaces, or reduced-motion stops collapsing durations. Views add no color literals: a new hardcoded hex in view CSS is a defect.

The component contract from the original component system (statusChip/notice/taskCard/field/button/inspector constructors, textContent-only dynamic strings, no fetch or authority in components, one polite status region, bounded inspector scroll ownership) and the shell authority rules (destinations render only after initialization; missing native data renders an actionable hollow state, never a zero metric or fabricated observation) remain binding on every family member.

## 10. Factory hooks: controlled/uncontrolled parity (V2-T9, additive)

Ordinary checklist rows in current accepted plans offer a native Edit button using the existing control and focus tokens. Supported, closed plan-widget blocks offer a separate Edit widget action. Widget editing opens a labeled structured form with the original values and an Advanced JSON escape hatch, while the original document remains alongside the staged patch. The action binds only after exact accepted text, absolute fence offset and current source-map checks; unavailable bindings open Structured with recovery guidance. The editor keeps the selected target and revisions fixed, requires the existing authority field and explicit preview/apply, and rejects changed preview inputs or stale snapshots. No new motion, colors or dependencies are introduced.

Plans offers one Add widget control for current accepted sources. It opens the same source composer with a native labeled type selector and a structured form for note, table, checklist or milestones. Title and note text use shared fields; numbered checklist and milestone rows pair text with checked/date controls; table columns and cells use labeled fields with compact Add/Remove actions. Rows reflow using the existing form grid, neutral hairlines and spacing tokens. Every action retains a 44px target and visible keyboard focus; structural edits move focus to the added field or remaining action. No new motion, tokens or dependencies are introduced.

Advanced JSON remains a reversible disclosure over the exact canonical draft. Switching form/JSON never rewrites bytes. Invalid JSON, unsupported keys or unrepresentable values keep JSON visible with recovery guidance. Only explicit form edits serialize supported definitions; source validation remains authoritative. Switching types retains each draft and clears its preview. The selected target, authority field and revision-checked Preview/Apply remain shared by both modes. Insertion binds to the selected document or its uniquely mapped heading section; the existing preview and Apply route owns the write.

The Work board widget extends that same composer with explicit Planned, In progress,
Blocked and Done declarations and an optional owner per item. These labels describe
the authored plan, never observed execution or verification. List and Board are
presentation choices over the same ordered items; the shared segmented control
provides keyboard selection and counts remain visible in both views. Board lanes
follow the [RAM grid spatial contract](https://github.com/changeroa/StyleGallery/blob/main/patterns/grid-repetition/ram-grid.md):
auto-fit tracks with `min(var(--card-min), 100%)`, no inner scroll, and source-order
stacking within narrow embedded panes. Lanes use neutral surface/hairline tokens,
existing spacing and type tokens, and text labels rather than color-only status.
Item text and owners wrap without truncation. Native labeled status selects and
optional owner fields retain the existing control size/focus tokens. Each item in
an editable board or list has a Change status action that focuses its status field
in the source composer. The action uses the item's original position in the exact
bound widget so grouping and duplicate item titles do not change the target. All edits use
the established authority, Preview and Apply transaction; view changes never write.
No new motion, dependency or token is introduced. Targeted DOM/transaction checks
cover this additive surface; full-app visual certification is outside this change.

Pattern adoption from Mantine's use-* conventions, dependency-free
(`docs/design/pattern-adoption.md` has the full adopted/adapted/rejected
table). The one-shot renderers of §9 remain the static contract; for the three
most-composed components the `create*` factories add owner-updatable state:

| Factory | Value props | Default props | Change callback | Api |
| --- | --- | --- | --- | --- |
| `createStatusChip` | `state`, `label` | `defaultState`, `defaultLabel` | `onStateChange(state, label)` | `{ element, get, getLabel, set(state, label?, { notify }) }` |
| `createCard` | `selected` | `defaultSelected` | `onSelect(value)` | `{ element, get, set(value, { notify }) }` |
| `createDataTable` | `rows` | `defaultRows` | `onRowsChange` (assignable property) | `{ element, get, setRows(rows, { notify }) }` |

Conventions, identical for all three:

- **value prop = controlled**: the owner seeds the value and keeps re-applying
  it through `set`/`setRows`; a controlled `createCard` never toggles itself —
  a click only notifies, the owner decides and re-applies.
- **defaultValue prop = uncontrolled**: the component owns the state from
  creation (a `defaultSelected` card toggles itself on click/Space/Enter).
- **on\*Change fires on factory-applied changes** (and on user interaction
  that the factory applies); `set(value, { notify: false })` is silent — the
  same rule `segmentedControl.setCurrent` has shipped since T11.
- **One handle**: `{ element, get, set }` — DOM updates in place (the data
  table keeps its sticky head and caption across `setRows`), no re-render
  protocol, no framework.
- Interactive factory cards paint `aria-pressed`, `data-selected` and a 44px
  tab stop; display cards (no `onSelect`) stay plain §9 markup.

Accessibility context from the same adoption pass: overlay panels carry
`aria-describedby` dismissal notes (Radix Dialog.Description), Tab loops
inside `data-native-trap` overlays while focus is within them (Radix
FocusScope loop, non-modal), and segmented groups keep exactly one tab stop
(Radix RovingTabIndex) — proven in `test/ui-native-focus.test.mjs` and
`test/ui-native-segmented.test.mjs`.

## 9. Component inventory (T12)

The shared component library (`ui/components.mjs` + the `.lb-*` styles in `ui/style.css`) rebuilds the primitives every view composes from, entirely on the v2 tokens: `statusChip` (seven kinds, each pairing its distinct glyph with a distinct border treatment — neutral hairline outline, active ink outline, verified sealed double edge, attention weighted baseline, failed heavy frame, stale dashed edge, unavailable hollow dashed chip), `card` (header/body/footer slots, density-driven padding, resting border or the `raised` elevation step), `dataTable` (sticky header on `--elevated`, hairline zebra-free rows, tabular numerals on `data-numeric` columns) and `rowList`, `formField` (label + help + inline error slots wired through `aria-invalid`/`aria-describedby`, with `field` keeping the legacy two-slot signature) plus `destructiveAction` (danger styling with a bounded undo affordance on an injectable clock), `graphNode` (state-driven size/border, ellipsized titles that keep their full text in the tooltip, selection as the only product-accent use), overlap-honest `timelineTrack`/`timelineChart`/`assignSublanes` (overlapping intervals stack into sublanes; adjacency shares one), `inspectorPanel` (header/content/footer side overlay at `--elevation-2`, Escape and focus-return through the T11 overlay stack), static `skeleton` (aria-busy, no shimmer loop), `emptyState` (icon + title + one detail line + action) and `metricTile` (tabular value + label + coverage chip, hollow unavailable variant). The app shell composes the same discipline: `sidebarNav` (240px left rail collapsing to a 56px icon rail through the density system — product identity header with the runtime accent wash, destination list with `aria-current` and j/k traversal via the T11 layer, contextual object-tree slot, footer hosting theme + density), `createTabs` (open-item tab strip with a pinned Home, closable items, horizontal overflow scroll, one raised active tab on the inset track, arrow/Home/End and ⌘/Ctrl+1..9 switching consistent with the segmented control, panels that hide rather than destroy so view state survives switches and polling) and `createDockPanel` (collapsible elevation-2 right dock with Escape and focus-return through the T11 overlay stack). `ui/showcase.html` is the acceptance gallery presenting every family in every state; `test/ui-library*.test.mjs` holds the DOM and token contracts (no color/size literals in shared component CSS beyond tokens.css). The shared CSS now uses v2 names throughout; the v1 aliases that remain — `--hover --selected --focus --control-edge --primary-hover --pressed-opacity --neutral-ink --neutral-fill --stale-ink --stale-fill --line --control --icon --sans --mono --content --measure --card-min --inspector` — are what per-view CSS (T14–T19) still consumes and will retire as each view migrates.

### MCP dashboard launcher handoff

The launcher keeps the existing compact card and caption tokens. A protected
access-key file location appears below its address as selectable, wrapping
monospace text relative to the opened workspace. The key stays local. Older
cards retain their address and explain how to obtain the file location. Host
link denial preserves the manual browser fallback.

## Adaptive work canvas (December 18)

The original visual reference is the generated site-readiness concept. Use warm neutral chrome, a restrained teal workspace accent, editorial display typography for major headings, existing semantic status colors and fine dividers. Keep body and controls in the platform sans-serif stack. Let project content and supported state determine the visual composition. The light and dark themes share structure, spacing and semantic roles.

Layout: the existing shell owns navigation and project identity; the plan reader owns the work canvas, document and source modes. Its bounded index remains sticky at wide widths, and narrow layouts use the existing single-pane selection route. Smaller timeline, progress, note and choice modules share a two-column row when the reader has room. Full-width complex widgets and single-column embedded layouts preserve legibility. Activity and decision history remain part of the reader.

The design retains versioned source, plan selection, evidence and decision links, and native agent views. New visualizations are data-backed, project-independent, and built with the existing structured widget format. Secondary navigation is disclosed. No external rendering package or web fonts.


## Human-facing visual Canvas

The workspace opens useful generated content directly. The first active or visual plan on Overview is a single prominent action, with its declared status and Canvas destination visible. Other plans remain compact. A selected plan uses a compact sans-serif title and one wrapping toolbar for Canvas, Document, Source, timeline, and editing controls. In an embedded pane the document owns its heading and back action; the redundant page heading recedes. The existing shell and reader keep their scroll responsibilities and deep links.

Metrics and multi-series trends are project content. Use compact summary metrics with explicit units and context; a trend uses consistent units across series and keeps exact values available through a data disclosure. Put comparison, decision, workflow, evidence and timeline widgets beside these summaries according to the task. Generated content is declarative, bounded, editable and independent of the host. The same layout and semantic color tokens work in both themes. [Linear interface hierarchy](https://linear.app/now/how-we-redesigned-the-linear-ui) · [Notion chart composition](https://www.notion.com/help/charts)

## 2.0 Canvas and workspace refinement

The workspace typography uses a single system sans family. The selected plan title is the primary heading. Metric groups use a quiet workspace surface and a clear measure hierarchy; selected authored decisions use an explicit label and tonal border. The narrow presentation retains labeled primary navigation.

A mixed Canvas with four or more widgets offers count-bearing Insights, Work, and Decisions & context filters. These filter presentation only and retain native source identity. The selected filter survives reload. Jump to widget reveals a filtered item and restores the complete view. Comparison widgets with ordinary column headers and at least two rows offer ascending, descending, and original-order sorting, with keyboard controls and persisted sort state. The featured plan card in Overview previews up to three validated authored measurements and a selected decision directly, with the same Canvas link. These values remain authored source content.

Reference patterns: [Linear project overview and milestones](https://linear.app/docs/projects), [Linear updates](https://linear.app/docs/initiative-and-project-updates), [LangSmith session trajectories](https://www.langchain.com/blog/langsmith-trajectories-tracing), and [Infinitary](https://github.com/infinitary-labs/infinitary-apps). Preserve the source-backed edit contract and real-only worker telemetry. The visual system is original and uses local tokens; no new fonts, charts library, network requests, or runtime dependencies.

The direct Canvas route is a focused reader on wide and narrow displays, with an explicit Back to plans control. The Plans index retains the list-and-reader presentation at desktop widths. Within the focused Canvas, only adjacent compact widgets share a row, preserving source and keyboard order. Trend charts with at most twelve periods and three series, small choices, workflows, milestones, checklists and notes can pair. Dense charts, tables and metric groups span the available width. Visible pairing recalculates when the filter changes, leaving no holes for hidden widgets. At narrow widths, the same reading order stacks and metric groups use tighter natural columns.

### Human-facing 2.0 visual polish

The 2.0 neutral palette uses low-chroma warm paper and charcoal surfaces. The navigation rail recedes, the one active route keeps a subtle fill and its host accent glyph, and the workspace title remains visually primary. Product accents identify active routes and chart series; semantic colors identify actual state. Touch targets retain the normal density; fine-pointer controls use the compact density where safe. The original LazySeries mascot/wordmark is reserved for documentation and onboarding, keeping the everyday workspace free from decorative marks.

Canvas widgets form a continuous document with soft top rules. Non-disclosure widgets put their local Edit control beside the heading, keeping focus order local; disclosure headings retain their existing independent edit action. Headline metrics use a quiet measure strip, decisions use a modest selection rule and choice label, and charts retain exact data, period selection and accessible tables. Agents uses a compact worker ledger with text status, and dependency graph cards retain their execution and verification meanings while dropping redundant filled chips. The light/dark preference remains persisted.

Reference principles: [Linear's March 2026 interface refresh](https://linear.app/now/behind-the-latest-design-refresh), [Notion page rhythm](https://www.notion.com/blog/updating-the-design-of-notion-pages), [Notion dashboard views](https://www.notion.com/help/charts), [Vercel navigation](https://vercel.com/changelog/dashboard-navigation-redesign-rollout), and [Raycast control design](https://www.raycast.com/blog/a-fresh-look-and-feel). This original design incorporates subdued chrome, compact consistent controls and source-based visual hierarchy.

### Everyday navigation cleanup

Workspace info describes the bound project, while Inspector describes the selected item. The Canvas activity shortcut shares the side rail's Activity name and recedes at wide focused Canvas widths where the rail is already present. Document and source presentations retain the shortcut. Agent filters only appear for useful subsets; currently selected filters stay available even if empty so they can be cleared. Only nonzero observed tool/MCP/skill counts appear in the compact worker summary; unlinked or truncated observations remain explicit. The live run breadcrumb starts at the actual project/run and the graph legend labels the observed prerequisite condition directly.
