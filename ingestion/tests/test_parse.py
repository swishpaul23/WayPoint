import json
import os
import subprocess
import sys

import pytest

import fake_transcript as fake
from transcript.parse import parse
from transcript.redact import redact


def read(**kwargs):
    return parse(redact(fake.build(**kwargs)))


def attempt(record, code, term):
    return next(a for a in record["attempts"] if a["code"] == code and a["term"] == term)


def test_refuses_a_pdf_that_was_not_redacted():
    with pytest.raises(TypeError):
        parse(fake.build())


def test_reads_a_completed_course():
    assert attempt(read(), "BUS 360W", "2025-1") == {
        "code": "BUS 360W", "title": "Business Communication", "term": "2025-1", "state": "completed",
        "credits": 4.0, "units_attempted": 4.0, "grade": "C-", "repeat_code": None}


def test_course_with_no_grade_yet_is_enrolled():
    a = attempt(read(), "MACM 101", "2025-7")
    assert (a["state"], a["grade"], a["credits"]) == ("enrolled", None, 3.0)


def test_repeated_course_keeps_both_attempts():
    record = read()
    first, second = attempt(record, "BUS 232", "2024-7"), attempt(record, "BUS 232", "2025-1")
    assert (first["grade"], first["credits"], first["repeat_code"]) == ("D", 0.0, "EXCM")
    assert (second["grade"], second["credits"], second["repeat_code"]) == ("B-", 3.0, "REIG")


def test_short_words_under_the_watermark_are_kept():
    assert attempt(read(), "PSYC 100", "2024-7")["title"] == "Intro.Psychology I"


def test_reads_program_terms_and_transfer_units():
    record = read()
    assert record["issued"] == "2026-12-24"
    assert record["first_term"] == "2024-7"
    assert record["program"] == " ".join(fake.BBA)
    assert record["transfer_units"] == 9.0 and record["test_units"] == 6.0
    assert [t["term"] for t in record["terms"]] == ["2024-7", "2025-1", "2025-7"]
    assert record["terms"][1]["cumulative_gpa"] == 2.37


def test_matching_totals_need_no_review():
    assert read()["issues"] == []


def _change(data, course=None, totals=None):
    name, program, courses, old_totals, cumulative, gpas = data
    return (name, program, course or courses, totals or old_totals, cumulative, gpas)


def test_flags_a_term_whose_courses_do_not_add_up():
    wrong = _change(fake.FALL, course=fake.FALL[2][:-1])
    assert {"code": "term_units_mismatch", "term": "2024-7"} in read(terms=(wrong, fake.SPRING, fake.ENROLLED))["issues"]


def test_flags_a_grade_that_does_not_match_its_points():
    rows = [fake.SPRING[2][0], (*fake.SPRING[2][1][:5], "A", *fake.SPRING[2][1][6:])]
    issues = read(terms=(fake.FALL, _change(fake.SPRING, course=rows), fake.ENROLLED))["issues"]
    assert {"code": "grade_points_mismatch", "term": "2025-1", "course": "BUS 360W"} in issues


def test_flags_a_line_it_does_not_understand_without_repeating_it():
    issues = read(footer="Dean's special remark")["issues"]
    assert [i["code"] for i in issues] == ["unread_line"]
    assert "remark" not in json.dumps(issues)


def test_nothing_private_in_the_result():
    text = json.dumps(read())
    assert [p for p in fake.PRIVATE if p in text] == []


def run(*args):
    return subprocess.run([sys.executable, "-m", "transcript", *map(str, args)], capture_output=True, text=True)


def test_command_writes_redacted_pdf_and_json_and_prints_nothing_private(tmp_path):
    source = tmp_path / "Tamsin Okonkwo.pdf"
    source.write_bytes(fake.build())
    done = run(source, "--out", tmp_path / "out")
    assert done.returncode == 0, done.stderr
    assert {p.name for p in (tmp_path / "out").iterdir()} == {"redacted.pdf", "transcript.json"}
    assert oct(os.stat(tmp_path / "out" / "transcript.json").st_mode)[-3:] == "600"
    shown = done.stdout + done.stderr
    assert not any(p in shown for p in fake.PRIVATE + ["BUS", "2.37"])


def test_command_fails_with_a_code_and_writes_nothing(tmp_path):
    source = tmp_path / "Tamsin.pdf"
    source.write_bytes(b"not a pdf")
    done = run(source, "--out", tmp_path / "out")
    assert done.returncode == 1 and done.stderr.strip() == "Could not read this transcript: not_a_pdf"
    assert not (tmp_path / "out").exists()
