# Program rules

Majors, minors, concentrations and university rules, drafted from SFU's calendar. Set up `ingestion/courses` first. From `ingestion`:

```
python -m pages 2027/spring
python -m programs review 2027/spring
python -m programs load 2027/spring
```

Some majors also have older calendars, for students who declared earlier. Save just that page, then load the term:

```
python -m pages 2024/fall --only cmpt-major
python -m programs load 2024/fall
```

Start each new program by comparing its page with earlier calendars, back to Fall 2023. An earlier version must keep every requirement key a later one has, because the app compares them when it doesn't know when a student declared.

Approve every calendar of a program together. With only the newest one live, a student from an older calendar would be checked against the wrong rules.

`review` and `load` check every draft against the saved page first, and stop if a course, number or section is unaccounted for.

One file per program in `drafts/<term>/`. Each requirement names the page section it comes from. `skipped` says why a section has no rule, `reading` explains a judgment call, and `wording` holds fingerprints that stop a draft loading after SFU edits the page. SFU's text itself stays out of this public repo.

- `uses_courses: true` means a course is used up there. `false` only looks, so it can count elsewhere too.
- `kind: wqb` is checked apart from the major, since those courses overlap everything.
- `also` lists other sections a rule needs, such as a table further down the page.
- `stands_in` names a course a person decided can replace a listed one. Say who and when in `reading`.
- `sums` lists totals a person added up from SFU's numbers, like 21 units plus 3. Explain them in `reading`.
- `plus` in a filter names courses that count beside its subject, like the IS courses in the Political Science minor.
- `at_sfu` on a `courses_from` rule counts only courses taken at SFU, for "at least six must be taken at SFU". A `residency` rule is for a share of a total.
- `same_as` reuses another term's draft when SFU changed nothing. The check still compares it with its own term's page.
- `../pages/hand.json` holds no-credit rules whose sentences the reader can't follow. `only_if` is a topic or period the app can't see. `any_order` is for "credit will only be given for" one of two courses. `said_by` is the course whose entry says it, when that isn't this one.
