# SCADA Flow — executable platform

Implementation date: 2026-10-19. Engine: official Node-RED 5.0.8; runtime image uses Node.js 22. The original editor is themed with graphite surfaces, lime ports and controls, a SCADA toolbar, Properties/Input/Output/Docs inspector, and a bottom Debug Console.

## Architecture

The official editor owns graph manipulation, native node forms, credentials forms, multiple flow tabs, groups, Subflows, JSON import/export, clipboard, undo/redo, wiring and canvas navigation. It publishes Node-RED v2 graphs. There is no SCADA JavaScript graph interpreter. The earlier demonstration components remain historical design source; active `/flow` routes use `components/flow/platform.tsx` and the real editor.

The Next.js backend uses existing SCADA authentication and organization identity. PostgreSQL stores projects, membership, per-environment drafts, optimistic revisions, publications, reusable block versions and audit events. Organization scope is derived from the authenticated actor, never supplied by a request body. An explicit EDI administrator bootstraps project administration; WMS role fallback does not grant Flow authority.

The trusted gateway checks each HTTP request through the backend, caches authorization for at most five seconds and adds a project/environment scoped HMAC token. SCADA cookies and user bearer tokens are removed before forwarding. The internal runtime token is verified and then removed before an HTTP/WebSocket input can expose request headers to a user workflow. WebSockets reconnect after sixty seconds to refresh authorization. Gateway control secrets and encrypted native credential envelopes never reach browser responses.

Production execution uses a separate Docker container, private internal network and persistent volume for each project/environment. No runtime port or Docker socket is published to users. The trusted host gateway alone provisions containers. Current limits: three running environments on this 2 GB server, 192 MB memory, 256 MB combined memory/swap, 0.35 CPU, 128 PIDs per runtime; read-only root filesystem, no capabilities and no privilege escalation. Initial cold startup can take tens of seconds with the industrial packages.

## Editing, publication and recovery

1. Open `/flow`, create/select a project and choose Dev, Staging or Production.
2. Open Builder; drag native palette nodes onto the canvas. Double-click a node to edit parameters.
3. Drag from an output port to an input port. Native Switch rules determine the number of outputs. Connections are native `wires`.
4. Save draft writes graph, parameters and coordinates to PostgreSQL without changing the runtime. Credentials supplied by native forms are separately encrypted with AES-256-GCM. Stale draft revisions return 409 rather than overwriting another editor.
5. Deploy checks role, environment, runtime revision, draft revision, installed node types and executable-code policy. It waits for the native runtime-deploy event for the exact revision before acknowledging publication and recording the encrypted credential snapshot and graph version. The native API responds before asynchronous startup finishes, so its HTTP response alone is not treated as readiness. If activation or the history transaction fails, the gateway attempts to restore the previous runtime snapshot.
6. Trigger Inject, use Test input on a selected Inject or call an authenticated HTTP In hook. Debug and bounded trace events come from real Node-RED execution. The inspector shows actual latest Input/Output; an empty inspector means no observed message, not a generated example.
7. History restores an older graph to a draft or publishes an exact runtime rollback, creating another version. Rollback does not merge newer pending credentials. Other environments remain unchanged.

Native deployed flows, encrypted credentials and filesystem context persist in the runtime volume. Drafts and publication metadata persist in PostgreSQL. Filesystem context flushes every ten seconds; an abrupt host failure may lose the latest unflushed context. Unsaved browser edits are not durable.

## Reusable and programmable blocks

Select native nodes and choose **Создать блок** to convert the selection to a Subflow. Use the native Subflow form for name, category, icon, color, ports, documentation and environment parameters. Select a Subflow instance or open its tab, then Library → Publish selected Subflow. The export includes nested Subflows and configuration dependencies but excludes credentials. Publishing the same library name creates another version; older versions remain available. Add to palette imports an editable copy in any authorized project of the organization.

Function code requires both Admin and explicit trusted-code approval for that environment. Native On Start / On Message / On Stop, multiple outputs and `node.error` are supported. Exec, watch/tail and Function npm imports are blocked. All OPC UA types and industrial server nodes require the same trusted-code approval. The policy controls publication; stopping already approved running automations remains an explicit operator action.

Native File nodes require a fixed string filename inside `/data/files/`; dynamic/environment filenames and path traversal are rejected. This prevents workflows from reading process credentials or replacing Node-RED's own flow/settings files. Authentication keys are removed from the Node-RED process environment after startup and retained only in trusted module closures. Native user preferences store favorite node types; Favorites can return a saved type to the real searchable palette.

Custom node modules use the standard Node-RED `.js` runtime + `.html` editor/help package format. The included `node-red-contrib-scada-system` v1.0.0 is a working example. New executable packages require code review, tests and an administrator's platform image release. Arbitrary npm installation/upload through the editor is blocked. A browser-based package publication/review marketplace is not implemented.

## Integration status

| Capability | Actual status |
| --- | --- |
| Native Inject, Switch, Change, Function, HTTP In/Response, Subflow, Debug | Executed in automated tests |
| GS1/DataMatrix parser | Real structural parsing and GTIN checksum; no regulatory signature verification |
| FIFO/FEFO | Real computation over supplied batches and expiry dates |
| Event recorder | Real persistent runtime context, bounded to 200 events |
| WMS nomenclature lookup | Read-only adapter to the existing confirmed WMS contract; disabled until backend configuration, Admin binding and approved network connectivity exist |
| Catalogue lookup, storage cell, notification nodes marked TEST | Explicit message fixtures; no warehouse mutation or delivered notification |
| Modbus 5.60.2, OPC UA 0.2.355, native MQTT | Installed and inventoried; no live equipment connection tested or enabled |
| YMS / APS / QPass / regulatory code verification | No production adapter enabled; no invented endpoint |

Three templates are real editable Node-RED graphs: pallet GS1 validation with valid/invalid branches, FIFO/FEFO priority checks, and native Trigger based downtime detection/reset. Their write/notification actions use explicit test adapters. Production devices and warehouse mutations were not used for acceptance testing.

## Security and operation

Viewer reads; Editor edits and deploys Dev/Staging; Operator triggers/controls without graph publication; Admin controls membership, trusted code and Production. Alternate native single-flow mutation APIs are blocked so they cannot bypass publication history or Production restrictions. Module installation APIs are blocked. All inbound HTTP hooks, including GET, require operate permission. WebSocket input/output uses authenticated scoped upgrades and a runtime verifier; Viewer cannot trigger them. Anonymous public webhooks are not provided.

The host gateway binds only to the Docker proxy bridge, not a public interface. Nginx routes `/flow/editor/` including WebSockets and `/api/flow-runtime/` through it; existing EDI routes remain on port 3017. HTTPS stays on the existing certificate and reverse proxy. Service template and location snippets are in `flow-runtime/deploy/`.

Update a runtime image only through a reviewed platform release. Existing containers retain their current image. During an approved maintenance window stop the chosen environment, remove its container while preserving its `sf-data-<project>-<environment>` volume and network, then start through SCADA Flow. Do not remove a production volume to perform an upgrade.

Back up PostgreSQL, `/etc/scada-edi/runtime.env`, `/etc/scada-flow/gateway.env`, Nginx configuration, systemd service and all `sf-data-*` volumes together. Preserve the control master secret: native credential keys derive from it. Keep environment-secret backups root-only and encrypted off-host. Restore to an isolated environment first, using the same secrets and engine version; verify real output before promoting. The pre-change backup is `/opt/scada-edi/backups/20261019-real-flow/`. It contains secrets and is not a downloadable public artifact.

## Validation

- `npm --prefix edi-app run test:flow`: policy, scope, graph integrity and credential removal.
- `node --test flow-runtime/test/runtime.test.cjs`: real Node-RED processes, native Switch routing changes, Subflow, approved Function, actual HTTP POST and WebSocket echo, encrypted credential persistence, restart, forbidden operations, environment-key hiding, filesystem policy and three templates. Final run: 10 passed.
- `FLOW_TEST_ACCESS_FILE=<private fixture file> node --test flow-runtime/test/platform.test.cjs`: isolated PostgreSQL database and actual SCADA login, roles, organization isolation, CSRF, optimistic drafts, deployment, real observed messages, rollback, secret redaction, library reuse in another project, environment separation and restart. Test credentials are generated outside the repository; the production database is not used as the fixture.
- Linux Docker smoke test runs with no network/host ports and the production resource limits, deploys an actual graph, observes `{value:42,container:true}`, restarts the container and observes it again from persistent storage. Installed inventory: 59 node sets. Cold-start RSS was approximately 182 MiB; cgroup usage after startup was approximately 133 MiB under the 192 MiB limit.
- Browser acceptance: Inject, Switch and Debug were dragged from the palette and connected with the mouse; the condition was edited in the native form. Save/Deploy/reload retained the graph. Test input `42` appeared in native Debug, SCADA Debug and the selected Switch Input. A selected Switch was converted to Subflow, published as `Mouse-created Switch block · v1`, deployed, and passed the actual value 42. An Inject favorite persisted across a fresh editor session.

The full platform suite also passed on a closed Linux stage on the deployment server, using the actual Docker provisioner and a restricted test database: 8 passed again in approximately 106 seconds after activation confirmation was added. A separate Linux gateway test passed actual authenticated HTTP/WebSocket inputs, Viewer denial, GET-input CSRF checks, internal header isolation and expired-batch FEFO behavior. The existing production EDI container was not used as the test fixture.

Local screenshots: `verification/real-platform-editor.png` and `verification/real-platform-library.png` (verification directory is intentionally ignored by Git). Machine-readable test evidence is in ignored `flow-runtime/test-output/`; no fixture passwords or control keys are included.

## Before broader SaaS operation

This is a working initial platform, not a claim of production readiness for unrestricted external customers. Remaining work includes dedicated runtime workers and capacity scheduling, per-tenant quotas/billing, stronger untrusted-code sandboxing, approved per-target industrial egress, device/protocol qualification, real YMS/APS/QPass contracts, credential rotation and KMS integration, durable centralized event retention, off-host scheduled backups with restore drills, HA/DR, package approval UI, dependency lifecycle management and load/security testing.

Dependency audit after compatible overrides for `flatted` 3.4.4 and `lodash` 4.18.1 reports 14 findings (12 high, 2 moderate, 0 critical), including transitive OPC UA and bundled npm dependencies. Standard `npm audit fix` cannot resolve the remaining pinned/bundled chains. OPC UA also emits a deprecation warning for its crawler package. These are actual unresolved findings, not a clean audit. OPC UA publication stays behind Admin plus trusted-code approval and isolated networking; no live device qualification is claimed. Resolve the upstream dependency chain and qualify the replacement before enabling industrial targets or opening unrestricted customer execution.
