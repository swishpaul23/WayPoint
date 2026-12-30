"""Step 1: remove private details from the PDF itself, then prove they are gone.

The page header works on an allow-list: anything not known to be safe is removed,
so a new or unexpected field is hidden by default. The rest of the page is searched
for the values found in the header and for contact details.
"""
import re
import secrets
from collections import Counter
from dataclasses import dataclass

import pymupdf

from .errors import TranscriptError
from .layout import ROW_TOLERANCE, Word, rows_of, text_of, words_on

MAX_BYTES = 10 * 1024 * 1024
MAX_PAGES = 30
LABELS = {"Student Name:": "name", "ID Number:": "student_number", "Birthdate:": "birthdate"}
BODY_START = re.compile(r"^(Credentials Awarded|Beginning of \w+ Record|Transfer Credits|\d{4} (Spring|Summer|Fall))$")
ISSUE_DATE = re.compile(r"Date of Issue:( [A-Z][a-z]+ \d{1,2},? \d{4})?")
CONTACT = re.compile(r"\S+@\S+\.\S+|\b(?:\d[ -]?){9}\b|\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b|\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b")

pymupdf.TOOLS.mupdf_display_errors(False)
pymupdf.TOOLS.mupdf_display_warnings(False)


@dataclass(frozen=True)
class Redacted:
    """Proof that a PDF went through redact(). The parser accepts nothing else."""
    pdf: bytes
    removed: dict[str, int]

    def __repr__(self) -> str:
        return f"Redacted(removed={self.removed})"


def redact(pdf: bytes) -> Redacted:
    with _open(pdf) as doc:
        names: set[str] = set()
        removed: Counter[str] = Counter()
        plans = []
        for page in doc:
            words = words_on(page)
            if any(info["width"] and _area(info["bbox"]) > _area(page.rect) / 4
                   for info in page.get_image_info()):
                raise TranscriptError("scanned")
            header, found = _header(words)
            names |= {t for w in found["name"] for t in _name_parts(w.text)}
            removed.update({kind: 1 for kind, hits in found.items() if hits})
            plans.append((page, words, header))
        erased = []
        for page, words, header in plans:
            rest = _elsewhere([w for w in words if w not in header], names)
            removed.update({kind: count for kind, (count, _) in rest.items() if count})
            erased.append(header + [w for _, hits in rest.values() for w in hits])
            _erase(page, erased[-1])
        # Metadata, attachments, links, comments, form fields, scripts and invisible text.
        doc.scrub()
        out = doc.tobytes(garbage=4, deflate=True, encryption=pymupdf.PDF_ENCRYPT_AES_256,
                          owner_pw=secrets.token_hex(16), user_pw="", permissions=doc.permissions)
    _prove_clean(out, names)
    _prove_empty(out, erased)
    return Redacted(out, dict(removed))


def _open(pdf: bytes):
    if len(pdf) > MAX_BYTES:
        raise TranscriptError("too_large")
    if not pdf.startswith(b"%PDF-"):
        raise TranscriptError("not_a_pdf")
    try:
        doc = pymupdf.open(stream=pdf, filetype="pdf")
    except Exception:
        raise TranscriptError("not_a_pdf") from None
    if doc.needs_pass:
        raise TranscriptError("password_required")
    if not 0 < doc.page_count <= MAX_PAGES:
        raise TranscriptError("not_recognized")
    return doc


def _area(box) -> float:
    """PyMuPDF's own get_area is missing from the version Python 3.9 gets."""
    x0, y0, x1, y1 = box
    return (x1 - x0) * (y1 - y0)


def _header(words: list[Word]) -> tuple[list[Word], dict[str, list[Word]]]:
    """Every header word that is not known to be safe, and which field each belongs to."""
    rows = rows_of(words)
    labels: dict[str, list[Word]] = {}
    for row in rows:
        for label in LABELS:
            if label not in labels and text_of(row[:2]).startswith(label):
                labels[label] = row[:len(label.split())]
    if len(labels) != len(LABELS):
        raise TranscriptError("not_recognized")
    last_label = max(hits[0].middle for hits in labels.values())
    body = next((row[0].middle for row in rows if row[0].middle > last_label and BODY_START.match(text_of(row))), None)
    # A page can start with the rest of a long table; then the header ends with its last label.
    end = body - ROW_TOLERANCE if body else last_label + ROW_TOLERANCE

    safe = {w for hits in labels.values() for w in hits}
    for row in rows:
        if text_of(row) == "Unofficial Transcript":
            safe |= set(row)
        for i in range(len(row)):
            match = ISSUE_DATE.match(text_of(row[i:]))
            if match:
                safe |= set(row[i:i + len(match[0].split())])
                break
    private = [w for w in words if w.middle < end and w not in safe]
    found: dict[str, list[Word]] = {kind: [] for kind in LABELS.values()}
    found["other"] = []
    for w in private:
        near = [LABELS[label] for label, hits in labels.items() if abs(hits[0].middle - w.middle) <= ROW_TOLERANCE]
        found[near[0] if near else "other"].append(w)
    return private, found


def _name_parts(text: str) -> set[str]:
    return {p.casefold() for p in re.split(r"[^\w']+", text) if len(p) > 1}


def _elsewhere(words: list[Word], names: set[str]) -> dict[str, tuple[int, list[Word]]]:
    """Two name words side by side, contact details, and the previous school."""
    name_hits, contact_hits, school_hits = [], [], []
    counts = Counter()
    in_transfer = False
    for row in rows_of(words):
        text = text_of(row)
        if BODY_START.match(text):
            in_transfer = text == "Transfer Credits"
        is_name = [bool(parts) and parts <= names for parts in (_name_parts(w.text) for w in row)]
        pairs = {j for i in range(len(row) - 1) if is_name[i] and is_name[i + 1] for j in (i, i + 1)}
        name_hits += [row[i] for i in sorted(pairs)]
        counts["name"] += bool(pairs)
        at = 0
        spans = []
        for w in row:
            spans.append((at, at + len(w.text)))
            at += len(w.text) + 1
        for match in CONTACT.finditer(text):
            counts["contact"] += 1
            contact_hits += [w for w, (a, b) in zip(row, spans) if a < match.end() and b > match.start()]
        if in_transfer and "Total Units:" in text:
            until = next(i for i in range(len(row)) if text_of(row[i:]).startswith("Total Units:"))
            school_hits += row[:until]
            counts["previous_school"] += until > 0
    return {"name": (counts["name"], name_hits), "contact": (counts["contact"], contact_hits),
            "previous_school": (counts["previous_school"], school_hits)}


def _erase(page, words: list[Word]) -> None:
    """Deletes the text from the file. The box is not a cover drawn over it."""
    doc = page.parent
    fonts = _font_list(page)
    for w in words:
        # Slightly inside the word, so a tight neighbouring row is not clipped.
        page.add_redact_annot(pymupdf.Rect(w.x0, w.y0 + 1.5, w.x1, w.y1 - 1.5), fill=(0, 0, 0))
    page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    # MuPDF rebuilds the font lists here and can leave out a font that a nested form
    # (goSFU's page footer) borrowed from the page. Without it, that text turns to garbage.
    for owner in [page.xref] + [form[0] for form in page.get_xobjects()]:
        for name, ref in fonts.items():
            if doc.xref_get_key(owner, f"Resources/Font/{name}")[0] == "null":
                doc.xref_set_key(owner, f"Resources/Font/{name}", ref)


def _font_list(page) -> dict[str, str]:
    return {name: f"{xref} 0 R" for xref, _, _, _, name, _, inside in page.get_fonts(full=True) if not inside}


def _prove_clean(pdf: bytes, names: set[str]) -> None:
    """Reads the finished file from scratch and stops if anything private is left."""
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        for page in doc:
            words = words_on(page)
            header, _ = _header(words)
            if header or any(hits for _, hits in _elsewhere(words, names).values()):
                raise TranscriptError("redaction_incomplete")


def _prove_empty(pdf: bytes, erased: list[list[Word]]) -> None:
    """No character may remain where something was erased, whether or not it can be decoded."""
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        if len(doc) != len(erased):  # zip's own check needs Python 3.10
            raise TranscriptError("redaction_incomplete")
        for page, words in zip(doc, erased):
            for block in page.get_text("rawdict")["blocks"]:
                for line in block.get("lines", []):
                    if abs(line["dir"][1]) > 0.01:
                        continue  # the watermark
                    for c in (c for span in line["spans"] for c in span["chars"] if c["c"] != " "):
                        x, y = (c["bbox"][0] + c["bbox"][2]) / 2, (c["bbox"][1] + c["bbox"][3]) / 2
                        if any(w.x0 < x < w.x1 and w.y0 + 1.5 < y < w.y1 - 1.5 for w in words):
                            raise TranscriptError("redaction_incomplete")
