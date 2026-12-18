# Contributing to dawnproof

Start from a reviewed checkout. Follow [AGENTS.md](AGENTS.md). Keep the engine and [web](apps/web/README.md) dependency trees separate. Never include private state, session material, credentials, raw evidence, generated builds, installed dependencies or runtimes. Keep the existing MIT license and third-party notices intact.

Run the strict root build and `npm test --offline` after installing the root lockfile. For web changes run the [web checks](apps/web/README.md), inspect both themes and keyboard flow, and review the exported artifact diff for unexpected content. Add failure, missing-evidence and provenance tests with any new receipt shape. Changes to durable effects need crash recovery coverage. Do not replace real engine tests with UI simulations, change quality gates, or exclude new code to silence findings.

Describe the change, evidence provenance, limitations and checks in review. Do not seed defects on main. Paid inference, live repair, persistent runs, changes to isolation, external telemetry, push, deployment and publishing need explicit approval; no automatic merge. Report sensitive issues privately to the maintainer without including secrets or raw logs.
