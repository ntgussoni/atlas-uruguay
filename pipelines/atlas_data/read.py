"""Read official files as they come: encodings, delimiters, archives and map formats."""
import csv
import io
import re
import subprocess
import zipfile
from pathlib import Path

import geopandas
import pandas

from .fetch import SourceError
from .store import work_dir


def encoding(path):
    """UTF-8 when the whole file is valid, otherwise the Windows code page used by most offices."""
    import codecs

    decoder = codecs.getincrementaldecoder("utf-8")()
    with open(path, "rb") as stream:
        try:
            while block := stream.read(1 << 20):
                decoder.decode(block)
            decoder.decode(b"", final=True)
            return "utf-8-sig"
        except UnicodeDecodeError:
            return "cp1252"


def delimiter(path, codec):
    with open(path, encoding=codec, errors="replace", newline="") as stream:
        header = stream.readline()
    return max(";,\t|", key=header.count)


def utf8(path):
    """A UTF-8 copy for DuckDB, or the same file when it already is UTF-8."""
    codec = encoding(path)
    if codec.startswith("utf-8"):
        return Path(path)
    target = work_dir() / "scratch" / (Path(path).name + ".utf8")
    target.parent.mkdir(parents=True, exist_ok=True)
    with open(path, encoding=codec, errors="replace", newline="") as src, target.open("w", encoding="utf-8", newline="") as out:
        while block := src.read(1 << 20):
            out.write(block)
    return target


def table(path, sep=None, skip=0):
    """A CSV as text columns with trimmed names and values. Nothing is guessed here."""
    codec = encoding(path)
    sep = sep or delimiter(path, codec)
    csv.field_size_limit(10 ** 9)
    with open(path, encoding=codec, errors="replace", newline="") as stream:
        text = stream.read()
    frame = pandas.read_csv(io.StringIO(text), sep=sep, dtype=str, keep_default_na=False, skiprows=skip, engine="c",
                            quotechar='"', on_bad_lines="error", index_col=False)
    frame.columns = [str(name).replace("\xa0", " ").strip() for name in frame.columns]
    for name in frame.columns:
        frame[name] = frame[name].str.replace("\xa0", " ").str.strip()
    return frame.loc[~(frame == "").all(axis=1)].reset_index(drop=True)


def members(path, folder, pattern=".*"):
    """Extract the wanted files of a ZIP or RAR into an empty folder and return their paths."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            for info in archive.infolist():
                target = (folder / info.filename).resolve()
                if folder.resolve() not in target.parents:
                    raise SourceError(f"Unsafe path in {path}: {info.filename}")
                if not info.is_dir() and re.search(pattern, info.filename, re.I):
                    archive.extract(info, folder)
    else:
        result = subprocess.run(["bsdtar", "-xf", str(path), "-C", str(folder), "--no-same-permissions"], capture_output=True, text=True)
        if result.returncode:
            raise SourceError(f"The archive could not be opened: {result.stderr.strip()[:200]}")
    return sorted(p for p in folder.rglob("*") if p.is_file() and not p.is_symlink() and re.search(pattern, str(p.relative_to(folder)), re.I))


def layers(path):
    import pyogrio

    return [str(name) for name, _ in pyogrio.list_layers(path)]


def geometry(path, layer=None, crs=None):
    """A map file in longitude and latitude."""
    import pyogrio

    names = [layer] if layer else layers(path)
    frames = []
    for name in names:
        frame = pyogrio.read_dataframe(path, layer=name, force_2d=True)
        if isinstance(frame, geopandas.GeoDataFrame) and len(frame):
            frame["layer"] = name
            frames.append(frame)
    if not frames:
        raise SourceError(f"{Path(path).name} has no map records")
    if crs:
        frames = [frame.set_crs(crs, allow_override=True) for frame in frames]
    elif any(frame.crs is None for frame in frames):
        raise SourceError(f"{Path(path).name} does not declare its coordinate system")
    frames = [frame.to_crs(4326) for frame in frames]
    return geopandas.GeoDataFrame(pandas.concat(frames, ignore_index=True), crs=4326)
