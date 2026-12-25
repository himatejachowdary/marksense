# Putting Marksense online

| Part | Where | Address |
|---|---|---|
| Website | Firebase Hosting | https://marksense.web.app |
| API | Render, free plan | https://marksense-api.onrender.com |
| Data, sign-in, live updates | Firebase, project `rollbook-12232132`: Firestore, Authentication, Realtime Database | |

## 1. Firebase
Already done in the project: email sign-in, Firestore and the Realtime Database in Singapore, their rules, and `marksense.web.app` as an authorised domain. To publish the rules again after a change:

```
firebase deploy --only firestore:rules,database
```

The server has its own Firebase account, `render@…`, which it makes at its first start. `firestore.rules` and `database.rules.json` name it by its id. In a new project: start the server once, copy the id from **Authentication → Users** into both files, and publish the rules. The server tries again by itself.

## 2. API on Render
1. Push this folder to GitHub. `.env` is ignored by Git; check that it is not in the list of files.
2. At https://render.com choose **New → Blueprint** and pick the repository. `render.yaml` describes the server.
3. Press **Deploy Blueprint**. Nothing has to be typed:

| Name | Where it comes from |
|---|---|
| `ADMIN_FIREBASE_UID` | the admin's account. Make it in the Firebase console under **Authentication → Users → Add user**, with `admin@marksense.com` and a password of your own, and copy its **User UID** into `render.yaml`. The id is no secret. Another id replaces the earlier password |
| `BREVO_API_KEY`, `MAIL_FROM` | taken from the service `codesync-server` in the same workspace. Without that service, replace those lines in `render.yaml` by `sync: false` and Render asks for them. They come from https://app.brevo.com: a confirmed address under **Senders**, and a key under **SMTP & API**. Under **Security → Authorised IPs**, Render's changing addresses must not be blocked |

With Brevo set, every sign-in of an admin asks for a code. For `admin@marksense.com` it goes to the mailbox in `MAIL_FROM`. If emails ever fail and you are locked out, remove `BREVO_API_KEY` on Render: the code is then not asked for.

Tables are created at the first start. `SEED_DEMO` in `render.yaml` is `remove`: the online college holds real people only. Without that line, an empty database gets the sample college.

A free server sleeps after 15 minutes without visitors and needs about a minute to start. Pages open meanwhile, but signing in waits for it. Assessments count down while they load. Open the site yourself shortly before a review.

## 3. Website on Firebase Hosting
The address of the API is built into the website. In PowerShell:

```
$env:VITE_API_URL="https://marksense-api.onrender.com"; npm run build; firebase deploy --only hosting; $env:VITE_API_URL=$null
```

Do this again after every change in `client/`. The server also serves the website at its own address, so https://marksense-api.onrender.com works by itself too.

## The demo behind "Try demo"
`render.yaml` also starts `marksense-demo` with `DEMO=on`: the sample college in memory, without Firestore, Brevo or any real person. It is prepared during the build, and at every start its dates are moved to today. `firebase.json` publishes the same website a second time as `marksense-demo.web.app`, and there the website talks to the demo server. Both addresses stand at the top of `client/src/api.js`. The second website has to be made once:

```
firebase hosting:sites:create marksense-demo
```

The demo gets its AI from the main server. Render makes up the pass between them (`RELAY_PASS`), so you enter the AI key once, for the main server only.

Both servers share the free hours of one Render workspace. They count only while awake.

## 4. Optional keys
Add them on Render under **Environment**. The app works without them.

| For | Names | Where from |
|---|---|---|
| Real AI questions | `GEMINI_API_KEY`, or without Render: sign in as the main admin, open **System** and enter the key there | https://aistudio.google.com, **Get API key**. For another provider, such as https://console.groq.com, set `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` instead |
| Check against scripts | `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET` | https://www.google.com/recaptcha/admin: type **v3**, domains `marksense.web.app`, `marksense-api.onrender.com` and `localhost` |
| Contact on the privacy page | `CONTACT_EMAIL` | an address you are happy to show publicly |

## 5. Check before submitting
- https://marksense-api.onrender.com/api/health shows `"ok":true` and the name of your AI model, not "not configured". The same is true for https://marksense-demo.onrender.com/api/health.
- **Try demo** opens every role in a private window.
- Live updates: open a test as a student in one window. In the other, press **+5 min** in the instructor's live view. The clock changes within a second or two.
- Generate questions as instructor, also in the demo. The first ones appear after a few seconds. The drafts name your model, not "offline drafter".
- As **your own** admin, add an instructor with an address of your own (the public demo admin cannot send emails) and "Email a link". The email arrives (look in spam), and you can sign in with the password you choose.
- Sign in with your `ADMIN_EMAIL` and the password you gave it in the Firebase console. The code comes to the mailbox in `MAIL_FROM`.
- As instructor, open a released paper in the reports and press **Change marks**. The student's open page shows it without a refresh.
- The repository is public and the README has your name, roll number and links.
