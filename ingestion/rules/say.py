"""Says a rule in plain English, straight from the rule, so the reviewer reads what the app will do."""
from __future__ import annotations  # macOS ships Python 3.9

LEVELS = {(100, 199): ", 100 division", (200, 299): ", 200 division", (100, 299): ", lower division", (300, 399): ", 300 division"}
SEASON = {"1": "Spring", "4": "Summer", "7": "Fall"}


def say(rule: dict) -> str | tuple[str, list]:
    """A line, or a heading with lines under it."""
    kind = rule["type"]
    if kind in ("all", "any"):
        return ("All of these" if kind == "all" else "Any one of these", [say(r) for r in rule["of"]])
    if kind == "n_of":
        return (f"At least {rule['n']} of these", [say(r) for r in rule["of"]])
    if kind == "course":
        grade = f" at {rule['min_grade']} or better" if "min_grade" in rule else ", passed"
        return rule["course"] + grade + (", in the same term or earlier" if rule.get("concurrent") else "")
    if kind == "courses_from" and "name" in rule:
        return rule["name"][0].upper() + rule["name"][1:]
    if kind == "courses_from":
        return _pool(rule)
    if kind == "units" and "min" in rule and "max" not in rule:
        return f"{rule['min']} units{_where(rule)}"
    if kind == "units" and "max" in rule and "min" not in rule:
        return f"No more than {rule['max']} units"
    if kind == "residency":
        share = {0.5: "Half", 0.6667: "Two thirds", 0.7143: "Five sevenths", 0.75: "Three quarters"}[round(rule["min_fraction"], 4)]
        return f"{share} of at least {rule['program_units']}{_where(rule) or ' units'} taken at SFU"
    if kind == "gpa":
        return f"{rule['min']:.2f} GPA or higher{_where(rule) or ', cumulative'}"
    if kind == "program":
        return "Is one of the " + rule["name"] + _admitted(rule)
    if kind == "note":
        return "Shown as advice: " + rule["text"]
    if kind == "manual":
        return "Ask an advisor: " + rule["reason"]
    raise ValueError(f"no plain wording for {rule}")


def _pool(rule: dict) -> str | tuple[str, list]:
    much = [f"{rule['min_courses']} course" + "s" * (rule["min_courses"] > 1)] if "min_courses" in rule else []
    much += [f"{rule['min_units']} units"] if "min_units" in rule else []
    line = " and ".join(much) + _where(rule, "courses") + (f", at {rule['min_grade']} or better" if "min_grade" in rule else "")
    if rule.get("at_sfu"):
        line += ", taken at SFU"
    for limit in rule.get("limits", []):
        most = f"{limit['max_courses']} course" if "max_courses" in limit else f"{limit['max_units']} units"
        line += f". No more than {most}{_where(limit)}"
    if "min_groups" in rule:
        return (line + f", with at least one from each of {rule['min_groups']} lists", [", ".join(g["courses"]) for g in rule["groups"]])
    return line


def _where(rule: dict, *shown: str) -> str:
    """Every key in the filter is said, or this stops. A limit the reviewer can't see can't be approved."""
    f = dict(rule.get("filter") or {})
    said = []
    span = (f.get("level_min"), f.get("level_max"))
    if span in LEVELS:
        said.append(LEVELS[span])
        del f["level_min"], f["level_max"]
    if "level_min" in f:
        said.append({300: ", upper division", 400: ", 400 division"}[f.pop("level_min")])
    if "subjects" in f:
        said.append(" " + " or ".join(f.pop("subjects")))
    if "exclude_subjects" in f:
        said.append(" outside " + " and ".join(f.pop("exclude_subjects")))
    if "designations" in f:
        said.append(" labelled " + " or ".join(f.pop("designations")))
    if "units_min" in f:
        said.append(f", each {f.pop('units_min')} units or more")
    if "exclude" in f:
        said.append(", not counting " + ", ".join(f.pop("exclude")))
    if "plus" in f:
        said.append(", or " + ", ".join(f.pop("plus")))
    if "courses" in f:
        said.append(" from " + ", ".join(f.pop("courses")))
    if f:
        raise ValueError(f"no plain wording for {f}")
    return "".join(said)


def _admitted(rule: dict) -> str:
    """From the rule's own dates, not its name, so a mismatch shows."""
    first, last = rule.get("admitted_from"), rule.get("admitted_to")
    parts = ([f"from {_term(first)}"] if first else []) + ([f"up to {_term(last)}"] if last else [])
    return f" (admission term {' '.join(parts)})" if parts else ""


def _term(term: str) -> str:
    year, season = term.split("-")
    return f"{SEASON[season]} {year}"
