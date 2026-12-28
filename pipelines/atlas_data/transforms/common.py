"""Shared pieces for tables of totals."""
import pandas

from ..fetch import SourceError

COLUMNS = ["indicator", "place_type", "place_id", "period", "value"]


def indicator(ident, label, unit="reports", parent=None, description=None):
    return {"indicator": ident, "label": label, "unit": unit, "parent": parent, "description": description}


def need(frame, columns, name):
    if missing := set(columns) - set(frame.columns):
        raise SourceError(f"{name} no longer has {', '.join(sorted(missing))}. It has {', '.join(map(str, frame.columns))}")


def totals(rows):
    """Department totals plus the sum for the country."""
    data = pandas.DataFrame(rows, columns=COLUMNS)
    country = data.groupby(["indicator", "period"], as_index=False)["value"].sum().assign(place_type="country", place_id="UY")
    return pandas.concat([data, country[COLUMNS]], ignore_index=True)
