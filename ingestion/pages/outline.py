"""Turns a calendar page into short text: headings, sentences and [BUS 201 3 ^^] for each course."""
from __future__ import annotations  # macOS ships Python 3.9

import re
from html.parser import HTMLParser

VOID = {"br", "img", "link", "input", "meta", "hr"}
SKIP_TAGS = {"script", "style"}
# Descriptions and timetables repeat on every program page and hold no program rules.
SKIP_CLASSES = {"course-description", "course-sections", "important-note", "above-main", "below-main", "back-to-top", "all-sections-toggle"}
BLOCKS = {"p", "li", "tr", "div", "br", "h1", "h2", "h3", "h4", "h5"}


class _Reader(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.stack: list[tuple[str, str]] = []  # tag, and why it's open: main, skip, course or nothing
        self.course: list[str] | None = None

    def _in(self, why: str) -> bool:
        return any(w == why for _, w in self.stack)

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            if tag == "br" and self._reading():
                self.out.append("\n")
            return
        classes = set((dict(attrs).get("class") or "").split())
        why = ""
        if tag == "section" and "main" in classes:
            why = "main"
        elif tag in SKIP_TAGS or classes & SKIP_CLASSES:
            why = "skip"
        elif "course" in classes and self._reading():
            why, self.course = "course", []
        self.stack.append((tag, why))
        if self._reading() and self.course is None and re.fullmatch("h[1-5]", tag):
            self.out.append("\n" + "#" * int(tag[1]) + " ")

    def handle_endtag(self, tag):
        if tag in VOID or tag not in [t for t, _ in self.stack]:
            return
        # Pages leave some tags open, so close everything inside this one too.
        while True:
            closed, why = self.stack.pop()
            if why == "course":
                self.out.append(f" {_course(' '.join(self.course or []))} ")
                self.course = None
            if closed == tag:
                break
        if tag in BLOCKS and self._reading() and self.course is None:
            self.out.append("\n")

    def handle_data(self, data):
        if self._reading():
            # Line breaks in the file mean nothing. Only tags start a new line.
            (self.out if self.course is None else self.course).append(re.sub(r"\s+", " ", data))

    def _reading(self) -> bool:
        return self._in("main") and not self._in("skip")


def _course(text: str) -> str:
    text = " ".join(text.split())
    match = re.match(r"([A-Z]{2,4}) ?(X?\d{3}[A-Z]?)\b.*?\((\d+(?:\.\d)?)(?:-\d+(?:\.\d)?)?\)\s*([*^+#]*)", text)
    if not match:
        return f"[{text}]"
    return "[" + " ".join(filter(None, [f"{match[1]} {match[2]}", match[3], match[4]])) + "]"


def outline(html: str) -> str:
    reader = _Reader()
    reader.feed(html)
    reader.close()
    text = re.sub(r"[^\S\n]+", " ", "".join(reader.out).replace("\u00a0", " "))
    text = re.sub(r" ?\n ?", "\n", re.sub(r"\]\s*\[", "] [", text))
    return re.sub(r"\n{2,}", "\n", text).strip()


def sections(text: str) -> dict[str, str]:
    """By heading path, like 'Program Requirements > Lower Division Requirements'."""
    found: dict[str, str] = {}
    path: list[tuple[int, str]] = []
    for line in text.split("\n"):
        heading = re.match(r"(#+) (.+)", line)
        if heading:
            level = len(heading[1])
            path = [p for p in path if p[0] < level] + [(level, heading[2])]
        elif path:
            key = " > ".join(name for level, name in path if level > 1) or path[0][1]
            found[key] = (found.get(key, "") + "\n" + line).strip()
    return found
