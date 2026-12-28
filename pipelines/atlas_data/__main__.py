"""Command line: python -m atlas_data run | validate | site | parcels | pull | publish | announce | status."""
import argparse
import json
import sys
import traceback
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, ThreadPoolExecutor, wait
from multiprocessing import get_context

from . import build, catalog, fetch, release
from .store import open_store, read_json, write_json


def state_key(ident):
    return f"state/{ident}.json"


def download(store, source, state, offline):
    return fetch.dump(fetch.update(store, source, state.get("downloaded") or state.get("files"), offline))


def transform(*args):
    """Each build has its own process, so running out of memory in one cannot take down the rest."""
    with ProcessPoolExecutor(1, mp_context=get_context("spawn")) as process:
        return process.submit(build.isolated, *args).result()


def run(idents, *, offline=False, force=False, accept=False, workers=3):
    """Update sources. A failure keeps that source's last good tables and never stops the others."""
    store, sources = open_store(), catalog.load()
    order = [i for i in catalog.ordered(sources, idents) if sources[i]["fetch"]["type"] != "link"]
    states = {ident: read_json(store, state_key(ident), {}) for ident in sources}
    failed, pending, running = {}, set(order), {}

    def finish(ident, files=None, result=None, error=None):
        state, moment = states[ident], fetch.now()
        state["attempted_at"] = moment
        if error:
            failed[ident] = error
            state.update(status="failed" if state.get("tables") else "never_loaded", error=error)
            print(f"FAILED {ident}: {error}", flush=True)
        else:
            state.update(status="ok", error=None, checked_at=moment)
            if result:
                state.update(files=files, changed_at=moment, **result)
                state.pop("downloaded", None)
                write_json(store, f"versions/{ident}/{result['fingerprint']}.json", state)
                print(f"built  {ident}: " + ", ".join(f"{n} {t['rows']:,}" for n, t in result["tables"].items()) + f" {result['report'] or ''}", flush=True)
            else:
                state["files"] = files
                state.pop("downloaded", None)
                print(f"same   {ident}", flush=True)
        write_json(store, state_key(ident), state)

    with ThreadPoolExecutor(6) as network, ThreadPoolExecutor(workers) as cpu:
        for ident in order:
            running[network.submit(download, store, sources[ident], states[ident], offline)] = ("fetch", ident, None)
        fetched = {}
        while running or fetched:
            for ident, files in list(fetched.items()):
                parents = sources[ident].get("depends", [])
                if any(parent in pending for parent in parents):
                    continue
                del fetched[ident]
                absent = [parent for parent in parents if not states[parent].get("tables")]
                if absent:
                    pending.discard(ident)
                    finish(ident, error=f"needs {', '.join(absent)}, which has no data yet")
                    continue
                known = {parent: states[parent] for parent in parents}
                try:
                    mark = build.fingerprint(sources[ident], [fetch.File(**f) for f in files.values()], known)
                except Exception as error:
                    pending.discard(ident)
                    finish(ident, error=f"{type(error).__name__}: {error}"[:600])
                    continue
                stored = states[ident].get("tables") or {}
                if not force and states[ident].get("fingerprint") == mark and all(store.exists(t["key"]) for t in stored.values()):
                    pending.discard(ident)
                    finish(ident, files)
                    continue
                running[cpu.submit(transform, sources[ident], files, known, stored, accept)] = ("build", ident, files)
            if not running:
                continue
            done, _ = wait(running, return_when=FIRST_COMPLETED)
            for future in done:
                step, ident, files = running.pop(future)
                try:
                    result = future.result()
                except Exception as error:  # Any fault in one source is reported and isolated.
                    if not isinstance(error, fetch.SourceError):
                        print("\n".join(str(error.__cause__ or "".join(traceback.format_exception(error))).splitlines()[-9:]), flush=True)
                    pending.discard(ident)
                    finish(ident, error=f"{type(error).__name__}: {error}"[:600])
                    continue
                if step == "fetch":
                    fetched[ident] = result
                    # Kept even if the build is rejected, so a rejected file is not downloaded every week.
                    states[ident]["downloaded"] = result
                else:
                    pending.discard(ident)
                    finish(ident, files, result)
    return store, sources, states, failed


def status():
    store, sources = open_store(), catalog.load()
    for ident, source in sources.items():
        state = read_json(store, state_key(ident), {})
        kind = "link" if source["fetch"]["type"] == "link" else state.get("status", "pending")
        print(f"{kind:12} {ident:44} {(state.get('checked_at') or '')[:10]:10} {sum(t['rows'] for t in (state.get('tables') or {}).values()):>12,}  {state.get('error') or ''}"[:200])


def main():
    parser = argparse.ArgumentParser(prog="atlas_data")
    commands = parser.add_subparsers(dest="command", required=True)
    runner = commands.add_parser("run", help="download, transform, check and publish")
    runner.add_argument("sources", nargs="*", help="only these sources and the ones they need")
    runner.add_argument("--offline", action="store_true", help="use the saved originals")
    runner.add_argument("--force", action="store_true", help="rebuild even when nothing changed")
    runner.add_argument("--accept-drop", action="store_true", help="accept fewer rows or columns after reviewing them; needs source names")
    runner.add_argument("--no-release", action="store_true", help="do not build the DuckDB file")
    commands.add_parser("validate", help="check the catalog files")
    commands.add_parser("compare", help="compare crime and complaints with the live site")
    commands.add_parser("site", help="write the files of the national map from the latest release")
    commands.add_parser("parcels", help="write the map tiles and the search index of every parcel")
    commands.add_parser("pull", help="bring the published site files to public/data")
    commands.add_parser("publish", help="publish public/data and the database as the edition that the site reads")
    commands.add_parser("announce", help="tell the site that there is a new edition")
    commands.add_parser("status", help="show the state of every source")
    args = parser.parse_args()
    if args.command == "validate":
        print(f"{len(catalog.load())} sources are valid")
        return 0
    if args.command == "compare":
        from .parity import compare
        result = compare()
        print(json.dumps(result, ensure_ascii=False, indent=1))
        return 1 if any(entry["different_cells"] for entry in result.values()) else 0
    if args.command == "site":
        from .site import publish
        try:
            entry, files = publish(open_store())
        except fetch.SourceError as error:
            print(error, file=sys.stderr)
            return 1
        print(f"Release {entry['version']}: {len(files)} files, {sum(files.values()) / 1e6:.1f} MB")
        return 0
    if args.command == "parcels":
        from .parcels import publish
        try:
            manifest = publish(open_store())
        except fetch.SourceError as error:
            print(error, file=sys.stderr)
            return 1
        print(f"{manifest['total']:,} parcels, register of {manifest['periodo']}")
        return 0
    if args.command == "pull":
        from .editions import pull
        entry = pull(open_store())
        print(f"Edition {entry['edition']}: {len(entry['files'])} files" if entry else "Nothing is published yet. The files stay as they are.")
        return 0
    if args.command == "publish":
        from .editions import publish
        try:
            entry, tables = publish(open_store())
        except fetch.SourceError as error:
            print(error, file=sys.stderr)
            return 1
        print(f"Published edition {entry['edition']}: {len(entry['files'])} files, {len(tables)} map tables, {entry['database_bytes'] / 1e6:.1f} MB database")
        return 0
    if args.command == "announce":
        from .editions import announce
        try:
            print(f"The site has edition {announce(open_store())}")
        except (OSError, fetch.SourceError) as error:
            print(f"The site did not take the notice, so it can show the previous edition for a day. {error}", file=sys.stderr)
            return 1
        return 0
    if args.command == "status":
        status()
        return 0
    if args.accept_drop and not args.sources:
        parser.error("--accept-drop needs the names of the reviewed sources")
    store, sources, states, failed = run(args.sources, offline=args.offline, force=args.force, accept=args.accept_drop)
    if not args.no_release:
        try:
            entry, fresh = release.publish(store, sources, states)
        except fetch.SourceError as error:
            print(error, file=sys.stderr)
            return 1
        print(f"{'Published' if fresh else 'Unchanged'} release {entry['version']}: {entry['bytes'] / 1e6:.1f} MB", flush=True)
    if failed:
        print(f"{len(failed)} sources failed and kept their last good version:", *sorted(failed), sep="\n  ", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
