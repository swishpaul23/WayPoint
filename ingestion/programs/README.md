# Program rules

Majors, minors, concentrations and university rules, drafted from SFU's calendar. Set up `ingestion/courses` first. From `ingestion`:

```
python -m pages 2027/spring
python -m programs review 2027/spring
python -m programs load 2027/spring
```

`review` and `load` check every draft against the saved page first, and stop if a course, number or section is unaccounted for.

One file per program in `drafts/<term>/`. Each requirement names the page section it comes from. `skipped` says why a section has no rule, `reading` explains a judgment call, and `wording` holds fingerprints that stop a draft loading after SFU edits the page. SFU's text itself stays out of this public repo.

- `uses_courses: true` means a course is used up there. `false` only looks, so it can count elsewhere too.
- `kind: wqb` is checked apart from the major, since those courses overlap everything.
- `../pages/hand.json` holds no-credit rules whose sentences the reader can't follow.
