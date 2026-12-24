# Submission

**To:** info@digitit.tech
**Subject:** Internship Assessment Submission – FULL NAME – ROLL NUMBER
**Deadline:** Sunday, 27 December 2026, 11:59 PM IST
**Before sending:** open https://marksense.web.app in a private window, choose **Try demo** and look in as every role.

> Dear DIGIT IT team,
>
> Please find my submission for the Student Learning and Performance Analytics Platform.
>
> Full name:
> Roll number:
> GitHub repository:
> Deployed application: https://marksense.web.app
> Demonstration video:
>
> To look around: choose "Try demo" on the starting page, then a role.
> The same accounts by hand, at https://marksense-demo.web.app/login (password for all: Marksense#2026)
> Main admin: admin@marksense.test
> Department admin: hod.ds@marksense.test
> Instructor: instructor@marksense.test
> Student: student@marksense.test
>
> The README contains the requirement checklist, AI usage declaration and known limitations.
>
> Regards,

# Video plan (12 to 14 minutes, limit 15)

| Time | Show | Say |
|---|---|---|
| 0:00 | Starting page: sit the sample test, refresh in the middle | Your name, roll number, and the problem: marks alone do not tell a student what to do next |
| 0:45 | Student: start a test, **refresh**, submit | The clock continues, answers are kept, results stay hidden |
| 3:00 | Student: recommendations, daily review, ask about a note | Every topic below 50% gets a next step, and answers show their source |
| 4:30 | Instructor: generate from notes, let the AI solve them again, fix the flagged question, approve | How the source check and the second solving work, and why a person decides |
| 6:30 | Build a test for section Alpha in the question panel and publish it, **To check** with two equal hand-ins, results, release, then Reports: Watch list | Only Alpha gets the test, the question analysis, and why the list gives reasons |
| 7:30 | Two windows: live view, **+5 min** while a student writes | The deadline is on the server, so the student's page only follows it |
| 8:00 | Head of department: choose who teaches a subject in section Alpha, then sign in as that person | One teacher, one subject, one section: nobody sees more than they need |
| 8:45 | Architecture drawing in the README | What Firestore keeps, why the queries run in PostgreSQL in memory, and what happens when the server stops |
| 9:45 | `server/schema.js` | The unique constraint, the trigger, the `topic_scores` view |
| 11:00 | `server/grading.js` `finalize()` | Why there is a lock, and what a second click does |
| 12:00 | `server/drafts.js` `parseDrafts()` and `solveQuestions()` | Never trusting the model's reply |
| 13:00 | Run `npm test` | One test for each rule |

# Questions to be ready for

1. Why is the timer safe if a student changes the clock on their laptop? *(`attempts.deadline_at`)*
2. What happens if two submit requests arrive at the same moment? *(`for update` in `finalize`)*
3. Where exactly are the correct answers kept from the student? *(the select in `GET /attempts/:id`)*
4. Somebody registers an instructor's email with Firebase before the instructor does. What happens? *(`userFor` in `server/firebase.js`: the address is not confirmed, so 403)*
5. How is a topic percentage calculated? *(the view `topic_scores`)*
6. Why does "Forgot password?" not say whether the address exists? *(`/auth/forgot` in `accounts.js`)*
7. Can extra minutes ever go past the closing time? *(`least(...)` in `teach.js`; if they could, released answers could leak)*
8. Why does the class comparison need five classmates? *(`/me/growth` in `community.js`)*
9. The demo admin's password is public. What stops a visitor from taking over the real admin? *(`reachable` and `demoLimits` in `accounts.js`)*
10. Why does a two-step code not work twice? *(`totp_step` in `secondStep`; the update itself checks it, so two requests at once cannot both win)*
11. How would you add another kind of question? *(`server/answers.js` says what is right, zod's `QuestionIn` what is allowed, `client/src/answer.jsx` how it looks)*
12. Two students hand in the same text. How is it found, and why does nothing happen by itself? *(`server/likeness.js`: runs of three words, without those from the task. It can have an innocent reason)*
13. Why do the first AI questions appear after a few seconds, also for a paper of fifty? *(`share` and `generateQuestions` in `server/drafts.js`: small parts side by side, sent line by line)*
14. The demo is public. Can a visitor get at the AI key? *(No. `server/relay.js`: the demo knows only a pass, and the limit for a day is on the main server)*
15. How do you know that no address of the API was forgotten? *(`tests/reach.test.js` reads them from the app itself)*
