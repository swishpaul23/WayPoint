"""Compares program drafts with the calendar page. Like the prerequisite check, it can't judge "and" and "or"."""
from __future__ import annotations  # macOS ships Python 3.9

import hashlib
import json
import re
from pathlib import Path

from pages.outline import sections
from rules.check import PROGRAMS, nodes

HERE = Path(__file__).parent
COURSE = re.compile(r"\[([A-Z]{2,4} \d{3}[A-Z]?) ")


def drafts(term: str) -> dict[str, dict]:
    files = sorted((HERE / "drafts" / term.replace("/", "-")).glob("*.json"))
    return {d["code"]: d for d in (json.loads(f.read_text(encoding="utf-8")) for f in files)}


def fingerprint(text: str) -> str:
    """Spacing can change without the words changing."""
    return hashlib.sha256(re.sub(r"\s+", "", text).encode()).hexdigest()


def used(rule: dict | None) -> set[str]:
    found = set()
    for n in nodes(rule or {"type": "none"}):
        if n["type"] == "course":
            found.add(n["course"])
        for f in [n.get("filter") or {}, *n.get("groups", [])]:
            found |= set(f.get("courses", []))
    return found


def numbers(rule: dict | None) -> set[float]:
    keys = ("min_units", "program_units", "min")
    return {float(n[k]) for n in nodes(rule or {"type": "none"}) for k in keys if k in n}


def check(draft: dict, page: str) -> list[str]:
    parts = sections(page)
    problems = []
    mentioned: dict[str, set[str]] = {}
    keys = [r["key"] for r in draft["requirements"]]
    problems += [f"{k} is used twice" for k in sorted({k for k in keys if keys.count(k) > 1})]
    for r in draft["requirements"]:
        if r["section"] not in parts:
            problems.append(f"{r['key']}: the page has no section “{r['section']}”")
            continue
        if draft.get("wording", {}).get(r["section"]) != fingerprint(parts[r["section"]]):
            problems.append(f"{r['key']}: SFU changed “{r['section']}” since this was drafted")
        if r.get("parent") and r["parent"] not in keys[: keys.index(r["key"])]:
            problems.append(f"{r['key']}: its section {r['parent']} must come first")
        mentioned.setdefault(r["section"], set()).update(used(r["rule"]))
        # A list split under several headings belongs to the heading above them.
        text = "\n".join(t for name, t in parts.items() if name == r["section"] or name.startswith(r["section"] + " > "))
        for course in sorted(used(r["rule"]) - set(COURSE.findall(text))):
            if course not in {x for n in nodes(r["rule"] or {"type": "none"}) for x in (n.get("filter") or {}).get("exclude", [])}:
                problems.append(f"{r['key']}: {course} is in the rule, not in the section")
        for n in sorted(numbers(r["rule"])):
            # A residency share is of a total the page gives elsewhere.
            if not _says(page if r["kind"] == "residency" else text, n):
                problems.append(f"{r['key']}: {n:g} is in the rule, not in the section")
        problems += [f"{r['key']}: {p} is not in programs.json" for n in nodes(r["rule"] or {"type": "none"}) for p in n.get("programs", []) if p not in PROGRAMS]
    for name, text in parts.items():
        covered = [m for s, m in mentioned.items() if name == s or name.startswith(s + " > ")]
        if not covered:
            if name not in draft["skipped"] and "*" not in draft["skipped"]:
                problems.append(f"nothing covers the section “{name}”")
            continue
        for course in sorted(set(COURSE.findall(text)) - set().union(*covered)):
            problems.append(f"{course} is in “{name}”, not in any rule")
    return problems


WORDS = {3: "three", 6: "six", 9: "nine", 14: "fourteen"}


def _says(text: str, n: float) -> bool:
    forms = [f"{n:g}", f"{n:.2f}"] + ([WORDS[int(n)]] if n in WORDS else [])
    return any(re.search(rf"(?<![\d.]){re.escape(f)}(?![\d.]\d|\d)", text) for f in forms)
