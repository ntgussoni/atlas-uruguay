"""Summaries of files that are too large to keep. Each function reads one download and writes one Parquet file."""
import tempfile
from pathlib import Path

import duckdb

from .. import read
from ..fetch import SourceError

DAY = "CASE dayofweek(day) WHEN 0 THEN 'sunday' WHEN 6 THEN 'saturday' ELSE 'weekday' END"


def summarize(path, out, wanted, sql):
    """Run `sql` over the CSV files of a download, which `raw` holds as text columns."""
    with tempfile.TemporaryDirectory(dir=Path(path).parent) as folder, duckdb.connect() as db:
        with open(path, "rb") as stream:
            packed = stream.read(2) == b"PK"
        if packed:
            files = [str(p) for p in read.members(path, folder, r"\.csv$")]
        else:
            # Some months are published as .zip and hold a plain CSV.
            plain = Path(folder) / "plain.csv"
            plain.symlink_to(Path(path).resolve())
            files = [str(plain)]
        if not files:
            raise SourceError(f"{Path(path).name} has no CSV file")
        db.execute(f"SET temp_directory='{folder}/spill'; SET memory_limit='5GB'; SET preserve_insertion_order=false")
        db.execute(f"CREATE VIEW raw AS SELECT * FROM read_csv({files}, header=true, delim=',', quote='\"', escape='\"', all_varchar=true, normalize_names=true, encoding='utf-8', ignore_errors=true, store_rejects=true)")
        columns = {row[0] for row in db.execute("DESCRIBE raw").fetchall()}
        if missing := set(wanted.split()) - columns:
            raise SourceError(f"{Path(path).name} no longer has {', '.join(sorted(missing))}. It has {', '.join(sorted(columns))}")
        db.execute(f"COPY ({sql}) TO '{out}' (FORMAT parquet, COMPRESSION zstd)")
        rejected = db.execute("SELECT count(*) FROM reject_errors").fetchone()[0]
        kept = db.execute(f"SELECT sum(records) FROM '{out}'").fetchone()[0] or 0
        if rejected > kept * 0.001:
            raise SourceError(f"{Path(path).name}: {rejected} unreadable rows for {kept} readable ones")


def trips(path, out):
    """City bus boardings by month, stop, line, kind of day and hour."""
    summarize(path, out, "fecha_evento cantidad_pasajeros codigo_parada_origen dsc_linea ordinal_de_tramo", f"""
        SELECT strftime(day, '%Y-%m') AS month, stop, line, {DAY} AS day_type, hour, count(*) AS records, sum(passengers)::BIGINT AS passengers,
            sum(passengers) FILTER (leg > 1)::BIGINT AS transfers, count(DISTINCT day) AS days
        FROM (SELECT try_cast(left(fecha_evento, 10) AS DATE) AS day, try_cast(substr(fecha_evento, 12, 2) AS INT) AS hour, try_cast(codigo_parada_origen AS INT) AS stop,
            trim(dsc_linea) AS line, try_cast(cantidad_pasajeros AS INT) AS passengers, try_cast(ordinal_de_tramo AS INT) AS leg FROM raw)
        WHERE day IS NOT NULL AND passengers > 0 GROUP BY ALL ORDER BY month, stop, line, day_type, hour""")


def speed(path, out):
    """Average traffic speed by month, detector, kind of day and hour. A zero means that no vehicle passed."""
    summarize(path, out, "cod_detector fecha hora dsc_avenida dsc_int_anterior dsc_int_siguiente latitud longitud", f"""
        SELECT strftime(day, '%Y-%m') AS month, detector, {DAY} AS day_type, hour, any_value(street) AS street, any_value(before) AS before, any_value(after) AS after,
            any_value(lon) AS lon, any_value(lat) AS lat, count(*) AS records, count(*) FILTER (speed > 0) AS readings, sum(speed) FILTER (speed > 0)::DOUBLE AS speed_sum
        FROM (SELECT try_cast(left(fecha, 10) AS DATE) AS day, try_cast(split_part(hora, ':', 1) AS INT) AS hour, trim(cod_detector) AS detector, trim(dsc_avenida) AS street,
            trim(dsc_int_anterior) AS before, trim(dsc_int_siguiente) AS after, try_cast(longitud AS DOUBLE) AS lon, try_cast(latitud AS DOUBLE) AS lat,
            try_cast(COLUMNS('^velocidad(_promedio)?$') AS DOUBLE) AS speed FROM raw)
        WHERE day IS NOT NULL GROUP BY ALL ORDER BY month, detector, day_type, hour""")


def cleaning(path, out):
    """Cleaning requests by month, kind and place. The street address is dropped and the point is rounded to about 10 m."""
    summarize(path, out, "id fecha_de_reclamo estado repetido fecha_resuelto incidente longitud latitud", """
        SELECT strftime(asked, '%Y-%m') AS month, kind, lon, lat, count(*) AS records, count(*) FILTER (repeated) AS repeated, count(done) AS resolved,
            sum(greatest(0, date_diff('minute', asked, done)))::BIGINT AS minutes
        FROM (SELECT DISTINCT ON (id) try_cast(fecha_de_reclamo AS TIMESTAMP) AS asked, try_cast(fecha_resuelto AS TIMESTAMP) AS done, trim(incidente) AS kind,
            lower(coalesce(repetido, '')) IN ('true', 'si', 'sí', '1', 't') AS repeated, round(try_cast(longitud AS DOUBLE), 4) AS lon, round(try_cast(latitud AS DOUBLE), 4) AS lat FROM raw)
        WHERE asked IS NOT NULL AND kind IS NOT NULL GROUP BY ALL ORDER BY month, kind, lon, lat""")
