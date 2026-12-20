# Changelog

## [2.0.1]

- Make portable asset inventory ordering deterministic across platforms.
- Align package, runtime and installation references for the patch release.

## [2.0.0] — Release candidate

- Visual project workspace for engineering, research and operations.
- Adaptive native collaboration with structured, editable visualizations.
- Updated setup, onboarding and release documentation.

## [1.4.2] — Release candidate

- Refined visual Canvas with editable metrics and multi-series trends.
- Adaptive native collaboration and scoped verification; bounded worker observations.
- Local release candidates pending publication.

## [1.4.1] — 2026-11-01

Prepare the combined verification/history/scale release, align package/runtime versions, document current native app routes and preserve deferred live acceptance. CodeBuddy uses its native marketplace/plugin manifests. WorkBuddy full-plugin behavior remains build-specific; its recovery route is Skills plus manually configured MCP. Do not equate the two applications.

### Verification, history and scale

Release **1.4.1** combines the former 1.4.1 and 1.4.2 verification, history and scale scope. Live-host acceptance is **deferred by the maintainer as of 2026-10-30**, and remains pending.

- Retain versioned verification scenarios, compare attempts by their source/criterion/plan subject, and promote an observed failure into an unverified regression scenario.
- Bind rerun review to the exact plan, criterion and captured source. Pending, rejected, stale and used approvals cannot authorize another native attempt; independent verification remains required.
- Inspect checkpoint/decision history through authenticated, paginated reads. Deduplicate identical runtime events with transactional recovery while retaining the original ledger and failed attempts.
- Preserve first-review plan bytes, correct legacy review-state updates, and harden owned-process cleanup against PID reuse and exit races.
- Reduce repeated replay and unnecessary review-source capture in measured local cases. These measurements do not establish whole-task latency, token or cost savings.

CodeBuddy and WorkBuddy remain separate acceptance surfaces. The current official platform audit records regional/version differences; temporary development loading does not establish persistent installation.

See the [1.4.1 completion record](docs/verification/1.4.1-completion.md).

## [1.4.0] - 2026-10-27 — official platform audit

Compare current official release indexes and feature contracts; document host-version observations and the IDE change-list limitation. Package checks do not establish host activation. See [the audit](docs/reference/platform-status-2026-10-27.md).

## [1.4.0] - 2026-10-19 — completion pass (UI overhaul, isolation, rescans, repin)

Complete the 1.4.0 surfaces: the per-repo dashboard store isolation and foreign-runtime refusal matrix as a family-wide test (8455d45); conservative adoptions from the six host-harness rescans — CodeBuddy plugin-uninstall and WorkBuddy MCP settings (e8d23e7) plus the active runtime badge (da1bc0a); the served observations, collectors, and admission-recheck surface (55bfde9) bridged into canonical accepted project state by the idempotent observe action (bb69609); and the full project-dashboard UI overhaul — tokens v2 family language with per-product accents (d576750), the native platform experience layer wired into every page bootstrap (f1db78c, 42baf90), the component library on those tokens (4925371), six redesigned views audited against the family checklist (T14–T19: 8bbf189, 0475f0b, fe210c3, 1bfc8dd, 852b2fa with 39c63e8, ade1f4e; checklist 850b46c), the de-tabbed shell with a static retractable sidebar and in-place navigation over a capped history stack (e919d71), the dark-first reference-fidelity depth pass (ea2ed06), navigation guards with the comprehension re-measure passing both targets on pointer and keyboard paths (7bd1048), and the measured-and-held performance budgets with two breaches fixed (dc06b45). Re-pin both vendored families at source revision `bb696092` — dashboard tree `e55a9c00…`, project tree `16561f3…` — adopted byte-identically by all six siblings (b60f58c). Honest residuals: host embedding, chat handoff, and wake stay unobserved; the journal and canonical observation stores keep their own numbering (observations adapter header); Qoder/Kimi wall-clock telemetry flake is pre-existing. See RELEASE_NOTES.md "Completion pass (2026-10-19)".

## [1.4.0] - 2026-10-07 — project platform

Add the persistent project platform on top of the vendored dashboard core: typed project/baseline/plan/proposal/reconciliation/observation contracts and runtime modules under `lazybuddy-plugin/shared/project/`, transactional AST editing of registered original Markdown through the shared command route and the chat project tools, deterministic reconciliation with authority-checked baseline amendments, native producer observations with usage and time accounting, local Git/worktree observation collectors, and the artifact/research indices. Distribute that tree to all six sibling packages as the byte-pinned project vendor family (`project.vendor.json`; re-pinned at T26 to tree `95c0e0fc…`, then to the final tree `1feb5646…` from source revision `537f393` at delivery prep), flip the CI project-family drift job to `--require-complete`, and align the family README so it no longer links files the family selection excludes. Honest boundaries: host embedding, chat handoff, and wake stay unobserved; conflict assessment is deterministic only (no semantic analysis); the Buddy-namespaced vendored `qa/store-boundary.test.mjs` is Buddy-side proof by design. See RELEASE_NOTES.md for the platform scope and boundaries.

## [1.4.0] - 2026-10-05

Vendor the family's portable dashboard core byte-identically as the family's vendoring source (`shared/dashboard/` plus the hash-pinned `shared/dashboard.vendor.json`), add the authenticated loopback browser dashboard with Work, Verification, and Plan-edit views, task inspector, evidence preview, and queue planning that never starts work, and extend the `status-dashboard` MCP server to six tools with `dashboard_service` and `copy_task_context`. Regenerate the marketplace route contract after the accepted payload changes (file count unchanged at 63; only the pinned inventory digest moved), and keep no-drift plan sync from rewriting state and events on cosmetic or fenced-example edits. Document the honest capability labels: browser, transactional edits, project queue, context copy, and observations are available; host embedding, chat handoff, and wake are unobserved; host readiness stays pending. See RELEASE_NOTES.md for the full 1.4.0 scope and residual limits.

## [1.3.5] - 2026-10-02

Execute real runtime-floor exercises, bound hook input while preserving refusal contracts, and distinguish documented native platform routes from legacy limits. Keep the core lifecycle Node.js 20 floor separate from optional LSP requirements. See RELEASE_NOTES.md for verification scope and pending native host acceptance.

## [1.3.4] - 2026-09-30

Transactional run and hook updates preserve concurrent changes. MCP tools use native content envelopes and isolate malformed requests. Lifecycle and native-host support boundaries are documented in RELEASE_NOTES.md; current-session host acceptance remains pending.

## [1.3.3] - 2026-09-28

Local candidate: restricted-role hook hardening, deferred MCP protocol endpoint, and Python cache inventory exclusion. See RELEASE_NOTES.md for verification limits.

## [1.3.2] - 2026-09-25

Verifier reports are written incrementally to run-scoped evidence and tied to task identity before completion. Stage checks use focused scopes and a compact digest; completion events replace active polling. Role-aware hooks deny out-of-scope writes when agent identity is present. Package version, runtime identity, and marketplace inventories are aligned; live host readiness remains pending.

## [1.3.1] - 2026-09-23

Follow-up fixes bind evaluation snapshots to bytes, report honest integrity and measurement scope, and close confirmed routing, isolation, and context-tool gaps. Removed obsolete agent-session attribution; NOTICE and LICENSE retain project credits.

## v1.2.3 — Platform compatibility patch (2026-09-14)

Validated host MCP declarations before use with typed errors naming the server and remediation. Actionable setup and status output keeps package readiness separate from host readiness. Plan parsing accepts both TODO heading spellings and rejects ambiguous task identifiers. Workflow and decision-memory features were deferred to v1.3.0.

## v1.2.2 — Streamlined adaptive context (2026-09-05)

Automatic workflow selection chose the smallest sufficient existing workflow from task risk and complexity without a special command. Compact task packets kept every safety, approval, evidence, review, and completion gate. Added compact dispatch records with read-only pre-task provenance, safe argv validation, and identity-bound terminal-result recovery; hardened interrupted pre-state run recovery.

## v1.2.1 — Compatibility and release verification (2026-08-30)

Added a blocking cross-platform PR safety net and weekly Node compatibility coverage. Made efficiency evaluations standalone and corrected diagnostic and security fixtures while preserving their evidence and product-boundary checks.

## v1.2.0 — Evidence-bound execution and release integrity (2026-08-28)

Required fresh revision-bound completion evidence, atomic recoverable run state, task-owned leases, bounded cost telemetry, and deterministic risk-scaled verification. Bound host adapters to current executable and session fingerprints, hardened lifecycle ownership boundaries, and added release-version classification and synchronized paired-product parity gates.

## v1.1.0 — Native host readiness boundaries (2026-08-19)

Documentation-only release naming the native modes, public labels, and evidence scopes that keep package readiness separate from host readiness. It published no marketplace artifact and claimed no live host session.

## v1.0.3 — Adaptive harness (2026-07-20)

Durable local-first onboarding and lifecycle with the adaptive harness contract shared byte-identically across the family, paired sha256 digest parity, and no runtime coupling between repositories. Host readiness stayed pending throughout.
