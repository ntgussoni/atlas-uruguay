"""Electoral Court results. Candidate lists hold identity numbers and are not read."""
import pandas

from .. import geo, read
from ..fetch import SourceError
from .common import COLUMNS, indicator, need


def run(ctx):
    options = ctx.source["options"]
    period = str(options["year"])
    turnout, votes, plan = (read.table(ctx.path(key)) for key in ("turnout", "votes", "stations"))
    votes.columns = [geo.normalize(c).replace(" ", "") for c in votes.columns]
    turnout.columns = [c.strip() for c in turnout.columns]
    need(votes, {"TIPOREGISTRO", "DEPARTAMENTO", "CRV", "LEMA", "DESCRIPCION1", "CANTIDADVOTOS"}, "The votes file")
    need(turnout, {"Departamento", "CRV", "TotalHabilitados", "TotalVotosEmitidos", "TotalAnulados", "TotalEnBlanco"}, "The turnout file")
    need(plan, {"Departamento", "NroCircuito", "Localidad", "Local", "Accesibilidad", "TipoCircuito"}, "The polling station file")
    voters = pandas.DataFrame({
        "department": turnout["Departamento"].map(geo.department), "municipality": turnout["Municipio"] if "Municipio" in turnout else None,
        "station": turnout["CRV"], "eligible": pandas.to_numeric(turnout["TotalHabilitados"]), "voted": pandas.to_numeric(turnout["TotalVotosEmitidos"]),
        "blank": pandas.to_numeric(turnout["TotalEnBlanco"]), "void": pandas.to_numeric(turnout["TotalAnulados"])})
    for column in options.get("ballots", {}):
        voters[options["ballots"][column]] = pandas.to_numeric(turnout[column])
    stations = pandas.DataFrame({"department": plan["Departamento"].map(geo.department), "station": plan["NroCircuito"], "locality": plan["Localidad"],
                                 "venue": plan["Local"], "accessible": plan["Accesibilidad"].eq("S"), "area": plan["TipoCircuito"].str[:1].map({"U": "urban", "R": "rural"})})
    counts = pandas.DataFrame({"ballot": votes["TIPOREGISTRO"].map(options["types"]), "department": votes["DEPARTAMENTO"].map(geo.department), "station": votes["CRV"],
                               "party": votes["LEMA"].str.title(), "list": votes["DESCRIPCION1"].where(~votes["TIPOREGISTRO"].str.startswith("VOTO_LEMA")),
                               "municipality": votes["DESCRIPCION2"] if "DESCRIPCION2" in votes else None, "votes": pandas.to_numeric(votes["CANTIDADVOTOS"])})
    if counts["ballot"].isna().any():
        raise SourceError(f"Unknown vote types: {sorted(set(votes['TIPOREGISTRO']) - set(options['types']))}")
    if counts["department"].isna().any() or voters["department"].isna().any():
        raise SourceError("A department code is not recognized")
    rows, meaning = [], []
    for column, label in (("eligible", "People entitled to vote"), ("voted", "Votes cast"), ("blank", "Blank votes"), ("void", "Void votes")):
        meaning.append(indicator(column, label, "people" if column == "eligible" else "votes"))
        rows += [[column, "department", code, period, float(value)] for code, value in voters.groupby("department")[column].sum().items()]
    for (ballot, party), group in counts.groupby(["ballot", "party"]):
        ident = f"{ballot}-{geo.slug(party)}"
        meaning.append(indicator(ident, f"{options['labels'][ballot]} · {party}", "votes", "voted"))
        rows += [[ident, "department", code, period, float(value)] for code, value in group.groupby("department")["votes"].sum().items()]
    data = pandas.DataFrame(rows, columns=COLUMNS)
    country = data.groupby(["indicator", "period"], as_index=False)["value"].sum().assign(place_type="country", place_id="UY")
    return {"observations": pandas.concat([data, country[COLUMNS]]), "indicators": pandas.DataFrame(meaning), "turnout": voters, "stations": stations, "votes": counts}
