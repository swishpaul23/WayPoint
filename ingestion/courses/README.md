# Course loader

Copies SFU's undergraduate courses into the catalog: units, WQB labels, requisite wording and the terms each one was offered. It uses SFU's public [course outlines API](https://www.sfu.ca/outlines/help/api.html), at no more than 5 requests a second.

Fetching and loading are separate, so you can look at what came back before it goes in the database.

## Set up once

```
cd ingestion
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-courses.txt
```

## Fetch

```
python -m courses fetch 2027/spring --only BUS CMPT MACM MATH STAT
```

Files go in `out/courses`, which git ignores. Leave out `--only` for every department. If it stops, run the same command to carry on. To fetch a term afresh, delete its folder first.

For older terms, `--offered-only` just notes which courses ran. That is about 80 requests a term, not thousands:

```
python -m courses fetch 2025/spring 2025/summer 2025/fall --offered-only
```

## Past terms

SFU changes which courses carry a writing, quantitative or breadth label, so the app needs the labels from the term each student took a course. This takes about 5 minutes a term and can run while you do something else:

```
python -m courses fetch --past 2020/fall 2021/spring 2021/summer
```

## Descriptions and components

A normal fetch also keeps SFU's calendar description and how the course is taught (lecture, tutorial, lab). The course card shows both. Files saved before this are fetched again by the same command, so there's nothing to delete. `--past` keeps the description but not the components.

The newest three terms cover about three quarters of the catalog and take about 25 minutes:

```
python -m courses fetch 2027/spring 2026/fall 2026/summer
```

## Load

1. Run `db/migrations/007_course_loading.sql` and `013_course_card.sql` if you haven't.
2. Make a password with `openssl rand -hex 24`, then run this once in Supabase's **SQL Editor**. This login can only change the catalog's facts and drafts, never approved rules.
   ```sql
   create role myadvisor_ingest login password 'PASTE_IT_HERE' in role ingest_rw;
   ```
3. Take the same address as the app's `DATABASE_URL`, with the user changed to `myadvisor_ingest.YOUR-REF` and this new password. Never commit it.

```
export INGEST_DATABASE_URL='postgres://...'
python -m courses load 2027/spring
```

Loading twice changes nothing the second time.

## Good to know

- **Empty means not known.** SFU lists a term's courses before it publishes their units, labels and requisites. A course with no published units in any term waits outside the catalog, and the count is printed.
- **Odd values are flagged, not guessed.** `Check BUS 123: ...` means SFU used a wording this code hasn't seen.
- **Prerequisite text is only stored here.** Turning it into rules, and approving them, is the next step. Some co-requisites are written inside the prerequisite text.
- With `--offered-only`, a few courses may be listed that never had a section.
- If a department would lose more than 30% of its courses in a term, loading stops and changes nothing.
- Instructor names and contact details are never saved.
