# Marksense

[![Check](https://github.com/himatejachowdary/marksense/actions/workflows/check.yml/badge.svg)](https://github.com/himatejachowdary/marksense/actions/workflows/check.yml)
[![CodeQL](https://github.com/himatejachowdary/marksense/actions/workflows/codeql.yml/badge.svg)](https://github.com/himatejachowdary/marksense/actions/workflows/codeql.yml)
[![Live application](https://img.shields.io/badge/live-marksense.web.app-14532d)](https://marksense.web.app)
[![React 19](https://img.shields.io/badge/React-19-14532d?logo=react&logoColor=white)](client/src)
[![Node.js 22 or newer](https://img.shields.io/badge/Node.js-22%2B-14532d?logo=nodedotjs&logoColor=white)](server)
[![PostgreSQL](https://img.shields.io/badge/SQL-PostgreSQL-14532d?logo=postgresql&logoColor=white)](server/schema.js)
[![Firebase](https://img.shields.io/badge/data-Firestore-14532d?logo=firebase&logoColor=white)](server/store.js)

Marksense is my project for the DIGIT IT internship technical assignment, December 2026. It is a student learning and performance analytics platform for a college. Instructors manage courses, draft questions with AI and run timed tests. Students sit them on a digital answer sheet, and every topic below 50% turns into a list of what to read and practise next.

- **Candidate:** Cherukumalli Himateja, roll number 2311CS030099
- **Live application:** https://marksense.web.app (choose **Try demo** to look around)
- **Demonstration video:** https://youtu.be/rr1DzG2bWfU (11 minutes 31 seconds)
- **Project guide:** [docs/Marksense-project-guide.pdf](docs/Marksense-project-guide.pdf), where I explain what the app does, how it is built and how to run it
- **Technical report:** [docs/Marksense-technical-report.pdf](docs/Marksense-technical-report.pdf), five pages in the style of an IEEE paper
- **What changed:** [CHANGELOG.md](CHANGELOG.md), version by version

[![The starting page of Marksense](docs/images/start.webp)](https://marksense.web.app)

**Contents:** [What I wanted to build](#what-i-wanted-to-build) · [A look inside](#a-look-inside) · [Test accounts](#test-accounts) · [Run it](#run-it-on-your-computer) · [Technology](#technology) · [Business rules](#how-each-business-rule-is-enforced) · [Security](#security) · [Checklist](#requirement-checklist) · [Beyond the brief](#beyond-the-brief) · [AI integration](#ai-integration) · [Assumptions](#assumptions) · [Limitations](#known-limitations) · [AI usage](#ai-usage-declaration)

## What I wanted to build

A mark tells a student how a test went, but not what to do next. I built Marksense around that gap. These are the decisions that shaped it:

- **It works like a college.** Departments, four years, the same five sections in every year, and one instructor for each subject and section. An instructor sees only the students they teach.
- **Nobody can register.** A college knows its students, so an admin adds them, one by one or as a CSV file for one section.
- **A person decides, not the AI.** The AI writes questions and solves them a second time without the key. The instructor still approves each one, and chooses how many questions there are and how long the test takes.
- **Tests are live.** The server keeps the time. The instructor can watch a running test and give more minutes, and results reach the student's open page without a refresh.
- **Copied work is shown, not punished.** Two equal hand-ins are put side by side, and the instructor or admin decides.

## A look inside

All pictures show the sample college with invented people.

| Student: a test with its answer sheet | Instructor: the same test, live |
|---|---|
| ![A question with several right answers, the clock and the answer sheet](docs/images/exam.webp) | ![Live view with the progress and time left of each student](docs/images/live.webp) |
| **Instructor: building a paper** | **Instructor: what the class did not understand** |
| ![Question bank beside the paper](docs/images/questions.webp) | ![Report of a test with topics and the spread of marks](docs/images/report.webp) |
| **Two students, one text** | **Admin: years, sections and who teaches what** |
| ![Two hand-ins side by side with the same passages marked](docs/images/compare.webp) | ![Department page with four years and five sections](docs/images/department.webp) |
| **Student: today** | **On a phone** |
| ![The student's first page](docs/images/student.webp) | <img src="docs/images/phone-today.webp" alt="First page on a phone" width="46%"> <img src="docs/images/phone-progress.webp" alt="Progress by topic on a phone" width="46%"> |

## Test accounts

Open https://marksense.web.app and choose **Try demo**, then a role. That is a sample college at an address of its own, https://marksense-demo.web.app, where these accounts also work by hand on the login page. If you run the project on your computer, you get the same college. The login page of marksense.web.app is for real accounts, so I do not show test accounts there.

I kept the demo apart from the real data, and it stores nothing: about 15 minutes after the last visitor it falls asleep, and it starts afresh with sample data dated to that day. The first visitor after a pause waits up to a minute.

The password for all of them is `Marksense#2026`.

| Role | Email |
|---|---|
| Main admin, whole college | `admin@marksense.test` |
| Department admins (heads of department) | `hod.ds@marksense.test`, `hod.aiml@marksense.test`, `hod.it@marksense.test` |
| Instructor | `instructor@marksense.test` (Database Systems), `arvind@marksense.test` (Operating Systems) |
| Student | `student@marksense.test` |
| More students | `divya@marksense.test`, `rahul@marksense.test`, `fatima@marksense.test` and ten others, listed under Admin → People |

Most demo tests can be sat once; the Operating Systems revision test allows three attempts. If somebody has already used the main student account, please take another one. The Mid-term asks for a code before it starts: `HALL24`. I locked the sign-in of the admins, both instructors and the main student, so no visitor can shut the next one out.

The starting page has a three-question sample test that needs no account. After signing in to a demo account, a short list suggests three things to try.

The demo admin is public, so it manages only fictional people and those it adds itself. It cannot see or change real accounts, add admins, or send emails.

**Ten-minute tour**
1. *Student:* start a Revision Test, answer something, refresh the page, submit. Then open "Work on these next". The Lab Quiz has questions with several right answers, typed numbers and a calculator.
2. *Instructor:* review the waiting AI questions. One contains a deliberate mistake, and its source quote is flagged. Generate more from a lecture note, then open a course's Register.
3. *Instructor:* open **To check**. Two students handed in the same text. Compare them side by side, then decide. Choose **New assessment** to see the question panel.
4. *Arvind:* release the results of Operating Systems Unit Test 2. Only then can students see scores and answers.
5. *Two windows:* start a test as a student. As its instructor, open the test's **Live view** and press **+5 min**. The student's clock changes within a second or two. Close the test and release the results: the student's page shows them without a refresh.
6. *Reports:* in the **Tests** tab, open Unit Test 1 and look at its Summary, Questions and To check tabs. Then try the **Watch list**, which says why each student is on it.
7. *Head of department* (`hod.ds@`): open the department and switch between the four years. Open 1st year, **Alpha**, and choose **Upload CSV**: the example file there shows the three columns. **Who teaches what** is a grid of subjects and sections; choose an instructor in a cell. That person now sees this subject for this section only. The head can choose themself too: an admin may teach, and finds **Your classes** on the overview.
8. *Admin:* choose **Add instructor**, tick a course and set a first password. Sign in as that person: they must choose their own password before anything else opens.

## Run it on your computer

You need Node.js 22 or newer. There is no database to install.

```
npm install
npm run dev
```

Open http://localhost:5173. The first start takes about ten seconds while the demo data is created.

| Command | What it does |
|---|---|
| `npm run dev` | API on port 4000 and web app on port 5173 |
| `npm test` | All API tests, each file on a fresh database. Set `TEST_DATABASE_URL` to use a real PostgreSQL server |
| `npm run lint`, `npm run format` | Finds mistakes and untidy code; tidies it |
| `npm run build` then `npm start` | Production build, everything on one port |
| `npm run db:reset` | Deletes all data and loads the demo data again. Stop the app first |

GitHub runs the tests, the lint check and the build after every push (`.github/workflows/check.yml`).

To use your own PostgreSQL, Firebase project or AI provider, copy `.env.example` to `.env` and fill it in. [docs/DEPLOY.md](docs/DEPLOY.md) explains each step.

## Technology

| Part | Choice | Why |
|---|---|---|
| Frontend | React 19, Vite, plain CSS | Small bundle. I used no UI kit, so the look is my own |
| Backend | Node.js, Express 5, zod | One language throughout, every input checked |
| Data | Cloud Firestore | Keeps everything online: people, courses, files, questions, attempts, answers. Free, and a restart of the server loses nothing |
| Queries | PostgreSQL, in the memory of the server (PGlite) | My reports need joins and averages, and the rules need transactions, unique constraints and views. Firestore has no joins |
| Scrolling | Lenis | Smooth wheel and link scrolling, off for people who prefer less motion |
| Local database | PGlite in a folder | The same SQL on a laptop, without an install or a Firebase account |
| Live updates | Firebase Realtime Database | Reaches every open page even with several servers. It carries notes, never data |
| Sign-in | Firebase Authentication | Keeps the passwords people choose. My server keeps a hash (bcrypt) only for addresses without a mailbox: the demo accounts and an invented admin address |
| Email | Brevo's web API | Works on free hosts, which block the usual mail ports |
| AI | Google Gemini, or any other OpenAI-style chat API | One key switches it on. When a model is busy, the next one takes over |

```
Browser (React)
   │  signed session          ▲ "something changed, look again"
   │                          └── Firebase Realtime Database ◄── written by the API only
   ▼
Express API ── checks role and ownership on every request
   ├── Brevo        sends codes, password links and course emails (REST)
   ├── Firebase     Firestore: all data. Authentication: passwords. Realtime Database: live notes (REST)
   ├── PostgreSQL   in memory: a working copy of Firestore, for queries and rules
   └── AI provider  question drafts and study plans; the key stays on the server
```

In [docs/DESIGN.md](docs/DESIGN.md) I explain the design with diagrams, follow one test from start to finish, and give the reason for each larger choice and what it costs.

### Where things are

```
server/schema.js       tables, the approval trigger and the two views behind all statistics
server/grading.js      marking a paper, and collecting papers whose time ran out
server/analytics.js    topic scores, recommendations, course progress, study days, the register
server/live.js         who hears about a change, and the clock that opens and closes tests
server/store.js        loads from and saves to Cloud Firestore     firestore.rules   only the server's account may enter
server/signal.js       live updates through Firebase Realtime Database     database.rules.json   who may read and write there
server/captcha.js      reCAPTCHA check at sign-in     server/mail.js   all emails (Brevo)
server/answers.js      the kinds of questions: what a right answer is, and how much a partly right one is worth
server/integrity.js    signs that a paper deserves a second look     server/alike.js, likeness.js   written work that looks the same
server/ai.js           the connection to the AI, answers about materials, study plans, written tasks
server/drafts.js       AI questions: writing, solving again, changing, reading a photo     server/relay.js   AI for the public demo
server/settings.js     the AI key from the System page, encrypted
server/auth.js         session cookie     server/firebase.js   Firebase REST calls
server/twostep.js      codes from an authenticator app     server/signins.js   sign-in history and lockout
server/csv.js          reading and writing spreadsheets
server/routes/         one file per area of the API; teach.js = live view and imports, community.js = doubts, goals, certificates
client/src/public.css  starting page and sign-in pages     client/src/app.css      the app after signing in
client/src/styles.css  shared buttons, tables, charts, forms
client/src/site.js     my name for the footer line "Designed and built by ..."
client/src/pages/      one file per screen     client/src/pages/Exam.jsx   the test hall
client/src/build.jsx, studio.jsx   setting a test, and the panel for its questions
tests/                 business rules, access, AI, accounts and invitations, and the added features. reach.test.js tries every address of the API
```

## How each business rule is enforced

| Rule | How |
|---|---|
| Teachers see only their sections | `sees_course`, `sees_batch`, `sees_seat` and `sees_test` in `server/schema.js`, used by every query on courses, tests and reports |
| Students access only enrolled courses | `courseFor()` in `server/http.js` is the single gate for course data. Everyone else gets a 404 |
| Timer continues after refresh | `attempts.deadline_at` is set once by the database clock. The browser only displays the difference |
| No duplicate submissions | One attempt unless the instructor allows more. `unique (assessment_id, student_id, attempt_no)` plus an index that permits only one unfinished paper, and a row lock in `finalize()` lets only the first submission be graded |
| Answers hidden until release | The question query of a running test does not select the answer. Results carry only a status until `released` is true. A test must be closed before it can be released |
| AI questions need approval | They are saved as `pending`. A database trigger refuses any question that is not approved, even if the API had a bug |
| Statistics from real records | Every topic percentage comes from the view `topic_scores`. The demo data stores only the options students ticked, and grades them with the same rules |
| Below 50% gives recommendations | `recommendations()` returns every such topic with materials (unread first), practice questions and an optional AI study plan |

## Accounts

Nobody can register. An admin adds instructors, students and other admins, one by one or as a list pasted from a spreadsheet, and assigns their courses in the same step. There are two ways in:

- **Email link:** they get a link to choose a password, which works once, for seven days. Brevo sends it, and Firebase Authentication keeps the password. "Forgot password?" goes the same way. Without a Brevo key Firebase sends both emails itself.
- **First password:** the admin hands it over. The account can do nothing until the person replaces it.

"Forgot password?" gives the same answer for known and unknown addresses, so it cannot be used to find out who has an account. A password change or reset signs out every other device. Changing somebody's email ends the old connection and sends a new invitation.

The first real admin comes from the settings, never from the code. Either you make the account in the Firebase console and set `ADMIN_EMAIL` and `ADMIN_FIREBASE_UID`, so the password is only ever typed at Firebase. Or you set `ADMIN_EMAIL` and `ADMIN_PASSWORD`, and that password must be replaced at the first sign-in.

## Security

| Risk | What is done |
|---|---|
| Guessing passwords | Ten wrong tries close an address for fifteen minutes, counted in the database, so it holds on every server instance. Unknown addresses behave the same. Very common passwords are refused |
| Scripts at the sign-in page | Google reCAPTCHA v3, when its keys are set. If Google does not answer, people are let through and the limits above still hold |
| Stolen password | Two-step sign-in with an authenticator app (RFC 6238) or a code by email (ten minutes, five tries). Codes and recovery codes work once. The secret is stored encrypted |
| Stolen session | The cookie is `httpOnly` and `SameSite` and lasts 12 hours, or 30 days with "Remember me". Signing out ends the session on the server too, so a copy of it is worth nothing. A new password ends all of them. Everyone sees their recent sign-ins |
| Website and API at different addresses | Only `WEB_ORIGIN` may call the API. Browsers block cookies there, so the session is a header, kept in the browser's storage. That is weaker than an `httpOnly` cookie if a script were ever injected; the strict content security policy is what guards against that. File links use a ticket for one file and one minute |
| Live updates | Each person's line has an address of 43 random characters. Listing them is refused, only the server's account can write, and signing out other devices changes the address |
| Requests from other sites | Refused by `SameSite` and by a second check of `Sec-Fetch-Site` |
| Reading other people's data | Role and ownership are checked on the server for every request. `tests/reach.test.js` reads the list of addresses from the app and tries each one: without a sign-in, as a student with other people's numbers, as a teacher of another course and as the head of another department |
| Keys | None in the code or its history. The AI key is set on Render or on the System page, where it is stored encrypted and only its last four characters are ever shown. The demo never gets it. Error logs leave it out |
| Overloading the server | Each person can send 900 requests a minute, 240 of them changes. Uploads are limited in size, number of fields and pages, a PDF gets 20 seconds, and very long lines in a pasted paper are cut |
| Public demo admin | Limited to demo people, see *Test accounts* |
| Injected SQL, scripts and formulas | Parameters in every query, React escaping with a strict content security policy, and escaped cells in CSV exports |

## Requirement checklist

- [x] Sign-in and role-based access for admin, instructor and student
- [x] Course, topic and material management (PDF, TXT, MD, notes, links)
- [x] AI questions by topic, difficulty or learning material
- [x] Instructor review, editing, approval and rejection
- [x] Timed MCQ tests with configurable duration and pass mark
- [x] Automatic grading and results
- [x] Student and instructor dashboards, topic analysis, recommendations
- [x] Search, filters, reports, CSV export and print view
- [x] All seven business rules, each with an automated test
- [x] Fictional demo data for every role
- [x] Responsive layout with a mobile tab bar
- [x] Public GitHub repository, deployed application and demonstration video: links at the top

## Beyond the brief

I looked at established learning platforms and took from each the idea that suits a college course, without copying their design.

| Idea | Seen in | In Marksense |
|---|---|---|
| Mastery levels | Khan Academy | Needs work, Familiar, Proficient, Mastered, read from the topic percentage |
| Study tutor | Khanmigo | "Ask about this material" answers only from that material and shows the sentence it rests on |
| Spaced review | Quizlet | Daily review: questions return after 1, 3, 7, 14 and 30 days, and at once after a mistake |
| Streak | Duolingo | Counts only days with a test, practice or new reading, never just opening the app |
| Calendar and deadlines | Canvas, Moodle | One calendar for all courses |
| Features told by role | OlivoSchool | The starting page explains what each role gets, without borrowed text |
| Class announcements | Google Classroom | Announcements for each course, with notifications |

More, by role:

| For | Features |
|---|---|
| Students | Doubts forum for each course, private notes on materials, listen to a note, comparison with the class average per topic, weekly goal, badges, certificates with a public check, report a faulty question |
| Instructors | Live view of a running test, extra minutes for one student, move the closing time, copy a test, balanced paper picked from the bank, questions written by hand, pasted as a whole paper or drafted by AI, question bank export, answers to doubts, list of reported questions |
| Admins | Invitations, import of class lists, sign-in reset, 25 to 100% extra time for a student, activity log, erasing personal data |
| Everyone | Two-step sign-in, recent sign-ins, change password, sign out other devices, calendar file for Google Calendar or Outlook, text size, dark mode, installable on a phone |

### How data is kept
The assignment asks for PostgreSQL, MySQL or MongoDB. All rules and queries of this app are PostgreSQL. Online, I keep the permanent copy of the data in Cloud Firestore, because it is free and survives a restart of the server:

1. When the server starts, it reads all documents (about 1,700 for the demo college) into PostgreSQL in its own memory.
2. All SQL runs there.
3. A trigger on each table notes which documents a change touches. The server saves them to Firestore before it answers, so a stop loses nothing.
4. Small rows that belong together, such as the answers of one paper, share a document. That keeps within the free number of reads.
5. During an update two servers run for a moment. The newer one signs a document that every save checks, so the older one can no longer write.

With `DATABASE_URL` instead of `FIRESTORE=on`, the same app runs on a normal PostgreSQL server. The tests run on both, and the Firestore part has its own test (`tests/firestore.test.js`).

### Emails
Sent with Brevo, in one plain layout. Fictional people never get any.

| When | Who |
|---|---|
| Sign-in code | every admin at every sign-in, and everyone who turned it on |
| Invitation, password link, password changed, new device, address changed, account switched off or on | the person, always |
| Added to a course or section; a new class to teach | the student; the instructor |
| Test announced, results out, marks changed, new written work, work marked, announcement | the students it is for, unless they turned course emails off |

### Changing marks
An instructor can change the marks of one paper, with a reason. The student's open page shows the new marks at once, next to the old ones and the reason. Averages follow. Topic percentages stay as the answers were graded.

### Error pages
Wrong address (404), a page for another role (403), a mistake in the page (500), no connection, an account that was switched off, and a password link that is too old each have a page that says what to do next.

### Live updates
Each open page listens to one line in Firebase Realtime Database. While its two keys are not set, the page listens to my own server instead (server-sent events), with the same notes. A message says only that something changed; the page then asks the normal API, so every access rule still applies and no mark travels through it. It is sent only to people of that course and section. When an admin changes a department, section, subject or person, every open page looks again, and somebody who was just given a course is told by name. Without Firebase the server sends the same messages itself (`GET /api/live`, server-sent events), and where neither is possible pages look again every 20 seconds.

The Realtime Database holds only the last note for each person, which the next one overwrites. The data itself is in Firestore.

### Fair tests
The server records leaving the page or full screen, copying, pasting, printing and a second browser, and compares wrong answers between papers. Students are told before they start and in the privacy notice. These are **signs, not proof**: nothing is decided automatically. An instructor marks a paper as fine or cancels it with a reason, and can take that back. A camera, screen recording or a lockdown browser is not used, so a second phone goes unnoticed.

### Course progress and streaks
Progress is one percentage: how far each material was read, and each test that has opened, all with the same weight. A streak is the number of days in a row with a test handed in, a practice question answered or a new material opened. Admins and instructors see both under *Reports → Students*.

Averages are shown to students only for released tests with at least five classmates, so nobody's marks can be worked out. Doubts are closed to a student who is sitting a test in that course.

Also: search across everything (Ctrl K), dark mode, source check for AI questions, answer-sheet navigation with keyboard shortcuts, saving that survives lost connections, negative marking, shuffled questions, AI study plans, question analysis, a count of how often a student left the test page, and an activity log.

### Classroom tools

| Tool | What it does |
|---|---|
| Departments and sections | A college has departments (CSE Data Science, AI and ML, IT, ...), and every department has four years with the same five sections: Alpha, Beta, Gamma, Delta and Sigma. A new department gets them at once; more can be added, renamed or deleted. One main admin sees everything; a head of department manages only their own. Admins can teach as well: an instructor who becomes the head keeps their classes. |
| Students of a section | The page of a department shows one year at a time. Open a section to see its students, add one, choose some from the department, or upload a CSV file. The file needs only name, email and roll_no: it is checked first, every wrong row is named, and everybody in it goes into that section and no other. The list can be downloaded again as CSV |
| Subjects by year | Each subject belongs to a year of its department. One board shows who teaches it to every section, with the classes of each instructor and a button that fills empty places. Subjects can come from a CSV file, and the students of a year are listed section by section |
| Transfers | A student moves to another year or section, a teacher to another department, with the reason kept. A person can also be deleted: their details go, marks stay without a name |
| Charts and reminders | Admins see the pass rate course by course, students their average semester by semester. What closes within two days is shown in Today and in the notifications |
| Timetable | Six days and seven hours for every section. An admin sets an hour; a teacher cannot be put in two rooms at once |
| Course feedback | Students rate a course from 1 to 5. Staff see the average and comments after three answers, without names |
| Progress report | Marks, attendance and topics below 50% of one student on a page that can be saved as a PDF |
| Reminder emails | One email a day before a deadline to those who have not done the work. It needs a Brevo key and runs while the server is awake |
| Who teaches what | An instructor is chosen for each subject **and** section, and sees only those students. Assessments, written work, polls and announcements go to one section, several or the whole course |
| Classes and attendance | A timetable with a register for each class. Everyone starts as present, so only the exceptions are marked |
| Setting an assessment | One window in four steps: for whom, questions, time and rules, check. The instructor or admin chooses the number of questions and the minutes freely (1 minute to a whole day). The main admin picks the branch, then the course and its sections; an instructor starts at their own courses. Every question is shown with its right answer before anything is set |
| Told at once | Students get a window on their open page when something new is set, and at their next visit if they were away. It never covers a running test and never holds an answer |
| Written work | Questions with their own marks and a marking guide only teachers see, written by hand or drafted by AI. Students answer each question or hand in a PDF (up to 4 MB), and the marks per question add up |
| Panel for questions | Beside the test: the question bank with filters, **Pick 10 for me**, writing by hand, the AI, and a paper that is pasted or photographed. The test stands next to it with marks, order and a view as the student will see it |
| Kinds of questions | One right answer, several (with part marks if the instructor wants), true or false, and a number with a margin. Code between backticks is shown as code |
| Rules of a test | A code that is only told in the room, other questions for each student from a larger pool, one question at a time without going back, a calculator, negative marks, full screen |
| Same work handed in | Every hand-in is compared with the others for that task: text, file and link. The instructor and the admins are told at once, and by email the first time. **To check** shows both side by side with the same passages marked. Nothing happens to a student until a person decides |
| Question papers | Paste a paper typed in Word: numbered questions, options A to D, and the answers after each question or as a key at the end. It is checked line by line before anything is saved |
| Polls | A quick question to the class, with the count updating live |
| Watch list | Students with a low average, low attendance or missed work, always with the reason |
| Person page | One page with a student's courses, tests, attendance, written work and study days |
| Admin | Changes for many people at once, a recycle bin, an activity log and a system page, where the main admin can also enter the key for the AI |
| Reports | By test, student, watch list, attendance, batch, topic, instructor and single result, each with a CSV download |

### Design
Dark green, near-white panels and one accent. Brick red is kept for what needs a look: a mark below 50%, a late paper, something deleted for good. The type is Host Grotesk, with Azeret Mono for codes, roll numbers and the clock. The look of the public pages was inspired by the "Keyvo" website concept on Dribbble; the words, drawings and data were made for this project. The interface was checked against the pattern list of [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).

### Sign-in codes by email

This is one of the features I added beyond the brief. After the password, Marksense can email a six digit code. It works for ten minutes and only once, with five tries. The picture shows a code the app sent to my own inbox, cut so that no address is visible.

<img src="docs/images/email-code.png" alt="An email from Marksense with a six digit sign-in code" width="55%">

## Privacy, consent and accessibility

| Topic | What is there |
|---|---|
| Policies | `/privacy`, `/terms` (including refunds: nothing is sold) and `/cookies` |
| Consent | An unticked box at the first sign-in. Without it the server opens no session (`userFor`, `/me/password`) |
| Cookies | One entry, needed for signing in. reCAPTCHA adds its own when it is switched on. No advertising or tracking |
| Rights over data | *Account and privacy*: download everything, ask for deletion, withdraw the request. An admin completes it |
| Embeds and images | None from other sites. Drawings were made for this project, icons are Lucide (ISC), the fonts are Host Grotesk and Azeret Mono (OFL) |
| Claims | No invented reviews, customers or numbers |
| Accessibility | Text contrast of at least 4.5:1 (3:1 for large text) measured in both themes, names on all buttons, labels on all fields, visible keyboard focus |

The policies are for this demonstration only. They are not legal advice.

## AI integration

1. The instructor picks one or several topics, the kinds of questions, the level, how many (any number up to 100 at a time), and what to write from: a material of the course, a manual from their computer (PDF or text), pasted text, or the topic name alone. Wishes in their own words are possible.
2. The server splits the paper into small parts and asks the model for them side by side. Each part appears on the page as soon as it is written, so nobody waits for the last question to read the first. From a long manual, each part gets only the pages that speak of its topic.
3. Each draft is checked. Incomplete drafts, repeated options and questions already in the bank are dropped, and the missing ones are asked for once more. The options are shuffled, because models prefer certain positions for the right answer.
4. The quoted sentence is searched for in the material. If it is not there, the instructor sees a red warning.
5. The model then solves every draft again without being told the key. If it gets another answer, or finds the wording unclear, the question carries a warning.
6. Drafts wait for review. In the test editor an approved draft goes straight into the test.

More help with a paper, always as a proposal that the instructor takes or leaves:

| Where | What the AI does |
|---|---|
| Beside an open question | Checks the answer, writes better wrong options, makes the question easier or harder, writes another like it, explains the answer, or follows a wish. For new wrong options the question and its right answer are kept by the server, whatever the model says |
| The whole paper | Solves every question without the key and marks those that need a look |
| Paste or photo | Reads a photo of a printed paper, or a text that is out of order, into the plain form of a question paper. The instructor corrects it as text before anything is added. Answers the paper did not give are named |
| After a test | Reads the counts of chosen options, without names, and says what the class misunderstood and which questions may be unclear |

The public demo has no AI key. It asks the main server (`server/relay.js`), which adds the key, accepts only the demo's own pass and allows it 200 requests a day.

For written work the model writes open questions with marks and a marking guide. They land in the form, where the instructor changes them before anything is saved.

If the AI service is down or over its free limit, a simple rule-based drafter builds questions from definitions in the notes. It is **not** AI, and the interface labels its drafts "offline drafter". Material text is passed to the model as data with an instruction to ignore commands inside it, and a person always reviews the outcome.

## Assumptions

- The assignment names three roles (admin, instructor, student) and not the place they work in. I designed it for a college: departments, four years, sections, and one instructor for each subject and section. The three roles and their rights stay as the assignment describes them. A head of department is an admin whose rights end at one department.
- Four years with the sections Alpha to Sigma are my choice, because Section 7 leaves the structure to the candidate. An email address and a roll number belong to one person in the whole college.
- I added the features beyond the mandatory list after that list was complete, as Section 7 allows.
- Database: the assignment lists PostgreSQL, MySQL and MongoDB, and DIGIT IT told me that Firebase may be used as well. I use both: Firestore keeps the data, and PostgreSQL runs every query and rule.
- One attempt per student and test, unless the instructor allows up to five or gives one student another. The best paper counts, in every average and report. Unanswered questions count as wrong.
- Negative marks reduce the test score, never below zero, but not the topic percentage.
- Instructors see scores immediately. Students see them after release.
- Questions are frozen once their test is published, so old results stay explainable.
- People are deactivated and courses archived, never deleted, to keep results.
- Colleges know who their students are, so there is no public registration and no Google button. Only an admin adds people and changes roles.
- Demo accounts have invented `.test` addresses and never receive email. My server checks their passwords itself (bcrypt).

## Known limitations

- A timed test has questions that a program can mark: one right answer, several, true or false, or a number. Longer answers belong to written work, which a person marks.
- The comparison of written work finds copied text, files and links within one task. Somebody who rewrites everything in their own words is not found, and a scanned page has no text to compare.
- The server holds all data in memory. That suits a college department, not a million rows, and only one server can run at a time.
- Firestore's free plan allows 50,000 reads and 20,000 writes a day. One start of the server takes about 1,700 reads.
- AI questions depend on Google's free limits for the key. When they are used up, simple drafts are built from the notes until the next day. The second solving finds many wrong keys, but not all, so a person still has to read every question.
- Files are limited to 4 MB and stored with the data. Scanned PDFs have no text for the AI to read.
- Leaving the test page is counted, not prevented. This is not a proctoring system.
- Because ten wrong tries close an address, somebody could keep a known address closed on purpose. Demo accounts are exempt.
- The limit on requests per network is kept in memory, so it applies per server instance.
- The built-in local database takes one program at a time. A second start stops with a message instead of damaging the data.
- Demo accounts are shared, so visitors at the same time see each other's changes. The demo admin cannot reach real people, but it still sees all courses and reports. For real classes, start with `SEED_DEMO=false`. `SEED_DEMO=remove` takes the sample college out of a database that is already in use and keeps real people and their work.
- The policies have not been reviewed by a lawyer, and people under 18 cannot be given real accounts, because parental permission cannot be verified.
- Brevo's free plan limits how many emails go out each day. New timetable entries, polls and materials are shown in the app only.
- The free server sleeps when nobody visits and needs up to a minute to start. The website does not wait for it: the starting page opens at once, and a signed-in person sees every menu page as it was last time, until the new numbers replace it. Only Assessments, which are live, show a loading box that counts down the expected seconds. Signing in and every change do wait. To make that possible the browser keeps a copy of the first page behind each menu entry until the person signs out, for a week at most, and lists of people for a day. Marks and answers of students are not kept. While somebody is using the website, it does not fall asleep.
- Emails can land in spam, because the free setup has no sending domain of its own.
- Deactivating or erasing somebody ends their access here, but their sign-in record in Firebase has to be deleted in the Firebase console.
- The sample test on the starting page is marked in the browser. The real tests never are.

## AI usage declaration

The assignment permits AI tools during development, and I used one.

- **During development:** I worked with an AI coding assistant. It wrote much of the code, the tests, the sample data and the documentation from my instructions. I decided what to build and how it should behave: the college structure, accounts that only an admin can create, Firebase for sign-in, data and live updates, who sees what, how tests are set, and the design. I used the running site as it grew, reported what did not work, such as missing password emails, a failing admin sign-in and slow question generation, and had it changed until it did.
- **In the application:** question drafts and changes, the second solving, papers read from photos, notes on results, study plans and answers about materials come from the configured AI model and are labelled with its name.
- **In the demonstration video:** the assistant wrote the words of the narration, recorded the screens and put the video together.

## Using this code

This repository is public so that it can be assessed. I have not given it a licence, so please ask before you use the code elsewhere. How to report a security problem is in [SECURITY.md](SECURITY.md), and how to propose a change in [CONTRIBUTING.md](CONTRIBUTING.md).
