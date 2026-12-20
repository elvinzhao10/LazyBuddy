# Dashboard service core

The Buddy service requires Node 18 or newer and the existing dependency-free
Python 3.10+ runtime. `python3` must be on PATH for descriptor-relative local
file reads; `--python /absolute/python3` selects the Buddy transaction bridge.
No npm install or sibling checkout is needed. The packaged `service-read.py`
is required on macOS as well as Linux; missing Python fails closed with
`UNSAFE_REFERENCE`. It never falls back to a path-only file read.

```
node lazybuddy-plugin/shared/dashboard/service.mjs start --project-root /private/tmp/dashboard-project --project-id project:demo --run-id demo
node lazybuddy-plugin/shared/dashboard/service.mjs status --project-root /private/tmp/dashboard-project --project-id project:demo --run-id demo
node lazybuddy-plugin/shared/dashboard/service.mjs stop --project-root /private/tmp/dashboard-project --project-id project:demo --run-id demo
```

The project path must be canonical and have no symlink ancestors. Supply
`--run-id` for a bound Buddy run or omit it for an initialized project.
`open` starts or reuses the same service and includes manual browser routes. The service binds literal `127.0.0.1`, always requests port 0,
and returns the actual URL and credential file location. Credential bytes never
appear in CLI output or URLs. Per-binding mode-0700 storage contains a 0600
credential and signed receipt. Status and stop validate signature, project/run,
PID start identity, Node executable digest, service digest and a fresh
authenticated challenge. Stop requests shutdown from that instance; it never
discovers or signals a port owner. A stale/forged receipt is a refusal, not
permission to launch or kill another process. Repeated stop after owned cleanup
returns `already-absent`. Keep a stopped binding's credential protected.

## HTTP contract

Every request needs the exact bound Host. POST additionally requires the exact
Origin (`http://127.0.0.1:<actual port>`); GET may omit Origin for local CLI use.
Foreign and `null` origins, duplicate security headers, query strings and
encoded routes reject. No permissive CORS response is emitted.

| Route | Authentication and result |
| --- | --- |
| POST `/api/session` | `X-Dashboard-Bootstrap` from protected credential file, `Content-Type: application/json`, body `{}`. Returns an expiring session token and expiry. |
| GET `/api/snapshot` | `Authorization: Bearer <session>`; returns `{snapshot,cursor,editability,queue_authority,evidence}`. |
| GET `/api/updates` | Same auth, optional `X-Dashboard-Cursor` from the previous response; returns a freshly reconstructed committed snapshot. |
| POST `/api/commands` | Same auth, exact Origin, typed command JSON. Actor is assigned by the session. 200 means durable run `pending_agent` (or original applied retry) or project queue `saved`; 409 means revision conflict; 422 means rejection. |
| GET `/api/evidence/<id>` | Same auth, opaque ID from snapshot references. Only current committed references are readable. Regular bounded files only; every ancestor is descriptor-pinned, links/FIFOs/replacements reject. Attachment content is inert `application/octet-stream`. |

Polling is intentionally immediate; there are no SSE subscribers or in-memory
event queues. Cursor continuity uses persisted revisions and source digests.
Foreign/old/gapped/rotated/corrupt inputs produce `resync_required`; malformed
or oversized cursors return 409 `RESYNC_REQUIRED`. Reconnect must reconcile a
fresh snapshot before writing. Retry the same command ID/content after a lost
response to reconstruct the original committed result, including after restart.
Changed content with the same ID rejects. Commands do not dispatch execution or
consume a plan revision. External approved plans expose
`EXTERNAL_PLAN_READ_ONLY`. The same command endpoint accepts
`create_queued_plan`, `amend_queued_plan` and `reorder_queued_plan` with the bound
project ID and `target.run_id: null`. Their expected revision is the independent
project queue revision; successful receipts stay `saved`, with plan revision 0
and null consumption. Ordinary run commands still target the selected run and
retain pending/applied semantics. Snapshot queue, readiness and acknowledgements
come from the combined locked authority read; its queue revision/digest also
participate in the poll cursor. Restarting or selecting another run preserves
the project queue. Browser activation, recovery, execution and consumption have
no endpoint; queue edits never start work.

The complete `.lazybuddy/dashboard` namespace is protected service storage,
including case aliases on case-insensitive filesystems. It cannot be attached,
copied into a new evidence archive, or downloaded as evidence. The authority
rejects it before reading bytes. Evidence hardlinks are unsupported and reject
at the open file descriptor, so alternate hardlink names cannot be archived.
Normal single-link project artifacts remain supported. Snapshot references
whose path or recorded original submission source is protected carry
`unavailable_reason: PROTECTED_SERVICE_ARTIFACT`; their download returns 403.
This also covers task references to a known protected-origin archive. Existing
submissions and historical files are retained; unavailable history is not
rewritten or deleted. Unreferenced workspace paths are never download routes.

Protected internal `/internal/challenge` and `/internal/stop` require bootstrap
authentication, exact Origin, instance nonce and fresh challenge. They are
lifecycle protocol routes, not browser command operations.

Limits: 64 KiB streamed body, 1.5 s body deadline, 8 KiB headers, 4 KiB cursor,
8 MiB response/evidence, 256 evidence references, 16 expiring sessions, eight
active operations, 32 sockets, five-second idle/slow-response deadline, existing
45-second bridge deadline. Shutdown drains admitted authority operations before
exit. Pre-promotion IPC loss aborts the child, with a 12-second startup watchdog.

## Adapter and asset boundaries

`service-adapter.mjs` exports `buddyAuthority` and `authorityFor(options)`.
Programmatic service hosts can provide `options.authority` implementing
`read(options)`, `execute(options)`, `project(input)` and
`readReference(options, relativePath)`. `project` must return the existing
bounded snapshot contract. The read result is passed directly to this trusted
projection seam; its state object is
preserved for B1's private compatibility proof. A sibling adapter supplies its
native authority and filesystem reader; it must not silently import Buddy's
Python requirement. Lifecycle/CLI binding in this increment is Buddy-specific.
No public HTTP consume, shell, patch, file-write or manual-pass route exists.

The Buddy adapter assesses completion from the same privately captured input
returned by `readInput`, using the installed package version, and passes its
opaque proof to `projectSnapshot(input, proof)`. No request field or JSON client
can supply a projector or completion proof. Only transaction-published producer
authority with a current successful executor, distinct successful verifier,
approved review and checked plan can promote a finished criterion. Other service
adapters remain conservative until they supply their own trusted composition.

The status-dashboard MCP keeps its existing read tools and adds
`dashboard_service` (`start`, `status`, `stop`, `open`) plus
`copy_task_context`. `open` returns the loopback browser entry and labels native
host loading unobserved. Context copy does not execute, consume a revision, or
verify work.

The trusted CLI defaults to the bundled `shared/dashboard/ui` directory; an
explicit canonical `--asset-root` remains available for bounded QA. Static
routes come only from the committed `ui/asset-manifest.json`, and every read is
bounded beneath the selected root. All other paths reject. The ordinary browser
page asks for the access key stored at the credential-file path returned by the
trusted service entry, sends it only as `X-Dashboard-Bootstrap` to
`POST /api/session` and clears the field. The browser keeps the expiring
session bearer in memory and uses origin- and tab-scoped session storage to
restore it after reload when the browser supports that storage. Restoration
revalidates the bearer with the running service before loading project data.
Expired or rejected sessions return to the access-key form. The bootstrap
key is submitted once per connection. Static responses use a restrictive
CSP, no-store and nosniff.

`start --port <1..65535>` optionally reuses a previously observed loopback port.
This lets the same open browser origin reconnect after a trusted stop/start. An
occupied port fails the start; the service never kills, attaches to or silently
falls back around a foreign listener. A running instance also rejects a
different explicit port instead of misreporting that requested origin.

```
node --test lazybuddy-plugin/shared/dashboard/test/service.test.mjs
node lazybuddy-plugin/shared/dashboard/qa/service-core.mjs --evidence-dir /absolute/evidence
```

On Node 18.0.0 run the test module directly because that release lacks `--test`.
The QA tool captures sanitized actual `curl -i` requests/responses, persisted
before/after data, lifecycle invocations and owned resource cleanup.
