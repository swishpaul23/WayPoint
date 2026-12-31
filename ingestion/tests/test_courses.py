"""Runs against a made-up API. The database tests need TEST_DATABASE_URL, an empty Postgres 15 or newer."""
import io
import json
import urllib.error

import psycopg
import pytest

from courses.api import Api, ApiError
from courses.fetch import fetch, read
from courses.load import Refused, load
from conftest import ADMIN
from courses.shape import Unexpected, details, labels, term_code, undergraduate

INFO = {"units": "3", "designation": "N/A", "prerequisites": "", "corequisites": ""}


class Fake:
    """SFU's API as a dictionary, counting requests."""

    def __init__(self, pages):
        self.pages, self.asked = pages, []

    def get(self, *path):
        self.asked.append("/".join(path))
        return self.pages.get("/".join(path))


def term(pages=None, name="2027/spring", dept="cmpt", **courses):
    """courses: number -> info, or None for a listed course with no sections."""
    pages = {} if pages is None else pages
    pages.setdefault(name, []).append({"text": dept.upper(), "value": dept})
    pages[f"{name}/{dept}"] = [{"text": n[1:].upper(), "value": n[1:], "title": f"Course {n[1:]}"} for n in courses]
    for n, info in courses.items():
        if info is not None:
            pages[f"{name}/{dept}/{n[1:]}"] = [{"value": "d100", "classType": "e", "sectionCode": "LEC"}, {"value": "d101", "classType": "n", "sectionCode": "LAB"}, {"value": "d200", "classType": "e", "sectionCode": "LEC"}]
            pages[f"{name}/{dept}/{n[1:]}/d100"] = {"info": {**INFO, **info}, "instructor": [{"name": "Private Person", "email": "p@sfu.ca"}]}
    return pages


# ---------- wording ----------
@pytest.mark.parametrize("text, expected", [
    ("N/A", []), ("", []), ("Writing", ["W"]), ("Quantitative/Breadth-Science", ["B-Sci", "Q"]),
    ("Writing/Breadth-Humanities", ["B-Hum", "W"]), ("Breadth-Humanities/Social Sciences", ["B-Hum", "B-Soc"]),
    ("Breadth-Social Sci/Science", ["B-Sci", "B-Soc"]),
    ("Quantitative/Breadth-Soc", ["B-Soc", "Q"]),
    ("Breadth-Hum/Social Sci/Science", ["B-Hum", "B-Sci", "B-Soc"]),
    ("Breadth-Humanities/Sciences", ["B-Hum", "B-Sci"]), ("Writing/Breadth-Hum/Soc Sci", ["B-Hum", "B-Soc", "W"]),
    ("Q/Breadth-Social Sci/Sciences", ["B-Sci", "B-Soc", "Q"]),
])
def test_reads_every_label_wording_seen_at_sfu(text, expected):
    assert labels(text) == expected


def test_never_drops_a_label_it_does_not_know():
    with pytest.raises(Unexpected):
        labels("Writing/Indigenous")


def test_term_codes():
    assert [term_code(t) for t in ("2027/spring", "2026/fall", "2027/summer")] == [1271, 1267, 1274]
    with pytest.raises(Unexpected):
        term_code("2027/winter")


def test_knows_undergraduate_numbers():
    assert [undergraduate(n) for n in ("105w", "499", "x99", "500", "813")] == [True, True, True, False, False]


def test_unpublished_is_not_the_same_as_none():
    assert details({"designation": "", "prerequisites": ""}) is None
    assert details(INFO)["prerequisites"] == ""
    assert details({**INFO, "prerequisites": "<p>MATH 151&nbsp;or\r\n 150</p>"})["prerequisites"] == "MATH 151 or 150"


# ---------- fetching ----------
def test_keeps_course_facts_and_leaves_people_out(tmp_path):
    parts = fetch(Fake(term(_225={"designation": "Quantitative", "prerequisites": "MACM 101"}, _999={})), "2027/spring", tmp_path, say=lambda _: None)
    [course] = read(parts)["cmpt"]["courses"]
    assert course == {"subject": "CMPT", "number": "225", "title": "Course 225", "sections": 2, "components": ["LAB", "LEC"],
                      "details": {"units": 3.0, "designations": ["Q"], "prerequisites": "MACM 101", "corequisites": "", "description": ""}}
    assert "Private" not in (parts / "cmpt.json").read_text()


def test_skips_courses_with_no_sections_and_tries_the_next_outline(tmp_path):
    pages = term(_225={}, _336=None)
    pages["2027/spring/cmpt/225/d200"] = pages.pop("2027/spring/cmpt/225/d100")
    [course] = read(fetch(Fake(pages), "2027/spring", tmp_path, say=lambda _: None))["cmpt"]["courses"]
    assert course["number"] == "225" and course["details"]["units"] == 3


def test_flags_a_course_it_cannot_read_and_goes_on(tmp_path):
    courses = read(fetch(Fake(term(_1={"designation": "New Thing"}, _2={})), "2027/spring", tmp_path, say=lambda _: None))["cmpt"]["courses"]
    assert "New Thing" in courses[0]["problem"] and courses[1]["details"]


def test_carries_on_where_it_stopped(tmp_path):
    api = Fake(term(term(_1={}), dept="bus", _2={}))
    fetch(api, "2027/spring", tmp_path, only=["cmpt"], say=lambda _: None)
    api.asked.clear()
    fetch(api, "2027/spring", tmp_path, say=lambda _: None)
    assert not [a for a in api.asked if "cmpt" in a]


def test_quick_mode_asks_once_a_department_and_a_full_fetch_replaces_it(tmp_path):
    api = Fake(term(_1={}, _2={}))
    fetch(api, "2027/spring", tmp_path, offered_only=True, say=lambda _: None)
    assert api.asked == ["2027/spring", "2027/spring/cmpt"]
    assert read(fetch(api, "2027/spring", tmp_path, say=lambda _: None))["cmpt"]["courses"][0]["details"]


def test_past_terms_ask_for_each_outline_once_and_fall_back_when_there_is_no_d100(tmp_path):
    pages = term(_1={"designation": "Writing"}, _2={})
    pages["2027/spring/cmpt/2/d200"] = pages.pop("2027/spring/cmpt/2/d100")
    api = Fake(pages)
    first, second = read(fetch(api, "2027/spring", tmp_path, past=True, say=lambda _: None))["cmpt"]["courses"]
    assert first["details"]["designations"] == ["W"] and first["sections"] is None
    assert second["details"]
    assert [a for a in api.asked if "/1" in a] == ["2027/spring/cmpt/1/d100"]


def test_fetches_a_department_again_when_its_wording_could_not_be_read(tmp_path):
    fetch(Fake(term(_1={"designation": "Writing/Mystery"})), "2027/spring", tmp_path, say=lambda _: None)
    parts = fetch(Fake(term(_1={"designation": "Writing"})), "2027/spring", tmp_path, say=lambda _: None)
    assert read(parts)["cmpt"]["courses"][0]["details"]["designations"] == ["W"]
    again = Fake(term(_1={"designation": "Writing"}))
    fetch(again, "2027/spring", tmp_path, say=lambda _: None)
    assert again.asked == ["2027/spring"]


def test_fetches_a_department_again_when_it_was_saved_without_descriptions_or_components(tmp_path):
    pages = term(_1={"description": "<p>Lists &amp; trees.</p>"})
    parts = fetch(Fake(pages), "2027/spring", tmp_path, past=True, say=lambda _: None)
    assert read(parts)["cmpt"]["courses"][0]["components"] is None
    [course] = read(fetch(Fake(pages), "2027/spring", tmp_path, say=lambda _: None))["cmpt"]["courses"]
    assert course["components"] == ["LAB", "LEC"] and course["details"]["description"] == "Lists & trees."
    old = {"term": "2027/spring", "offered_only": False, "courses": [{**course, "details": {k: v for k, v in course["details"].items() if k != "description"}}]}
    (parts / "cmpt.json").write_text(json.dumps(old))
    assert read(fetch(Fake(pages), "2027/spring", tmp_path, say=lambda _: None))["cmpt"]["courses"] == [course]


def test_retries_then_gives_up_but_takes_404_as_an_answer(monkeypatch):
    api = Api(per_second=1000, wait=lambda _: None)
    answers = iter([503, None])

    def answer(url):
        code = next(answers)
        if code:
            raise urllib.error.HTTPError(url, code, "", {}, io.BytesIO())
        return b"[1]"
    monkeypatch.setattr(api, "_read", answer)
    assert api.get("x") == [1]
    answers = iter([404])
    assert api.get("x") is None
    answers = iter([500] * 9)
    with pytest.raises(ApiError):
        api.get("x")


# ---------- database ----------
def put(tmp_path, pages, name="2027/spring", **options):
    parts = fetch(Fake(pages), name, tmp_path / str(len(list(tmp_path.iterdir()))), say=lambda _: None, **options)
    url = psycopg.conninfo.make_conninfo(ADMIN, user="course_loader", password="test")
    return load(url, read(parts))


def rows(db, sql):
    return db.execute(sql).fetchall()


def test_loads_twice_with_the_same_result(catalog, tmp_path):
    pages = term(_225={"designation": "Quantitative", "prerequisites": "MACM 101"}, _105w={"designation": "Writing"})
    put(tmp_path, pages)
    look = "SELECT number, c.units::float, c.designations, prerequisites, sections FROM catalog.course c JOIN catalog.course_term t ON t.course_id = c.id ORDER BY 1"
    first = rows(catalog, look)
    assert first == [("105W", 3.0, ["W"], "", 2), ("225", 3.0, ["Q"], "MACM 101", 2)]
    assert put(tmp_path, pages)["dropped"] == 0
    assert rows(catalog, look) == first


def test_newest_published_term_wins_in_any_order(catalog, tmp_path):
    put(tmp_path, term(_225={"units": "4"}))
    put(tmp_path, term(name="2020/fall", _225={"units": "3"}), "2020/fall")
    put(tmp_path, term(name="2027/summer", _225={"units": ""}), "2027/summer")
    assert rows(catalog, "SELECT units::float FROM catalog.course") == [(4.0,)]
    assert rows(catalog, "SELECT term, units::float FROM catalog.course_term ORDER BY 1") == [(1207, 3.0), (1271, 4.0), (1274, None)]


def test_does_not_invent_units_for_a_new_course(catalog, tmp_path):
    assert put(tmp_path, term(_1={"units": ""}))["waiting"] == 1
    assert rows(catalog, "SELECT 1 FROM catalog.course") == []


def test_quick_mode_does_not_erase_details(catalog, tmp_path):
    put(tmp_path, term(_1={}))
    put(tmp_path, term(_1={}), offered_only=True)
    assert rows(catalog, "SELECT units::float, sections FROM catalog.course_term") == [(3.0, 2)]


def test_keeps_descriptions_and_components_that_a_quicker_fetch_leaves_out(catalog, tmp_path):
    put(tmp_path, term(_1={"description": "Lists and trees."}))
    put(tmp_path, term(_1={}), past=True)
    assert rows(catalog, "SELECT description, components FROM catalog.course_term") == [("Lists and trees.", ["LAB", "LEC"])]


def test_removes_dropped_courses_but_not_most_of_a_department(catalog, tmp_path):
    every = {f"_{n}": {} for n in range(100, 110)}
    put(tmp_path, term(**every))
    fewer = {k: v for k, v in every.items() if k != "_100"}
    assert put(tmp_path, term(**fewer))["dropped"] == 1
    with pytest.raises(Refused):
        put(tmp_path, term(_101={}))
    assert rows(catalog, "SELECT count(*) FROM catalog.course_term") == [(9,)]
