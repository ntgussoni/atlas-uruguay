# Atlas Acción

[← Atlas Uruguay](../README.md)

Cases that repeat near a stop, published for everyone, and the private monitor behind them.

## Public cases

`/accion` shows reports associated with the nearest STM stop and includes a link for each case, e.g. `/accion?caso=441-4327`. The point is the public stop. The daily rows count reports by **filing date**, broken down by their state in the source snapshot. The case status records Atlas follow-up separately. The original four categories use reviewed Claude Haiku 5.5 templates filled with deterministic counts. Street lighting uses a local template. Use `consultar_accion` with `{"motivo":"821","vigente":true}` to retrieve current lighting cases.

The Sunday GitHub Actions run (06:23 UTC) builds `public/data/action.json` once after fetching SUR and the STM stop inventory. Each run brings the published edition, compares against its case history and lists new, changed, returning and retired case IDs in the job summary. The cases are published with the rest of the edition, after the checks pass. The job needs no Anthropic key and creates no GitHub issues.

The permanent key combines the SUR category and STM stop ID. A new filing, changed administrative status or return to the filter updates the same case. A different category or nearest stop is a distinct case. A change to a source timestamp or ZIP hash alone produces no case alert. Conflicting duplicate complaints, duplicate case IDs, backward coverage and missing history block publication.

To rebuild separately, run these steps in the data environment with the public SUR ZIP:

```sh
python3 scripts/build-action.py --archive /path/to/reclamos.zip
python3 scripts/build-explorer.py --catalog-only
python3 scripts/build-profiles.py
```

Keep the previous public snapshot to retain first detection dates and cases outside the latest window. The generator does not read the operator ledger. To publish a verified action or response, append an event to the array for its case ID in `scripts/action-updates.json`, in date order. Use `date` (YYYY-MM-DD), `status` (Detectado, Verificado, Reportado, En curso, Escalado, Resuelto or Descartado) and `text` (public summary). Only mark Resuelto after verification. A later filing returns a resolved, dismissed or verified case to Detectado. Reportado, En curso and Escalado retain their open follow-up. For reviewed photographs, provide `photo` (a lowercase JPG, PNG or WebP filename under `public/accion/`), `alt` and `credit` including reuse terms. Publish only cleared, de-identified material without embedded location or personal metadata. Rebuild and include the reviewed files with the snapshots.

Discover `accion` via `listar_fuentes`. Both `extraer_dataset` with `fuente: "accion"` and `consultar_accion` return the snapshot and paginated public rows. The latter supports `caso`, `buscar` (neighborhood, street, stop or ID), `motivo` (SUR code string), `estado`, `vigente`, `offset` and `limite`.

## Private monitoring

Run `npm run monitor -- --published` from the project root on macOS or Linux with Node 22, Python 3.9+ and curl. This reads the deployed snapshot after the public refresh, without rescanning the archive. Until the first successful publication, HTTP 404 falls back to the municipal ZIP. After that, missing or invalid publications fail without replacing the private history. An OS file lock serializes overlapping scans and manual decisions.

For a direct scan, `npm run monitor` downloads the municipal SUR ZIP and uses the project's STM inventory. Keep the stops current via the regular Atlas refresh. The scanner considers three months ending at the last observed month-end, omitting a trailing partial month. It groups open records (39 or 41) for potholes, blocked drains, street lighting, broken containers and obstructing containers by type and nearest stop within 40 m. Two or more distinct filing dates trigger review. This is a screening rule. Neither proximity nor an administrative status proves a continuing defect or a repair.

Read `.atlas-action/informe.md` locally. The ignored folder holds the cached municipal archive and private case history in `state.json`. Keep it out of public deployments, exports and MCP. Repeat with `npm run monitor -- --offline` or supply a ZIP with `--archive /path/to/reclamos.zip`. Use a separate checkout for historical experiments to avoid mixing case histories.

Use `npm run monitor -- --mark TYPE-STOP consultado` with an ID from the report. Local decisions are `revisar`, `confirmado`, `consultado`, `reparado` or `descartado`. Verify repairs on site. Repeating a decision or returning to the filter preserves the record. A previously unseen filing date later than the decision and all prior filings reopens review, except for an existing consultation. No command sends complaints.

The optional Vercel AI SDK step uses Claude Haiku 5.5 to draft one Spanish question per category in one request. Set `ANTHROPIC_API_KEY` and, for organization keys, `ANTHROPIC_WORKSPACE_ID` in the shell or `.env.local`. Only category labels and aggregate counts enter the prompt. Unchanged prompt inputs reuse the stored draft. Offline runs, missing credentials or failed generations can use local wording. Review changes in stdout and check the coverage dates before acting.
