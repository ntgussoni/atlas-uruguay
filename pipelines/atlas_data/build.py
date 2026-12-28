"""Turn the originals of one source into checked Parquet tables."""
import hashlib
import importlib
import json
import re
import shutil
import tempfile
from collections import Counter
from pathlib import Path

import duckdb
import geopandas
import pandas

from . import fetch
from .fetch import File, SourceError
from .store import work_dir

PACKAGE = Path(__file__).resolve().parent
SHARED = ("build.py", "read.py", "geo.py")
# A column that looks like personal contact or identity data never leaves the originals.
PERSONAL = re.compile(r"(^|[_ ])(tel|telefono|telefonos|celular|correo|correo_electronico|email|e_mail|mail|cedula|ci|documento|"
                      r"credencial\w*|director\w*|propietario\w*|titular|denunciante|solicitante|creator|editor|victima|rut\w*)($|[_ ])", re.I)


class CheckError(SourceError):
    """The new data would replace better data."""


class Context:
    """What a transform can use: its files, a DuckDB connection and the tables it depends on."""

    def __init__(self, store, source, files, parents):
        self.store, self.source, self._files, self._parents = store, source, files, parents
        self.report = Counter()
        self.folder = Path(tempfile.mkdtemp(prefix=source["id"] + "-", dir=work_dir()))
        self.db = duckdb.connect()
        self.db.execute(f"SET temp_directory='{self.folder}/spill'; SET memory_limit='4GB'; SET preserve_insertion_order=false; SET threads=3")

    @property
    def id(self):
        return self.source["id"]

    def register(self, name, data):
        """Make a data frame visible to SQL. DuckDB needs the previous statement to be finished first."""
        self.db.complete()
        self.db.register(name, data)

    def files(self, key):
        found = [file for file in self._files if file.key == key]
        for file in found:
            fetch.materialize(self.store, file)
        return found

    def path(self, key):
        found = self.files(key)
        if len(found) != 1:
            raise SourceError(f"{self.id}: expected one file for {key}, found {len(found)}")
        return found[0].path

    def parent(self, source, table):
        entry = self._parents[source]["tables"][table]
        path = work_dir() / "tables" / entry["key"].replace("/", "_")
        if not path.exists():
            self.store.get(entry["key"], path)
        return path

    def unpack(self, path, pattern=".*"):
        from . import read

        return read.members(path, self.folder / "x" / Path(path).stem[:24], pattern)

    def close(self):
        self.db.abort()
        self.db.close()
        shutil.rmtree(self.folder, ignore_errors=True)


def fingerprint(source, files, parents):
    """Changes when an original, the code, the declaration or a table it depends on changes."""
    value = hashlib.sha256()
    module = PACKAGE / "transforms" / f"{source['transform'].split(':')[0]}.py"
    borrowed = sorted(set(re.findall(r"^from \.(\w+) import", module.read_text(encoding="utf-8"), re.M)))
    for name in (*SHARED, *(f"transforms/{name}.py" for name in borrowed)):
        value.update((PACKAGE / name).read_bytes())
    value.update(module.read_bytes())
    declared = {key: source.get(key) for key in ("transform", "options", "checks")}
    value.update(json.dumps(declared, sort_keys=True, default=str).encode())
    for file in sorted(files, key=lambda file: file.slot):
        value.update(f"{file.slot} {file.sha256}\n".encode())
    for name in source.get("depends", []):
        value.update(f"{name} {parents[name]['fingerprint']}\n".encode())
    return value.hexdigest()[:20]


def save(ctx, name, data, path, order=None):
    if isinstance(data, geopandas.GeoDataFrame):
        frame = pandas.DataFrame(data.drop(columns=data.geometry.name))
        frame["geometry"] = data.geometry.to_wkb()
        data = frame
    if isinstance(data, pandas.DataFrame):
        ctx.register("incoming", data)
        data = "SELECT * FROM incoming"
    suffix = f" ORDER BY {order}" if order else ""
    ctx.db.execute(f"COPY (SELECT * FROM ({data}){suffix}) TO '{path}' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 122880)")


def describe(db, path):
    columns = {row[0]: row[1] for row in db.execute(f"DESCRIBE SELECT * FROM '{path}'").fetchall()}
    return columns, db.execute(f"SELECT count(*) FROM '{path}'").fetchone()[0]


def check(db, name, path, rules, previous, columns, rows):
    """Reject a table that broke its declaration or lost what the last good version had."""
    problems = []
    quoted = lambda column: '"' + column.replace('"', '""') + '"'
    one = lambda sql: db.execute(sql.format(t=f"'{path}'")).fetchone()[0]
    if rows < rules.get("min_rows", 1):
        problems.append(f"{rows} rows, at least {rules.get('min_rows', 1)} expected")
    if missing := [c for c in rules.get("columns", []) if c not in columns]:
        problems.append(f"missing columns {', '.join(missing)}")
    if personal := [c for c in columns if PERSONAL.search(c) and c not in rules.get("not_personal", [])]:
        problems.append(f"personal data columns {', '.join(personal)}")
    if key := rules.get("unique"):
        repeated = one(f"SELECT count(*) FROM (SELECT 1 FROM {{t}} GROUP BY {', '.join(map(quoted, key))} HAVING count(*) > 1)")
        if repeated:
            problems.append(f"{repeated} repeated values of {', '.join(key)}")
    for column in rules.get("not_null", []):
        if empty := one(f"SELECT count(*) FROM {{t}} WHERE {quoted(column)} IS NULL"):
            problems.append(f"{empty} rows without {column}")
    for column, share in (rules.get("filled") or {}).items():
        actual = one(f"SELECT coalesce(avg(({quoted(column)} IS NOT NULL)::int), 0) FROM {{t}}")
        if actual < share:
            problems.append(f"{column} is filled in {actual:.1%} of rows, at least {share:.0%} expected")
    latest = str(one(f"SELECT max({quoted(rules['period'])}) FROM {{t}}")) if rules.get("period") else None
    if previous:
        allowed = rules.get("max_drop", 0.1)
        if rows < previous["rows"] * (1 - allowed):
            problems.append(f"{rows} rows, down from {previous['rows']}")
        if gone := [c for c in previous["columns"] if c not in columns]:
            problems.append(f"columns no longer present: {', '.join(gone)}")
        if latest and previous.get("latest") and latest < previous["latest"]:
            problems.append(f"data ends in {latest}, before {previous['latest']}")
    if problems:
        raise CheckError(f"{name}: " + "; ".join(problems))
    return latest


def build(store, source, files, parents, previous, accept=False):
    """Run the transform and its checks. Nothing is stored unless every table passes."""
    files = [File(**file) if isinstance(file, dict) else file for file in files]
    mark = fingerprint(source, files, parents)
    module, _, function = source["transform"].partition(":")
    run = getattr(importlib.import_module(f"atlas_data.transforms.{module}"), function or "run")
    ctx = Context(store, source, files, parents)
    try:
        tables, ready = {}, []
        produced = run(ctx)
        declared = source["checks"]
        if set(produced) != set(declared):
            raise SourceError(f"Tables {sorted(produced)} do not match the declared checks {sorted(declared)}")
        for name, data in produced.items():
            rules = declared[name] or {}
            path = ctx.folder / f"{name}.parquet"
            save(ctx, name, data, path, rules.get("order"))
            columns, rows = describe(ctx.db, path)
            old = None if accept else (previous or {}).get(name)
            latest = check(ctx.db, name, path, rules, old, columns, rows)
            key = f"tables/{source['id']}/{name}/{mark}.parquet"
            tables[name] = {"key": key, "rows": rows, "columns": columns, "bytes": path.stat().st_size,
                            **({"latest": latest} if latest else {})}
            ready.append((key, path))
        for key, path in ready:
            store.put(key, path)
        return {"fingerprint": mark, "tables": tables, "report": dict(ctx.report)}
    finally:
        ctx.close()


def isolated(source, files, parents, previous, accept):
    from .store import open_store

    return build(open_store(), source, list(files.values()), parents, previous, accept)
