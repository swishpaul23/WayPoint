"""Words and rows by position. Reading order in these PDFs is unreliable, so nothing depends on it."""
from typing import NamedTuple

ROW_TOLERANCE = 4  # points; text rows are at least 10 apart


class Word(NamedTuple):
    x0: float
    y0: float
    x1: float
    y1: float
    text: str

    @property
    def middle(self) -> float:
        return (self.y0 + self.y1) / 2


def words_on(page) -> list[Word]:
    """Horizontal words only, which drops the diagonal UNOFFICIAL watermark."""
    found = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            if abs(line["dir"][1]) > 0.01:
                continue
            chars = [c for span in line["spans"] for c in span["chars"]]
            run = []
            for c in chars + [{"c": " "}]:
                if not c["c"].isspace():
                    run.append(c)
                elif run:
                    boxes = [r["bbox"] for r in run]
                    found.append(Word(min(b[0] for b in boxes), min(b[1] for b in boxes),
                                      max(b[2] for b in boxes), max(b[3] for b in boxes),
                                      "".join(r["c"] for r in run)))
                    run = []
    return found


def rows_of(words: list[Word]) -> list[list[Word]]:
    """Top to bottom, each row left to right."""
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda w: w.middle):
        if rows and word.middle - rows[-1][0].middle <= ROW_TOLERANCE:
            rows[-1].append(word)
        else:
            rows.append([word])
    return [sorted(row, key=lambda w: w.x0) for row in rows]


def text_of(row: list[Word]) -> str:
    return " ".join(w.text for w in row)
