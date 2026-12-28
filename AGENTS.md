<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## MCP coverage for public data

Every public dataset Atlas exposes must be discoverable and retrievable through the read-only MCP. This includes map layers, historical series, live feeds, and derived results such as Hechos and the graph.

When adding or changing data, update the source catalog and the MCP in the same change. Register the source and its reuse terms. Make the actual values and records queryable with the filters, units, and coverage shown in Atlas. For large datasets, provide paginated queries or a bulk export through the MCP. Use the same public snapshot or upstream feed as the app and preserve timestamps and provenance.

Verify coverage by discovering the dataset and retrieving representative records with an MCP client. Check the returned values against the app's public data. Keep private data and source credentials out of MCP responses and exports.

## Regular updates for public data

Every public dataset Atlas exposes must update on a schedule. When adding a dataset, connect it to `scripts/refresh.py` in the same change, so the weekly workflow (`.github/workflows/data-pipelines.yml`) checks the official source. Add its table to `pipelines/atlas_data/tables.py` as well, so the database holds everything the map shows.

- Discover new releases from the source's catalog or feed. Do not pin the script to the years or files that exist today.
- For sources that publish rarely, check every week and rebuild only when a file was added or replaced.
- Take the periods shown in the app, the source catalog and the MCP from the data. Do not write years into the text. Record when the source was last checked.
- If the source fails or its coverage drops, keep the published snapshot and end the workflow in error, so the failure is visible.
- If a source cannot be checked automatically, say so in the README and in the pull request, with the reason.

## Review statistical comparisons before calculating them

Whenever planning a new statistical comparison for Atlas or changing the question, measures or scope of an existing one, convene a board of three independent Luna subagents. Ask them to assess statistical validity, practical use and editorial value separately. Give them the proposed thesis, definitions, coverage and limitations without coefficients or rankings. Have each recommend keeping, revising or dropping the comparison and explain why.

Record the decision and any disagreements in `docs/hechos-review.md`. A comparison needs a specific audience, a decision or question it helps resolve, a testable descriptive hypothesis for each view and a clear limit on interpretation. Drop or redesign pairs that lack a purpose. For Hechos, declare the approved questions in `scripts/hechos.json` before calculating results. Keep the hypothesis, purpose and limitations visible in Atlas and available via MCP.

Keep weak, contrary and inconclusive results for accepted comparisons. Routine refreshes of the same approved definitions reuse the decisions.
