# Waypoint (myAdvisor), student interface

Built from the Raylight screens. React, TypeScript and Vite.

```
npm install
npm run dev        # http://localhost:5173
npm test           # rules engine
npm run build      # type check, then dist/ for Vercel
```

Needs Node 20.19 or newer. The app itself needs no Python. The transcript reader in `ingestion/` does; see its README.

## Publishing

Vercel builds from GitHub, using `vercel.json`. Every pushed branch gets its own preview link, and merging to `main` updates the live site. The rules engine tests run first, so a failing test stops the publish.

The site can only load scripts and data from its own address. If a feature needs an outside service, add it to `Content-Security-Policy` in `vercel.json`.

## Where things are

| Path | What |
|---|---|
| `src/engine` | Rules engine: prerequisites, low grades, GPA, co-op limits, degree audit. No React, so the API can share it. Uses the JSON rule format from the database design. |
| `src/data` | Sample catalog, programs and student. **Not real SFU rules.** Swap these for API calls. |
| `src/state/store.tsx` | All app state and every action |
| `src/components/guide.ts` | Turns what a student says into pages to open |
| `src/pages`, `src/styles` | Screens and design tokens |

## Not connected yet

- Google and SFU sign-in. The buttons just continue.
- Transcript reading. `ingestion/` works from the command line, but the upload page still loads a sample student.
- Advisor chat. Messages stay in the browser.
- The search-backed chatbot. Course help uses fixed answers.
- Writing, quantitative and breadth (WQB) rules, course offerings, and any program besides the two samples.

## Privacy

- Student details and grades stay in `sessionStorage`, which clears with the tab. Only display settings last longer.
- Nothing is logged or sent to an outside service.
- The guide only uses on-device speech recognition. Without it, students type. Do not switch to the ordinary browser speech API: it can send audio to the cloud.
