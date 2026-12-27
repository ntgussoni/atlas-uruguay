"""The catalog: one YAML file per source in pipelines/sources."""
import re
from pathlib import Path

import yaml

SOURCES = Path(__file__).resolve().parents[1] / "sources"
REQUIRED = ("title", "publisher", "theme", "url", "license", "coverage", "place", "description")
KINDS = ("ckan", "arcgis", "wfs", "http", "link", "derived")


class CatalogError(ValueError):
    pass


def validate(ident, source, known=None):
    missing = [field for field in REQUIRED if field not in source]
    if missing:
        raise CatalogError(f"{ident}: missing {', '.join(missing)}")
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", ident):
        raise CatalogError(f"{ident}: use lowercase words joined by hyphens")
    if source.get("fetch", {}).get("type") not in KINDS:
        raise CatalogError(f"{ident}: fetch.type must be one of {', '.join(KINDS)}")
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
