# SCADA Flow

SCADA Flow is integrated into the existing `edi-app` Next.js application and deployed on the existing EDI domain. The root repository also contains WMS application code; placing Flow in the deployed EDI application avoids changing WMS services or creating another deployment stack.

## Routes

- `/flow`: Overview, animated event graph.
- `/flow/builder`: editable sample graph, pointer and keyboard movement, properties, environments, debug tabs, browser persistence, JSON export and local test runner.
- `/flow/integrations`: ecosystem graph and connector categories.
- `/flow/templates`: search, category filters, selection and import into Builder.
- `/flow/runtime`: sample monitoring dashboard and time ranges.
- `/flow/cloud`: sample organization, sites, environments, roles and audit.
- `/flow/mobile`: approved mobile showcase, with links to the live pages.
- `/flow/mobile-runtime`, `/flow/mobile-alerts`, `/flow/mobile-control`: interactive mobile sample screens.

Flow is a public demo and contains no customer data or production connector credentials. Existing EDI routes and APIs keep their authentication rules. The EDI navigation includes SCADA Flow; the compact Flow menu links back to EDI.

## Implementation

- `edi-app/app/flow/`: routes, layout and scoped tokens/responsive styles.
- `edi-app/components/flow/`: React renderer, model state adapter and screen interactions.
- `edi-app/components/flow/generated/`: generated inert markup data and ESM state models.
- `edi-app/lib/flow/`: typed draft/run/data-source contracts and browser-only adapter.
- `edi-app/scripts/import-flow-design.py`: reproducible import from the approved source HTML.
- `edi-app/scripts/test-flow.mjs`: graph validation, graph movement, branching, model interaction and template isolation tests.
- `docs/design/scada-flow/`: original sources and screenshots from `claude/bold-euler-vijc7a`.

The import preserves the original SVG paths, CSS, copy, Geist, Geist Mono and Instrument Serif fonts. It does not execute the design support runtime, evaluate expressions, inject HTML or use an iframe. Property-path bindings become React properties and callbacks. Fonts are fetched from the Google Fonts URLs supplied by the original design.

## Demo boundaries and production connection

All runtime metrics, connector statuses, sites, users, audit entries, versions and mobile operations are samples. Test runs execute a local graph simulation, including the valid/reject branch. Publish/deploy actions open a clearly labelled demo dialog; saving affects browser storage only. No WMS, PLC, printer or external messaging service receives requests.

Production work requires an authenticated Flow API and runtime execution service, tenant/site authorization integrated with SCADA ID, persistent versioned drafts, verified connector adapters and secret storage, real metrics/events, audit persistence, deployment approvals and edge gateway pairing. Replace `FlowDataSource` with an authenticated server adapter; do not grant industrial access based on browser state.

## Validation

`npm --prefix edi-app run build`, `run typecheck`, `run lint:flow`, `run test:flow` (6 tests) and `test` (27 existing tests). Browser checks cover all desktop routes, three mobile screens, dragging, node properties, graph branching, template loading, alert acknowledgment and pause/resume. See `design-qa.md` at repository root for visual evidence and limitations.

## Deployment

Release directory: `/opt/scada-edi/releases/20261019-flow-final`.
Image: `scada-edi:20261019-flow-final`; previous image retained: `scada-edi:20261015-form`.
Only compose service `edi` is updated; no migrations or database changes are needed. Existing runtime environment file, storage mount, SCADA ID login form, reverse proxy and TLS configuration are retained.

Rollback (on the server):

```sh
cd /opt/scada-edi/releases/20261019-flow-final
EDI_IMAGE=scada-edi:20261015-form docker compose -p scada-edi -f deploy/compose.yaml up -d --no-deps edi
ln -sfn /opt/scada-edi/releases/20261014-02 /opt/scada-edi/current
```

Local visual captures are in ignored `docs/design/scada-flow/verification/` to keep browser-specific binary output out of application source.

Deployment verified on 2026-10-19: container healthy, all Flow routes HTTP 200, EDI health ready, SCADA ID/database enabled, protected EDI API HTTP 401 without credentials, EMS login HTTP 200. Public Builder local reject-branch simulation and browser console were checked. Application source commit: `5c6bb90` on local branch `codex/scada-flow`.
