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
