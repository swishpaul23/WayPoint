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
    """`same_as` points to another term's draft, for a program SFU didn't change. The check still compares it with this term's page."""
    files = sorted((HERE / "drafts" / term.replace("/", "-")).glob("*.json"))
    found = [json.loads(f.read_text(encoding="utf-8")) for f in files]
    return {d["code"]: drafts(d["same_as"])[d["code"]] if "same_as" in d else d for d in found}


def places(r: dict) -> list[str]:
    """The sections a requirement comes from. `also` is for lists SFU keeps elsewhere on the page."""
    return [r["section"], *r.get("also", [])]


def fingerprint(text: str) -> str:
    """Spacing can change without the words changing."""
    return hashlib.sha256(re.sub(r"\s+", "", text).encode()).hexdigest()


def used(rule: dict | None) -> set[str]:
    found = set()
    for n in nodes(rule or {"type": "none"}):
        if n["type"] == "course":
            found.add(n["course"])
        for f in [n.get("filter") or {}, *n.get("groups", [])]:
            found |= set(f.get("courses", [])) | set(f.get("plus", []))
    return found


def numbers(rule: dict | None) -> set[float]:
    keys = ("min_units", "program_units", "min")
    return {float(n[k]) for n in nodes(rule or {"type": "none"}) for k in keys if k in n}


def check(draft: dict, page: str) -> list[str]:
    parts = sections(page)
    problems = []
    mentioned: dict[str, set[str]] = {}
    shared: dict[str, set[str]] = {}  # From `also`, which covers that one section and nothing under it.
    keys = [r["key"] for r in draft["requirements"]]
    problems += [f"{k} is used twice" for k in sorted({k for k in keys if keys.count(k) > 1})]
    for r in draft["requirements"]:
        gone = [s for s in places(r) if s not in parts]
        problems += [f"{r['key']}: the page has no section “{s}”" for s in gone]
        if gone:
            continue
        problems += [f"{r['key']}: SFU changed “{s}” since this was drafted" for s in places(r) if draft.get("wording", {}).get(s) != fingerprint(parts[s])]
        if r.get("parent") and r["parent"] not in keys[: keys.index(r["key"])]:
            problems.append(f"{r['key']}: its section {r['parent']} must come first")
        mentioned.setdefault(r["section"], set()).update(used(r["rule"]))
        for s in r.get("also", []):
            shared.setdefault(s, set()).update(used(r["rule"]))
        # A list split under several headings belongs to the heading above them.
        text = "\n".join(t for name, t in parts.items() if name in places(r) or name.startswith(r["section"] + " > "))
        # A course a person decided stands in for a listed one, though this section doesn't say so.
        # SFU names some only in a sentence, like "ECON 113 and ECON 115 with a minimum grade of B-".
        named = set(COURSE.findall(text)) | {f"{s} {n}" for s, n in re.findall(r"\b([A-Z]{2,4}) (\d{3}[A-Z]?)\b", text)}
        for course in sorted(used(r["rule"]) - named - set(r.get("stands_in", []))):
            if course not in {x for n in nodes(r["rule"] or {"type": "none"}) for x in (n.get("filter") or {}).get("exclude", [])}:
                problems.append(f"{r['key']}: {course} is in the rule, not in the section")
        # Totals a person added up from numbers SFU gives, and explained in `reading`.
        for n in sorted(numbers(r["rule"]) - set(r.get("sums", []))):
            # A residency share is of a total the page gives elsewhere.
            if not _says(page if r["kind"] == "residency" else text, n):
                problems.append(f"{r['key']}: {n:g} is in the rule, not in the section")
        problems += [f"{r['key']}: {p} is not in programs.json" for n in nodes(r["rule"] or {"type": "none"}) for p in n.get("programs", []) if p not in PROGRAMS]
    named_sections = {s for r in draft["requirements"] for s in places(r)}
    for name, text in parts.items():
        if name in draft["skipped"] and name not in named_sections:
            continue  # Under a section that is used, but left out on purpose.
        if "*" in draft["skipped"] and name not in mentioned and name in shared:
            continue  # Only pointed to. The draft for the rest of the page covers its courses.
        covered = [m for s, m in mentioned.items() if name == s or name.startswith(s + " > ")] + ([shared[name]] if name in shared else [])
        if not covered:
            if name not in draft["skipped"] and "*" not in draft["skipped"]:
                problems.append(f"nothing covers the section “{name}”")
            continue
        for course in sorted(set(COURSE.findall(text)) - set().union(*covered)):
            problems.append(f"{course} is in “{name}”, not in any rule")
    return problems


WORDS = {3: "three", 4: "four", 6: "six", 7: "seven", 8: "eight", 9: "nine", 12: "twelve", 14: "fourteen"}


def _says(text: str, n: float) -> bool:
    forms = [f"{n:g}", f"{n:.1f}", f"{n:.2f}"] + ([WORDS[int(n)]] if n in WORDS else [])
    return any(re.search(rf"(?<![\d.]){re.escape(f)}(?![\d.]\d|\d)", text, re.I) for f in forms)
