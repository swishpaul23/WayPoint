"""Says a rule in plain English, straight from the rule, so the reviewer reads what the app will do."""
from __future__ import annotations  # macOS ships Python 3.9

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
    if kind == "units" and "min" in rule and "max" not in rule:
        return f"{rule['min']} units{_where(rule)}"
    if kind == "gpa":
        return f"{rule['min']:.2f} GPA or higher{_where(rule) or ', cumulative'}"
    if kind == "program":
        return "Is one of the " + rule["name"] + _admitted(rule)
    if kind == "note":
        return "Shown as advice: " + rule["text"]
    if kind == "manual":
        return "Ask an advisor: " + rule["reason"]
    raise ValueError(f"no plain wording for {rule}")


def _where(rule: dict) -> str:
    f = rule.get("filter")
    if not f:
        return ""
    if set(f) - {"subjects", "level_min"} or f.get("level_min", 300) != 300:
        raise ValueError(f"no plain wording for {f}")
    return ", upper division" * ("level_min" in f) + (" " + " or ".join(f["subjects"]) if "subjects" in f else "")


def _admitted(rule: dict) -> str:
    """From the rule's own dates, not its name, so a mismatch shows."""
    first, last = rule.get("admitted_from"), rule.get("admitted_to")
    parts = ([f"from {_term(first)}"] if first else []) + ([f"up to {_term(last)}"] if last else [])
    return f" (admission term {' '.join(parts)})" if parts else ""


def _term(term: str) -> str:
    year, season = term.split("-")
    return f"{SEASON[season]} {year}"
