"""The catalog: one YAML file per source in pipelines/sources."""
import re
from pathlib import Path

import yaml

SOURCES = Path(__file__).resolve().parents[1] / "sources"
REQUIRED = ("title", "publisher", "theme", "url", "license", "coverage", "place", "description")
KINDS = ("ckan", "arcgis", "wfs", "http", "page", "link", "derived")


class CatalogError(ValueError):
    pass


def words(value):
    """YAML reads bare words such as on, yes and no as true or false. A key must always be text."""
    if isinstance(value, dict):
        return all(isinstance(k, str) and words(v) for k, v in value.items())
    return all(map(words, value)) if isinstance(value, list) else True


def validate(ident, source, known=None):
    missing = [field for field in REQUIRED if field not in source]
    if missing:
        raise CatalogError(f"{ident}: missing {', '.join(missing)}")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", ident):
        raise CatalogError(f"{ident}: use lowercase words joined by hyphens")
    if source.get("fetch", {}).get("type") not in KINDS:
        raise CatalogError(f"{ident}: fetch.type must be one of {', '.join(KINDS)}")
    if not words(source):
        raise CatalogError(f"{ident}: a key is not text. Quote words such as on, yes and no")
    linked = source["fetch"]["type"] == "link"
    if not linked and not source.get("checks"):
        raise CatalogError(f"{ident}: declare at least one check per table")
    if known is not None:
        for parent in source.get("depends", []):
            if parent not in known:
                raise CatalogError(f"{ident}: unknown dependency {parent}")
    return source


def load(folder=SOURCES):
    sources = {}
    for path in sorted(Path(folder).glob("*.yaml")):
        sources[path.stem] = {**yaml.safe_load(path.read_text(encoding="utf-8")), "id": path.stem}
    for ident, source in sources.items():
        validate(ident, source, sources)
    return sources


def ordered(sources, wanted=None):
    """Dependencies first. Asking for one source also brings the ones it needs."""
    result, visiting = [], set()

    def visit(ident):
        if ident in result:
            return
        if ident in visiting:
            raise CatalogError(f"Circular dependency at {ident}")
        visiting.add(ident)
        for parent in sources[ident].get("depends", []):
            visit(parent)
        visiting.discard(ident)
        result.append(ident)

    for ident in wanted or sources:
        if ident not in sources:
            raise CatalogError(f"Unknown source {ident}")
        visit(ident)
    return result
