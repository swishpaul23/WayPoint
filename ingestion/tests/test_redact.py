import io
import re

import pymupdf
import pypdf
import pytest

import fake_transcript as fake
from transcript import redact as redact_module
from transcript.errors import TranscriptError
from transcript.layout import words_on
from transcript.redact import redact


def everything_in(pdf: bytes) -> str:
    """Text, metadata and decoded streams, read by a different library from the one that redacts."""
    reader = pypdf.PdfReader(io.BytesIO(pdf))
    parts = [str(reader.metadata)] + [p.extract_text() for p in reader.pages]
    for n in range(1, reader.trailer["/Size"]):
        obj = reader.get_object(n)
        parts.append(str(obj))
        if hasattr(obj, "get_data"):
            stream = obj.get_data().decode("latin-1")
            parts.append(stream)
            # Text can also sit in a stream as hex, e.g. <54616d73696e>.
            parts += [bytes.fromhex(h).decode("latin-1") for h in re.findall(r"<((?:[0-9a-fA-F]{2})+)>", stream)]
    return "\n".join(parts)


def test_the_leak_check_sees_the_original():
    assert all(p in everything_in(fake.build()) for p in fake.PRIVATE)


def test_private_details_are_gone_from_the_whole_file():
    text = everything_in(redact(fake.build()).pdf)
    assert [p for p in fake.PRIVATE if p in text] == []


def test_courses_and_grades_survive():
    text = everything_in(redact(fake.build()).pdf)
    for kept in ("Business Communication", "PSYC", "14.69", "December 24 2026", "Student Name:"):
        assert kept in text


def test_counts_what_it_removed_without_saying_what_it_was():
    result = redact(fake.build())
    assert result.removed == {"name": 2, "student_number": 2, "birthdate": 2, "previous_school": 1}
    assert not any(p in repr(result) for p in fake.PRIVATE)


def test_unexpected_header_line_is_removed():
    text = everything_in(redact(fake.build(extra="Address: 12 Nowhere Lane")).pdf)
    assert "Nowhere" not in text


@pytest.mark.parametrize("footer", [
    "Printed for Tamsin Okonkwo-Reyes", f"Ref {fake.NUMBER}", "Ref 301 999 123", "tamsin@example.com", "Call 604-555-0142"])
def test_private_details_outside_the_header_are_removed(footer):
    text = everything_in(redact(fake.build(footer=footer)).pdf)
    assert footer.split()[-1] not in text


def test_long_name_is_fully_removed():
    text = everything_in(redact(fake.build(name="Longsurname, " + "Verylongname " * 6)).pdf)
    assert "Longsurname" not in text and "Verylongname" not in text


def test_name_that_matches_course_words_does_not_eat_courses():
    text = everything_in(redact(fake.build(name="Business, Spring")).pdf)
    assert "Business Statistics" in text and "2025 Spring" in text


def test_keeps_the_copy_restrictions_of_the_original():
    allowed = pymupdf.PDF_PERM_PRINT
    pdf = fake.build(encryption=pymupdf.PDF_ENCRYPT_AES_128, owner_pw="owner", permissions=allowed)
    with pymupdf.open(stream=redact(pdf).pdf) as out:
        assert not out.permissions & pymupdf.PDF_PERM_COPY


def test_stops_when_removal_did_not_work(monkeypatch):
    monkeypatch.setattr(redact_module, "_erase", lambda page, words: None)
    with pytest.raises(TranscriptError) as error:
        redact(fake.build())
    assert error.value.code == "redaction_incomplete"


def _blank():
    doc = pymupdf.open(); doc.new_page()
    return doc.tobytes()


def _other_pdf():
    doc = pymupdf.open(); doc.new_page().insert_text((50, 50), "Lecture notes for Tamsin")
    return doc.tobytes()


def _scan():
    doc = pymupdf.open(stream=fake.build())
    picture = doc[0].get_pixmap()
    page = doc.new_page(); page.insert_image(page.rect, pixmap=picture)
    return doc.tobytes()


@pytest.mark.parametrize("pdf, code", [
    (b"hello", "not_a_pdf"),
    (_blank(), "not_recognized"),
    (_other_pdf(), "not_recognized"),
    (_scan(), "scanned"),
    (fake.build(encryption=pymupdf.PDF_ENCRYPT_AES_128, user_pw="secret", owner_pw="o"), "password_required"),
    (b"%PDF-" + b"0" * (10 * 1024 * 1024 + 1), "too_large"),
], ids=["text file", "blank", "other PDF", "scan", "locked", "huge"])
def test_refuses_files_it_cannot_redact_safely(pdf, code):
    with pytest.raises(TranscriptError) as error:
        redact(pdf)
    assert error.value.code == code
    assert "Tamsin" not in str(error.value)



def test_footer_drawn_in_a_nested_form_stays_readable():
    # goSFU draws the footer in a form that borrows the page's fonts. Erasing can drop the borrowed font.
    with pymupdf.open(stream=fake.build()) as doc:
        page = doc[0]
        page.insert_font("hebo")
        form = doc.get_new_xref()
        doc.update_object(form, "<</Type/XObject/Subtype/Form/BBox[0 0 612 792]>>")
        doc.update_stream(form, b"BT /hebo 8 Tf 300 60 Td (Page 7) Tj ET")
        _, resources = doc.xref_get_key(page.xref, "Resources")
        doc.xref_set_key(int(resources.split()[0]), "XObject", f"<</fx0 {form} 0 R>>")
        draw = doc.get_new_xref()
        doc.update_object(draw, "<<>>")
        doc.update_stream(draw, b"q /fx0 Do Q")
        contents = doc.xref_get_key(page.xref, "Contents")[1].strip("[]")
        doc.xref_set_key(page.xref, "Contents", f"[{contents} {draw} 0 R]")
        pdf = doc.tobytes()
    reader = pypdf.PdfReader(io.BytesIO(redact(pdf).pdf))
    forms = [x.get_object() for x in reader.pages[0]["/Resources"]["/XObject"].values()]
    assert "Page 7" in reader.pages[0].extract_text()
    assert all("/hebo" in f["/Resources"]["/Font"] for f in forms if "/Resources" in f)


def test_leak_check_finds_leftovers_by_position_even_if_unreadable():
    with pymupdf.open(stream=fake.build()) as doc:
        number = next(w for w in words_on(doc[0]) if w.text == fake.NUMBER)
        doc[0].add_redact_annot(number[:4]); doc[0].apply_redactions()
        doc[0].insert_text((number.x0, number.y1 - 2), "\u0001\u0002\u0003", fontsize=8)
        with pytest.raises(TranscriptError):
            redact_module._prove_empty(doc.tobytes(), [[number], []])
