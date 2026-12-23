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

Under **Authentication → Templates → Password reset** you can change the text. The same email is used for invitations, so a neutral subject such as "Choose your Marksense password" fits both.

## 2. API and database on Render
1. Push this folder to GitHub. `.env` is ignored by Git; check that it is not in the list of files.
2. At https://render.com choose **New → Blueprint** and pick the repository. `render.yaml` describes the server and the database.
3. Render asks for four values. Copy them from your local `.env`:

| Name | Value |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your own admin. Sign in at once after the first start and replace the password: until then anybody who guesses it is the main admin |
| `FIREBASE_API_KEY`, `FIREBASE_SERVER_PASSWORD` | the lines in `.env` |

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
| Real AI questions | `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | https://console.groq.com (`https://api.groq.com/openai/v1`) or https://aistudio.google.com (`https://generativelanguage.googleapis.com/v1beta/openai`) |
| Sign-in codes by email | `BREVO_API_KEY`, `MAIL_FROM` | https://app.brevo.com: confirm a sender under **Senders**, then make a key under **SMTP & API**. In **Security → Authorised IPs**, Render's changing addresses must not be blocked |
| Check against scripts | `RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET` | https://www.google.com/recaptcha/admin: type **v3**, domains `marksense.web.app`, `marksense-api.onrender.com` and `localhost` |
| Contact on the privacy page | `CONTACT_EMAIL` | an address you are happy to show publicly |

## 5. Check before submitting
- https://marksense-api.onrender.com/api/health shows `"ok":true` and the name of your AI model, not "not configured".
- The demo accounts work in a private window.
- Live updates: open a test as a student in one window. In the other, press **+5 min** in the instructor's live view. The clock changes within a second or two.
- Generate questions as instructor. The drafts name your model, not "offline drafter".
- As **your own** admin, add an instructor with an address of your own (the public demo admin cannot send emails) and "Email a link". The email arrives (look in spam), and you can sign in with the password you choose.
- Sign in with your `ADMIN_EMAIL`, choose a new password, and switch on two-step sign-in under *Account and privacy*.
- The demo data is fresh. Streaks and open tests are dated from the day it was created. To renew it, put the database's external address in your local `.env` as `DATABASE_URL` and run `npm run db:reset -- --yes`. **This deletes everything in that database.**
- The repository is public and the README has your name, roll number and links.
