# How Marksense is built, and why

This page is for a developer who opens the repository for the first time. It explains the parts, follows one test from start to finish, and gives the reason for each larger choice, with what it costs. The [README](../README.md) has the features, the setup and the test accounts.

## The parts

```mermaid
flowchart LR
  B["Browser<br/>React pages"]
  subgraph S["API server (Express, on Render)"]
    R["Routes<br/>server/routes"]
    A["Rules<br/>auth.js, http.js"]
    Q[("PostgreSQL in memory<br/>all queries run here")]
    R --> A --> Q
  end
  F[("Cloud Firestore<br/>the permanent copy")]
  L["Firebase Realtime Database<br/>live notes"]
  U["Firebase Authentication<br/>passwords"]
  M["Brevo<br/>emails"]
  G["Gemini<br/>question drafts"]

  B -- "asks and changes" --> R
  Q -- "each change, before the answer" --> F
  F -- "everything, once at the start" --> Q
  R -- "something changed" --> L
  L -- "look again" --> B
  R --> U
  R --> M
  R --> G
```

The browser never talks to Firestore, Gemini or Brevo. It has no key for them. Only the server does, so every rule is in one place.

## The data

```mermaid
erDiagram
  departments ||--o{ sections : "4 years, 5 each"
  departments ||--o{ courses : has
  sections ||--o{ users : "students"
  courses ||--o{ batches : "one for each section"
  batches ||--o{ enrollments : has
  users ||--o{ enrollments : has
  courses ||--o{ topics : has
  topics ||--o{ materials : has
  topics ||--o{ questions : has
  courses ||--o{ assessments : has
  assessments ||--o{ assessment_questions : has
  questions ||--o{ assessment_questions : "approved only"
  assessments ||--o{ attempts : has
  attempts ||--o{ answers : has
```

Two views stand on top of this, and all statistics come from them:

- `assessment_state` says whether a test is a draft, upcoming, open or closed. No job has to switch it at the right minute.
- `topic_scores` adds up the marks of each student in each topic, for the paper that counts, and says whether the results are out. Students only get rows that are out.

## One test, from start to finish

| Step | What happens | Where |
|---|---|---|
| Draft | The AI writes questions and saves them as `pending` | `server/drafts.js` |
| Second look | The AI solves each question again without seeing the key. A different answer is shown to the teacher | `server/drafts.js` |
| Approve | The teacher approves. A database trigger refuses any other question in a test | `server/schema.js`, `approved_only` |
| Start | The server writes `deadline_at` once, with the clock of the database | `server/routes/student.js` |
| Answer | Every click is saved. After a refresh the browser gets the answers and the same deadline back | `client/src/pages/Exam.jsx` |
| Submit | The row is locked and graded in one transaction. A second submit finds `submitted_at` filled and changes nothing | `server/grading.js`, `finalize` |
| Time is up | The same function collects papers that nobody submitted | `server/grading.js`, `sweepExpired` |
| Release | Until then the student only sees "submitted" | `server/routes/assessments.js` |
| Recommend | Each topic below 50% gets materials, practice questions and, on request, a study plan | `server/analytics.js` |

## Who may see what

Every request passes three checks:

1. `requireUser` in `server/auth.js` reads the session and loads the account again, so somebody who was switched off is out at once.
2. `allow('instructor')` and similar lines check the role.
3. `courseFor` in `server/http.js` checks this course for this person. It asks the SQL functions `sees_course` and `sees_batch`, which the lists and reports use too. A stranger gets "not found", not "forbidden", so the API does not confirm that a course exists.

`tests/reach.test.js` reads the list of addresses from the running app and tries each one as somebody who should not get in. A new address without a check makes that test fail.

## Choices and what they cost

### Firestore keeps the data, PostgreSQL answers the questions

Firestore is free and keeps the data when the server restarts. But it cannot join tables or work out averages for groups, and this app is mostly that. So the server loads all documents into PostgreSQL in its own memory (PGlite) when it starts and runs all SQL there. A trigger notes which documents a change touched, and they are saved to Firestore before the person gets the answer.

- **Good:** real transactions, unique constraints and views. The same SQL runs on a normal PostgreSQL server when `DATABASE_URL` is set.
- **Cost:** only one server can write, and the data must fit in its memory. That is fine for a college, not for a whole university system. The next step would be a hosted PostgreSQL, which needs one setting and no change in the code.
- **If Firestore is slow:** the person gets the answer after six seconds and saving goes on. If saving fails, `/api/health` says so.

### Live notes carry no data

When something changes, the server writes a short note such as "a result is out" to the line of each person concerned. The page then asks the API again. The access rules are therefore checked in one place, and no mark ever travels through the live channel. The cost is one more request for each change.

### The server decides, the browser shows

The timer in the browser is only a display. Right answers are not sent during a test. Scores are worked out on the server. A student who changes the page with the developer tools changes only their own screen.

### AI can fail, and the app goes on

Without a key everything except AI works. A model that is busy is asked once more, then the next model takes over. Nothing the AI writes reaches a student before a teacher has approved it.

### SQL by hand, no ORM

The reports are long queries with groups and conditions. An ORM would hide them and would still need raw SQL for the difficult ones. Every value is passed as a parameter, never pasted into the text.

### Free hosting

The API sleeps after about 15 quiet minutes and needs up to a minute to start. The website comes from Firebase Hosting, which does not sleep, and wakes the API when somebody opens it. Pages show their last content meanwhile. A paid plan would remove the wait.

## Checks

`npm run lint` checks style and mistakes, `npm test` runs all tests. GitHub runs both, and the build, after every push (`.github/workflows/check.yml`). Each test file starts the real API with a database of its own, so the tests go through the same doors as the website.
