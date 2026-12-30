# Transcript reader

The app uses it through `api/upload.py`. It also runs on its own, below.

Redacts a goSFU transcript, then reads the courses from the redacted copy. Plain code, no AI model, no network.

```
cd ingestion
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest
python -m transcript ~/Downloads/transcript.pdf --out out
```

`out/` gets `redacted.pdf` and `transcript.json`. The terminal shows counts only.

## Order of work

1. **Redact** (`redact.py`). Deletes the text from the file, not just covers it.
   - Page header: everything goes unless it is on a short safe list, so a new field is hidden by default.
   - Everywhere else: the student's name, 9-digit numbers, emails, phones, postal codes and the previous school.
   - Also metadata, attachments, links, comments and hidden text.
2. **Prove it.** Reopens the finished file and stops with `redaction_incomplete` if anything is left.
3. **Read** (`parse.py`). Only accepts the output of `redact()`; raw PDF bytes raise an error.
4. **Check.** Units, grade points and GPAs must match the printed totals. Problems are listed in `issues` as codes for the student to review.

## Error codes

`not_a_pdf`, `too_large`, `password_required`, `scanned`, `not_recognized`, `redaction_incomplete`

## Know before you use it

- **Redacted is not anonymous.** Courses, terms and grades can still point to one person. Keep the output out of Gemini and logs, and behind row-level security.
- Tested on one real transcript. Official transcripts, graduate records, withdrawals and course-by-course transfer credit have not been tried.
- `repeat_code` is copied as printed. `EXCM` rows carry 0 units; the later attempt (`REIG`) carries the units.
- PyMuPDF is AGPL. Running a changed version as a web service means offering its source, or buying a licence.
- Never commit a real transcript. `tests/fake_transcript.py` draws a made-up one.
