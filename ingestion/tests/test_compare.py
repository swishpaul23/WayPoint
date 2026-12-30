import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

import fake_transcript as fake
from compare import __main__ as command
from compare.labels import add_labels
from transcript.progress import elsewhere


class Sfu:
    """Answers like SFU's API, for one course."""

    def __init__(self):
        self.asked = []

    def get(self, *path):
        self.asked.append("/".join(path))
        if path[:4] == ("2024", "fall", "psyc", "100"):
            return [{"classType": "e", "value": "d100"}] if len(path) == 4 else {"info": {"units": "3", "designation": "Breadth-Social Sci"}}
        return None


def test_labels_come_from_the_term_the_course_was_taken():
    attempts, known = [{"code": "PSYC 100", "term": "2024-7"}, {"code": "BUS 217W", "term": "2025-1"}], {}
    sfu = Sfu()
    assert add_labels(sfu, attempts, known) == ["BUS 217W"]
    assert [a["designations"] for a in attempts] == [["B-Soc"], []]
    assert "2025/spring/bus/217w" in sfu.asked


def test_asks_sfu_once():
    known = {"2024-7 PSYC 100": ["B-Soc"]}
    sfu = Sfu()
    add_labels(sfu, [{"code": "PSYC 100", "term": "2024-7"}], known)
    assert sfu.asked == []


@pytest.fixture
def workspace(tmp_path, monkeypatch):
    """A copy of ingestion, so the test can't touch real files in out/."""
    root = Path(__file__).parents[2]
    copy = tmp_path / "ingestion"
    copy.mkdir()
    for name in ("programs", "pages"):
        (copy / name).symlink_to(root / "ingestion" / name)
    for name in ("tools", "src", "node_modules"):
        (tmp_path / name).symlink_to(root / name)
    pages = copy / "out" / "pages" / "2027-spring"
    pages.mkdir(parents=True)
    (pages / "courses-bus.json").write_text(json.dumps({"no_credit": {}, "unread": [], "no_degree_units": []}))
    monkeypatch.setattr(command, "INGESTION", copy)
    monkeypatch.setattr(command, "Api", Sfu)
    return copy


def run(monkeypatch, *args):
    monkeypatch.setattr(sys, "argv", ["compare", *map(str, args)])
    return command.main()


@pytest.mark.skipif(not (Path(__file__).parents[2] / "node_modules").exists(), reason="run npm install first")
def test_writes_a_private_page_and_prints_nothing_private(workspace, tmp_path, monkeypatch, capfd):
    pdf = tmp_path / "t.pdf"
    pdf.write_bytes(fake.build())
    assert run(monkeypatch, pdf) == 0
    printed = "".join(capfd.readouterr())
    assert "Checked" in printed
    for secret in ("BUS 232", "PSYC 100", "2.37", *fake.PRIVATE):
        assert secret not in printed
    out = workspace / "out" / "compare"
    page = (out / "report.html").read_text()
    assert "BUS 360W (C-)" in page and not any(p in page for p in fake.PRIVATE)
    assert all(stat.S_IMODE(os.stat(f).st_mode) == 0o600 for f in out.iterdir())


def test_says_what_to_do_with_the_wrong_file(workspace, tmp_path, monkeypatch, capfd):
    import pymupdf
    doc = pymupdf.open()
    for i in range(40):
        (doc.new_page() if i == 0 else doc[0]).insert_text((40, 40 + i * 15), "Academic Progress Report: requirement not satisfied")
    pdf = tmp_path / "t.pdf"
    pdf.write_bytes(doc.tobytes())
    assert run(monkeypatch, pdf) == 1
    assert "Could not read this transcript" in capfd.readouterr().err
    assert run(monkeypatch, tmp_path / "nothing.pdf") == 1


def test_out_is_never_committed():
    root = Path(__file__).parents[2]
    done = subprocess.run(["git", "check-ignore", "ingestion/out/compare/report.html"], cwd=root, capture_output=True)
    assert done.returncode == 0


def progress_report():
    """Made up, with the same columns as SFU's."""
    import pymupdf
    doc = pymupdf.open()
    rows = [("CHEM", "121", "General Chem/Lab I", "4.00", "Q/B-Sci", "2023 FA", "TR", "Test Credit"),
            ("BISC", "1XX", "Biological Sciences 100 div", "3.00", "", "2023 FA", "A", "Transferred"),
            ("BISC", "1XX", "Biological Sciences 100 div", "3.00", "", "2023 FA", "A", "Transferred"),
            ("ARCH", "131", "Human Origins", "3.00", "B-Soc/Sci", "2024 SP", "B", "Taken")]
    for table in (rows, rows[:2]):
        page = doc.new_page()
        page.insert_text((60, 40), f"Student ID: {fake.NUMBER}")
        page.insert_text((60, 60), fake.NAME)
        columns = (60, 85, 150, 330, 370, 420, 470, 510)
        for x, word in zip((60, 150, 330, 370, 420, 470, 510), ("Course", "Course Title", "Units", "WQB", "Term", "Grade", "Status")):
            page.insert_text((x, 100), word, fontsize=8)
        for i, row in enumerate(table):
            for x, word in zip(columns, row):
                page.insert_text((x, 114 + 14 * i), word, fontsize=8)
    return doc.tobytes()


def test_reads_test_and_transfer_courses_once_and_nothing_else():
    found = elsewhere(progress_report())
    assert found[0] == {"code": "CHEM 121", "title": "General Chem/Lab I", "units": 4.0, "designations": ["B-Sci", "Q"], "term": "2023-7", "grade": "TR"}
    assert [c["code"] for c in found] == ["CHEM 121", "BISC 1XX", "BISC 1XX (2)"]
    assert not any(p in json.dumps(found) for p in fake.PRIVATE)


@pytest.mark.skipif(not (Path(__file__).parents[2] / "node_modules").exists(), reason="run npm install first")
def test_uses_the_progress_report(workspace, tmp_path, monkeypatch, capfd):
    (tmp_path / "t.pdf").write_bytes(fake.build())
    (tmp_path / "r.pdf").write_bytes(progress_report())
    assert run(monkeypatch, tmp_path / "t.pdf", tmp_path / "r.pdf") == 0
    printed = "".join(capfd.readouterr())
    assert "Found 3 test and transfer courses" in printed and "CHEM" not in printed
    assert "CHEM 121 (TR)" in (workspace / "out" / "compare" / "report.html").read_text()
    # The same file twice is an easy mistake.
    assert run(monkeypatch, tmp_path / "t.pdf", tmp_path / "t.pdf") == 1
    assert "Could not read this Progress Report" in capfd.readouterr().err
