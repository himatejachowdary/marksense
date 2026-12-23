# Putting Marksense online

| Part | Where | Address |
|---|---|---|
| Website | Firebase Hosting | https://marksense.web.app |
| API and PostgreSQL | Render, free plan | https://marksense-api.onrender.com |
| Sign-in and live updates | Firebase, project `rollbook-12232132` | |

## 1. Firebase
Already done in the project: email sign-in, the Realtime Database in Singapore, its rules, an account for the server, and `marksense.web.app` as an authorised domain. To publish the rules again after a change:

```
firebase deploy --only database
```

Firebase sends password emails only while no Brevo key is set.

## 2. API and database on Render
1. Push this folder to GitHub. `.env` is ignored by Git; check that it is not in the list of files.
2. At https://render.com choose **New → Blueprint** and pick the repository. `render.yaml` describes the server and the database.
3. Press **Deploy Blueprint**. Nothing has to be typed:

| Name | Where it comes from |
|---|---|
| `ADMIN_PASSWORD` | random, made by Render. As `admin@marksense.com` press **Forgot password** and choose your own through the emailed link |
| `BREVO_API_KEY`, `MAIL_FROM` | taken from the service `codesync-server` in the same workspace. Without that service, replace those lines in `render.yaml` by `sync: false` and Render asks for them. They come from https://app.brevo.com: a confirmed address under **Senders**, and a key under **SMTP & API**. Under **Security → Authorised IPs**, Render's changing addresses must not be blocked |

With Brevo set, every sign-in of an admin asks for a code. For `admin@marksense.com` it goes to the mailbox in `MAIL_FROM`. If emails ever fail and you are locked out, remove `BREVO_API_KEY` on Render: the code is then not asked for.

Tables and demo data are created at the first start.

**The free database ends 30 days after its creation.** To keep the app longer, make a free database at https://neon.tech and put its connection string into `DATABASE_URL` on Render, or choose a paid plan. A free server also sleeps after 15 minutes without visitors, and the next visitor waits about a minute. Open the site yourself shortly before a review.

## 3. Website on Firebase Hosting
The address of the API is built into the website. In PowerShell:

```
$env:VITE_API_URL="https://marksense-api.onrender.com"; npm run build; firebase deploy --only hosting; $env:VITE_API_URL=$null
```

Do this again after every change in `client/`. The server also serves the website at its own address, so https://marksense-api.onrender.com works by itself too.

## 4. Optional keys
Add them on Render under **Environment**. The app works without them.

| For | Names | Where from |
|---|---|---|
| Live updates through Firebase instead of the server itself | `FIREBASE_API_KEY`, `FIREBASE_SERVER_PASSWORD` | the lines in your local `.env` |
| Real AI questions | `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | https://console.groq.com (`https://api.groq.com/openai/v1`) or https://aistudio.google.com (`https://generativelanguage.googleapis.com/v1beta/openai`) |
| Check against scripts | `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET` | https://www.google.com/recaptcha/admin: type **v3**, domains `marksense.web.app`, `marksense-api.onrender.com` and `localhost` |
| Contact on the privacy page | `CONTACT_EMAIL` | an address you are happy to show publicly |

## 5. Check before submitting
- https://marksense-api.onrender.com/api/health shows `"ok":true` and the name of your AI model, not "not configured".
- The demo accounts work in a private window.
- Live updates: open a test as a student in one window. In the other, press **+5 min** in the instructor's live view. The clock changes within a second or two.
- Generate questions as instructor. The drafts name your model, not "offline drafter".
- As **your own** admin, add an instructor with an address of your own (the public demo admin cannot send emails) and "Email a link". The email arrives (look in spam), and you can sign in with the password you choose.
- Sign in with your `ADMIN_EMAIL`, after choosing its password through **Forgot password**. The code comes to the mailbox in `MAIL_FROM`.
- As instructor, open a released paper in the reports and press **Change marks**. The student's open page shows it without a refresh.
- The demo data is fresh. Streaks and open tests are dated from the day it was created. To renew it, put the database's external address in your local `.env` as `DATABASE_URL` and run `npm run db:reset -- --yes`. **This deletes everything in that database.**
- The repository is public and the README has your name, roll number and links.
