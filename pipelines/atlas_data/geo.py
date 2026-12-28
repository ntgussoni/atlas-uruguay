"""Names and places shared by every source."""
import re
import unicodedata

DEPARTMENTS = {
    "AR": "Artigas", "CA": "Canelones", "CL": "Cerro Largo", "CO": "Colonia", "DU": "Durazno", "FS": "Flores",
    "FD": "Florida", "LA": "Lavalleja", "MA": "Maldonado", "MO": "Montevideo", "PA": "Paysandú", "RN": "Río Negro",
    "RV": "Rivera", "RO": "Rocha", "SA": "Salto", "SJ": "San José", "SO": "Soriano", "TA": "Tacuarembó", "TT": "Treinta y Tres",
}
# Variants found in official files. There is no fuzzy matching: an unknown name stays empty and is counted.
VARIANTS = {
    "TACUEREMBO": "TA", "TACUARENBO": "TA", "MALDONDADO": "MA", "33": "TT", "TREINTAITRES": "TT", "TREINTA Y 3": "TT", "TREINTAYTRES": "TT",
    "CERROLARGO": "CL", "RIONEGRO": "RN", "SANJOSE": "SJ", "PAYSANDU 1": "PA", "MVD": "MO", "MDEO": "MO",
    "FL": "FS", "FO": "FD", "RI": "RV", "RIO": "RN",
}
# Order used by the Ministry of the Interior, the Census and the Cadastre (1 = Montevideo).
NUMBERS = ("MO", "AR", "CA", "CL", "CO", "DU", "FS", "FD", "LA", "MA", "PA", "RN", "RV", "RO", "SA", "SJ", "SO", "TA", "TT")


def normalize(value):
    """Upper case, no accents or punctuation, single spaces."""
    if value is None or value != value:
        return ""
    text = unicodedata.normalize("NFKD", str(value).upper())
    return " ".join("".join(c if c.isalnum() else " " for c in text if not unicodedata.combining(c)).split())


LOOKUP = {**{normalize(name): code for code, name in DEPARTMENTS.items()}, **{code: code for code in DEPARTMENTS}, **VARIANTS}


def department(value):
    """Two-letter code for a department written in any official form, or None."""
    text = re.sub(r"^(DEPARTAMENTO|DEPTO|DPTO|INTENDENCIA|JEFATURA DE PO[LK]ICIA)( DE)? ", "", normalize(value))
    # ISO codes come as UY-SA or UYSA.
    return LOOKUP.get(text) or (LOOKUP.get(text[-2:]) if re.fullmatch(r"UY ?[A-Z]{2}", text) else None)


def department_number(value):
    """Two-letter code for the 1 to 19 numbering."""
    try:
        return NUMBERS[int(float(value)) - 1] if 1 <= int(float(value)) <= 19 else None
    except (TypeError, ValueError):
        return None


def slug(value):
    return normalize(value).lower().replace(" ", "-")


def number(value):
    """A number written with a decimal point or a decimal comma."""
    if value is None or value != value:
        return None
    text = str(value).strip().replace("\xa0", "").replace(" ", "")
    if "," in text:
        text = text.replace(".", "").replace(",", ".")
    try:
        result = float(text)
    except ValueError:
        return None
    return result if abs(result) != float("inf") and result == result else None


# Uruguay with a margin for the sea and the Antarctic base left out.
BOUNDS = (-58.6, -35.3, -52.9, -29.9)


def inside(lon, lat):
    return lon is not None and lat is not None and BOUNDS[0] < lon < BOUNDS[2] and BOUNDS[1] < lat < BOUNDS[3]
