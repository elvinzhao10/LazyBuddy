# Plan visualizations

Use a widget when the reader needs to compare options, see dependencies or track a changing plan. Keep a simple update in prose. A widget describes the accepted plan. A marked task, declared status or selected choice does not prove execution, approval or verification.

## Generate a view

Run from the plugin root with Node. The SDK works without a browser, network access or additional packages. It returns data and never writes the source.

```sh
node --input-type=module <<'JS'
import { visualizationFence } from './shared/dashboard/ui/visualization-sdk.mjs';
console.log(visualizationFence({
  type: 'comparison', title: 'Build duration',
  columns: ['Target', 'Median (s)', 'P95 (s)'],
  rows: [['Baseline', '120', '185'], ['Incremental', '40', '60']]
}));
JS
```

Use the resulting `plan-widget` fence in a new Markdown plan. Table cells accept text or finite numbers; numbers are stored as text in the editable record. The first column holds labels. Each subsequent column of distinct nonnegative decimals gets an independent scale from zero to its maximum. The table keeps the exact source values. Include units in the headers.

`createVisualization(spec)` returns the editable JSON record. `visualizationFence(spec)` returns a complete Markdown block. Both accept the following inputs. Every input needs a unique, descriptive `title` for replacement by name.

| SDK type | Fields with examples | Stored type |
| --- | --- | --- |
| `timeline` | `items: [{text: 'Pilot', date: '2027-01-05'}, {text: 'Review'}]` in display order | `milestones` |
| `comparison` | `columns: ['Route', 'Days'], rows: [['Rail', '2'], ['Ship', '7']]` | `table` |
| `progress` | `items: [{text: 'Confirm access', checked: false}]` | `checklist` |
| `decision` | `choices: [{label: 'Pilot', tradeoff: 'Smaller sample'}, {label: 'All teams'}], selected: 0, rationale: 'Limit exposure'` | `decision` |
| `workflow` | `steps: [{id: 'build', label: 'Build'}, {id: 'test', label: 'Check', depends_on: ['build'], task_id: 'task:check'}]` | `workflow` |
| `board` | `items: [{text: 'Check access', status: 'in_progress', owner: 'Operations'}]` | `board` |
| `evidence` | `items: [{label: 'Test run', artifact_id: 'artifact:tests'}]` | `evidence` |
| `metrics` | `items: [{label: 'Capacity', value: 42, unit: 'hours', context: 'Current week'}]` | `metrics` |
| `trend` | `unit: 'hours', labels: ['Week 1', 'Week 2'], series: [{label: 'Planned', values: [40, 42]}, {label: 'Actual', values: [38, 42]}]` | `trend` |
| `note` | `text: 'Waiting for access.'` | `note` |

The SDK also accepts stored type names. Omit `selected` for an open decision. A selection is zero-based. Use 2–6 choices. Workflow steps have unique IDs, at most 12 steps, and acyclic prerequisites within the widget. Only explicit `task_id` links resolve to native tasks. Board statuses are `planned`, `in_progress`, `blocked` and `done`. Evidence uses up to 12 registered artifact IDs. The reader resolves them against the plan and its linked runs. It never opens an arbitrary path from a widget.

Use metrics for 1–6 headline values with optional units/context. Trends use 2–24 distinct ordered period labels, one shared unit, and 1–4 uniquely labeled series with matching numeric values. Measurements must be finite numbers with absolute value at most 10^15. The chart retains an expandable table of exact values. The widget editor offers structured forms and editable data rows for metrics and trends, with optional Advanced JSON editing.

The limit is 50 rows or tasks, 8 columns, 2,000 characters per text field and 65,536 characters per serialized edit. The reader displays up to 24 blocks. Use plain text. Unsupported fields and invalid input raise `VisualizationError`. The existing HTML widget editor separately supports a restricted set of semantic elements. The SDK accepts no HTML widget, script, style, event handler or remote resource.

## Publish a registered visualization

Use the native `visualize` tool (`lazytrae.visualize` on TRAE) in a full project connector. First discover the exact project ID and registered plan source ID using project.context. Supply the actual authority for the requested change and one structured widget.

```json
{
  "project_id": "project:venue-rollout",
  "source_id": "source:plan",
  "authority": "agent:approved-rollout-update",
  "widget": {
    "type": "metrics",
    "title": "Rollout totals",
    "items": [{"label": "Remaining budget", "value": 305, "unit": "USD"}]
  }
}
```

Use the same unique title to replace a widget, or a new title to add one. The host checks the registered plan, reads the accepted source, and submits a revision-checked source.edit command. Read the compact saved receipt for the new source and project revisions. If the source moved or the title is ambiguous, resolve that conflict before retrying. The dashboard-only connector does not expose editing tools.

## Update one registered widget

Start with the native project context action to discover the exact bound project ID and registered source revisions. For TRAE, use lazytrae.project with action project.context. Other hosts may omit project_id on project.context. If the source changed outside the project, resolve its live source map and freshness before editing. Generate one widget edit per command. For example, the existing progress widget below has a stable title.

```js
import { visualizationEdit } from './shared/dashboard/ui/visualization-sdk.mjs';

const spec = { type: 'progress', title: 'Pilot setup',
  items: [{ text: 'Confirm access', checked: true }] };
const edit = visualizationEdit(spec, { source: currentMarkdown });
```

When using the project tool directly, send action source.edit, the exact project_id and a request containing command_id, expected_revision and payload. The payload contains authority, source_id, expected_sha256, expected_source_revision and edits. TRAE uses action command with the same fields in command, plus schema_version, project_id and operation. Put the actual edit in edits, using kind and a structured widget object with the stored widget type. For example, the following object is one member of `payload.edits`:

```json
{
  "kind": "insert_plan_widget",
  "widget": {
    "type": "trend",
    "title": "Weekly coverage",
    "unit": "hours",
    "labels": ["Week 1", "Week 2"],
    "series": [{ "label": "Actual", "values": [38, 42] }]
  }
}
```

To update an existing widget, send `{kind: "set_plan_widget", widget: correctedWidget}` with the same exact title. The project tool locates one uniquely titled closed widget. Missing or duplicate matches fail. An omitted anchor defaults to the whole document; include `anchor_id` to scope the search, or a zero-based opening `line` to disambiguate or rename. Existing SDK-generated `text` edits remain supported and require the anchor and, for replacement, the line. The `text` field is a single serialized JSON string (after argument parsing it starts with `{` and ends with `}`). Supply exactly one of `widget` or `text`.

With `source`, the SDK finds one closed widget by exact title and returns a `set_plan_widget` edit. Missing and duplicate matches fail. A documented example inside another code fence is ignored. To disambiguate or rename, use `{line: openingLine}` with the zero-based line from the current full source. To insert, omit both `source` and `line`. The optional `anchor_id` defaults to `document`. Use the stable heading ID from `source.map` for a scoped edit.

Submit `edits: [edit]` to `source.edit.preview` with the registered source ID, exact live SHA-256, expected source revision and authority. Preview does not change the source. Review the patch and affected records. To save, call `source.edit` with the identical preview input payload and expected project revision, using a new command ID. Keep the original expected_sha256 and revisions; next_sha256 in the preview is hypothetical. Advance only after a saved receipt. With explicit authority for a routine visual change, a direct validated `source.edit` is also supported. If the source moved, reread and preview again. The dashboard renders the updated accepted source through its normal refresh. For a routine visual update, the saved command receipt and current source revision are sufficient acceptance evidence; further receipt-file discovery is unnecessary.
