import json

from pages.__main__ import PAGES, fetch
from pages.nocredit import no_credit, no_degree_units
from pages.outline import outline, sections

COURSE = """<div class="course"> <a class="course-link" href="/x"> BUS {n} - <span class="course-title"> A (Very) Odd Title </span> <span class="units"> ({u}) </span> </a>{mark}
<div class="course-description"><p>Prerequisite: BUS 999.</p></div><div class="four-columns course-sections"><table><tr><td>D100 A. Person</td></tr></table></div></div>"""
PAGE = f"""<html><body><nav><h1>Menu</h1></nav><section class="main"><div class="above-main"><h3>Please note:</h3></div>
<h1>Business Major</h1><h2>Program Requirements</h2><h3>Lower Division</h3><p>Students complete one of</p>
{COURSE.format(n=201, u=3, mark='<span title="at SFU"> ^^ </span>')}
{COURSE.format(n='217W', u=3, mark='')}
<p class="footnote">^^<br>to be completed at SFU&nbsp;only.</p><h3>Upper Division</h3><p>36 units</div><div class="below-main"><p>Later</p></div></section><footer>Contact</footer></body></html>"""


def test_keeps_rules_and_drops_descriptions_timetables_and_menus():
    text = outline(PAGE)
    assert text == ("# Business Major\n## Program Requirements\n### Lower Division\nStudents complete one of\n[BUS 201 3 ^^] [BUS 217W 3]\n"
                    "^^\nto be completed at SFU only.\n### Upper Division\n36 units")
    assert sections(text)["Program Requirements > Upper Division"] == "36 units"


def test_joins_a_heading_that_is_split_across_lines_in_the_file():
    text = outline('<section class="main"><h3>\n <a href="/x">CMPT 120</a>\n - Intro\n (3)\n</h3>\n<p>\n Students with credit for CMPT 130\n may not take this course for further credit. </p></section>')
    assert text.startswith("### CMPT 120 - Intro (3)\n")
    assert no_credit(text)[0]["CMPT 120"][0]["blocked_by"] == {"courses": ["CMPT 130"]}


def read(sentence):
    found, unread = no_credit(f"### CMPT 1 - Before (3)\nNothing.\n### CMPT 120 - Intro (3)\nAn intro. {sentence} Quantitative.")
    return found.get("CMPT 120"), unread


def test_reads_plain_lists_and_shared_subjects():
    [rule], unread = read("Students with credit for CMPT 102, 128, 130 or IAT 265 may not take this course for further credit.")
    assert rule["blocked_by"] == {"courses": ["CMPT 102", "CMPT 128", "CMPT 130", "IAT 265"]} and not unread
    assert rule["source_text"].endswith("further credit.")
    assert read("Students who have taken CMPT 125, 129 or 135 first may not then take this course for further credit.")[0][0]["blocked_by"]["courses"][-1] == "CMPT 135"


def test_reads_or_higher_as_a_level():
    rules, _ = read("Students with credit for CMPT 126, 135 or CMPT 200 or higher may not take this course for further credit.")
    assert [r["blocked_by"] for r in rules] == [{"subjects": ["CMPT"], "level_min": 200}, {"courses": ["CMPT 126", "CMPT 135"]}]


def test_keeps_the_topic_or_period_as_a_condition():
    [rule], _ = read("Students with credit for CMPT 419 under the title “Machine Learning” may not take this course for further credit.")
    assert rule["blocked_by"] == {"courses": ["CMPT 419"]} and "Machine Learning" in rule["only_if"]
    assert read("Students with credit for CMPT 401 before September 2008 may not take this course for further credit.")[0][0]["only_if"] == "before September 2008"


def test_leaves_anything_else_for_a_person():
    for odd in ("Students who have obtained credit for, or are currently enrolled in a computing science course at the 200-level or higher may not take this course for further credit.",
                "Students with credit for a Selected Topics course may not complete this course for further credit.",
                "Students with credit for ECON 210 or ECON 389 in 1131 cannot take this course for further credit."):
        assert read(odd) == (None, [f"CMPT 120: {odd}"])


def test_never_drops_a_second_course_after_a_condition():
    assert read("Students who have taken ECON 387 in Fall 1998, or ECON 383 in Fall 2001 may not take this course for further credit.")[0] is None


def test_reads_the_selected_topics_courses_as_a_group():
    [rule], _ = read("Students who have taken BUS 490-495 under this topic may not take this course for further credit.")
    assert len(rule["blocked_by"]["courses"]) == 6 and rule["only_if"] == "under this topic"


def test_finds_courses_whose_units_do_not_count():
    text = "### BUS 325 - Co-op Practicum II (3)\nWork. Units for this course do not count towards the units required for an SFU degree.\n### BUS 312 - Finance (3)\nMoney."
    assert no_degree_units(text) == ["BUS 325"]
    assert no_degree_units(text.replace("the units", "the Units")) == ["BUS 325"]  # SFU's page has this for CMNS 495.


def test_saves_pages_and_says_what_is_missing(tmp_path, capsys):
    class Fake:
        def page(self, url):
            return None if url.endswith("minor.html") else PAGE.replace("36 units", "36 units " * 40)

    assert fetch(Fake(), "2027/spring", tmp_path) == 1
    assert "Check cmpt-minor" in capsys.readouterr().out
    saved = json.loads((tmp_path / "bus-major.json").read_text())
    assert saved["url"].endswith(PAGES["programs"]["bus-major"]) and len(saved["sha256"]) == 64
