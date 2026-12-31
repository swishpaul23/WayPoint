# Prerequisite rules

Turns SFU's requisite wording into rules the engine can check. Rules start as drafts, and students only see ones a person has approved.

Set up `ingestion/courses` first, and fetch and load the term. Then, from `ingestion`:

```
python -m pages 2027/spring
python -m rules check 2027/spring
python -m rules load 2027/spring
python -m rules review 2027/spring
```

1. **check** compares every draft with SFU's wording: courses, grades, units, GPAs, admission terms, who it's for, co-requisites.
2. **load** saves them as drafts. It never touches an approved rule.
3. **review** makes a page in `out/` with SFU's wording beside each rule in plain English. Mark each one, then use **Copy approval** and run it in Supabase's **SQL Editor**. Use **Copy problems** for the ones to fix.

## The drafts

`drafts/<term>/<SUBJECT>.json`, one course a line. The format is in `src/engine/types.ts`.

- `wording` is a fingerprint of the text the rule came from. If SFU changes the text, the rule stops loading until it's redrafted. The text itself stays out of this public repo.
- `reading` explains a judgment call to the reviewer. Courses with one are listed first.
- `from: calendar` means the course isn't offered this term, so its wording comes from the calendar's course list (`python -m pages`).
- BUS, CMPT, PSYC, CRIM, ECON, CMNS, BPK, BISC and HSCI must have a rule for every course offered.
- `stands_in` names a course SFU doesn't list here that the rule sends to an advisor. Other subjects only have the courses a program names, and `check` lists the rest.
- `programs.json` names the programs that rules mention. Some, like `bus-joint-major`, stand for several.

## What the check can't see

It proves nothing was dropped or invented. It can't tell whether "and" and "or" are right: only the reviewer can.
