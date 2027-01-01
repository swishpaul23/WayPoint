# Waypoint (myAdvisor), student interface

Built from the Raylight screens. React, TypeScript and Vite.

```
npm install
npm run dev        # http://localhost:5173
npm test           # rules engine, saving, input checks
npm run build      # type check, then dist/ for Vercel
```

Needs Node 20.19 or newer. The transcript reader is Python, and `ingestion/README.md` covers its setup and tests. To try uploads on your laptop, turn on its venv and run this beside `npm run dev`:

```
export VITE_SUPABASE_URL=https://YOUR-REF.supabase.co
python api/upload.py
```

## Publishing

Vercel builds from GitHub, using `vercel.json`. Every pushed branch gets its own preview link, and merging to `main` updates the live site. The rules engine tests run first, so a failing test stops the publish.

The site can only load scripts and data from its own address. If a feature needs an outside service, add it to `Content-Security-Policy` in `vercel.json`.

## Accounts and database

Leave the settings below out and the app runs as a demo on sample data, with nothing saved. Add them and it uses real accounts.

How it works: Supabase Auth signs the student in with Google. The browser sends that sign-in token to `/api/me`, which checks it and reads or saves the student's record in Postgres. The browser never talks to the database itself.

### Set up Supabase

1. In **SQL Editor**, run the files in `db/migrations` in number order.
2. Make a password with `openssl rand -hex 24`, then run this with it filled in. The API signs in as this limited user, never as `postgres`.
   ```sql
   create role myadvisor_api login password 'PASTE_IT_HERE' in role api_rw;
   ```
3. In [Google Cloud](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Its redirect URI is `https://YOUR-REF.supabase.co/auth/v1/callback`.
4. In Supabase under **Authentication > Sign In / Providers**, turn on Google with that client's ID and secret, and turn off Email.
5. Under **Authentication > URL Configuration**, set the Site URL to the live site and add these redirect URLs: the live site's `/start`, and `http://localhost:5173/start`.

### Settings

Copy `.env.example` to `.env.local` for your laptop, and add the same three in Vercel under **Settings > Environment Variables**. Redeploy after changing them.

`DATABASE_URL` comes from Supabase's **Connect** button, **Transaction pooler**. Change the user from `postgres.YOUR-REF` to `myadvisor_api.YOUR-REF` and use the password from step 2.

### Approving programs

Rules stay drafts until an admin approves them, and the database records who did. After that person has signed in once, make them an admin in **SQL Editor**:

```sql
update student.app_user set role = 'admin' where email = 'THEIR_EMAIL';
```

An approved program can't be edited. Set it back to draft first, which also hides it from students.

### Test the database rules

These need an empty Postgres 15 or newer, never the real one. Without the setting they are skipped.

```
TEST_DATABASE_URL=postgres://postgres@localhost:5432/empty_db npm test
```

## Where things are

| Path | What |
|---|---|
| `src/engine` | Rules engine: prerequisites, low grades, GPA, co-op limits, degree audit. No React, so the API can share it. Uses the JSON rule format from the database design. |
| `src/engine/autoplan.ts` | Auto plan: places what's left by graduation term, summers and co-op. Worked out fresh each time, so only the choices are saved. |
| `src/data/catalog.ts` | SFU's courses and rules in memory, set once from `/api/catalog` |
| `src/data/sample.ts`, `src/demo` | The made-up student for the demo, and a copy of the real rules for running without an account |
| `src/data/filters.ts` | Course explorer filters: when a course runs, WQB, level, and what the student still needs |
| `src/account/programs.ts` | Works out what the rules need to know about a student's program and when they got in |
| `src/state/store.tsx` | All app state and every action |
| `src/components/guide.ts` | Turns what a student says into pages to open |
| `src/account` | Google sign-in, loading and autosave |
| `api/me.ts`, `server` | The API: checks the token and the input, then reads or saves |
| `ingestion/courses` | Fetches SFU's courses and loads them into the catalog. Run by hand, see `ingestion/courses/README.md` |
| `ingestion/rules` | Prerequisite rules: drafts, the check against SFU's wording, and the review page. See `ingestion/rules/README.md` |
| `ingestion/pages` | Saves the calendar pages that program rules come from, without course descriptions. `python -m pages 2027/spring` |
| `ingestion/programs` | Majors, minors and university rules: drafts, the check, the review page and the loader. See `ingestion/programs/README.md` |
| `src/engine/requirements.ts` | Turns stored program rules into what the audit reads |
| `api/catalog.ts`, `server/catalog.ts` | Sends the approved programs, courses and rules. The same for everyone, so it needs no sign-in |
| `api/course.ts`, `server/course.ts` | One course's description and components, asked for when its card opens |
| `api/feedback.ts`, `server/feedback.ts` | Saves landing page feedback, no sign-in needed. Read it in Supabase's Table Editor: schema `student`, table `feedback` |
| `api/upload.py`, `ingestion` | Reads a transcript PDF: removes private details, then lists the courses |
| `requirements.txt` | What the Python part needs on Vercel |
| `db/migrations` | Tables and access rules. Only `003` is specific to Supabase |
| `src/pages`, `src/styles` | Screens and design tokens |

## Not connected yet

- SFU sign-in (CAS). Google only.
- Marking which grades came from a transcript. Everything saved from the app counts as typed in, because the student can edit it first.
- Advisor chat. The page helps a student word a question and links to SFU's advising pages. Nothing is sent or saved.
- Seats in auto plan. It places courses by prerequisites, credits and the terms SFU normally offers them, which is a pattern and not a promise.
- The search-backed chatbot. Course help uses fixed answers.
- Honours and joint majors, extended minors, and some minors (17 are in), and any major besides Business, Computing Science, Psychology, Criminology, Economics, Communication, Biomedical Physiology, Kinesiology, Biological Sciences and Health Sciences. Students in others see "not checked yet".
- Prerequisites outside BUS, CMPT, PSYC, CRIM, ECON, CMNS, BPK, BISC and HSCI, apart from courses a major names. The rest say they haven't been checked.
- Calendars before Fall 2023, and older versions of SFU's general degree rules. The app says to ask an advisor.

## Privacy

- With an account, student details and grades are saved in our Supabase database and nowhere else. The browser keeps only the sign-in and display settings.
- Feedback saves the message, the time and an email if one is given. It isn't linked to an account, so deleting an account doesn't remove it.
- An uploaded transcript or Progress Report stays in memory for one request. Only test and transfer courses are read from a Progress Report. The PDF is never stored, and nothing is saved until the student confirms.
- In the demo, they stay in `sessionStorage`, which clears with the tab.
- The API logs the kind of error only, never what was sent. The API runs in Montréal (`regions` in `vercel.json`).
- Deleting an account removes the record and the Google sign-in straight away. Supabase's own backups, on paid plans, keep a copy until they expire.
- The voice guide is taped off as "Coming soon": `Shell.tsx` shows `VoiceGuideSoon` instead of `VoiceGuide`. When it returns, it only uses on-device speech recognition. Without it, students type. Do not switch to the ordinary browser speech API: it can send audio to the cloud.
