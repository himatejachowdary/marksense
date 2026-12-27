# Security

## Reporting a problem

Please do not open a public issue for a security problem. Use **Security and quality → Report a vulnerability** in this repository. If that button is not there, open an issue that says only that you found something, without details, and I will arrange a private way to talk.

Helpful in a report: the page or address, the role you were signed in with, the steps, and what you could see or change that you should not.

Please test only on the sample college at https://marksense-demo.web.app. It has invented people and stores nothing. Do not try passwords or load tests on marksense.web.app.

## Supported version

Only the latest version on `main` is maintained. It is the one that runs online.

## What is in place

| Area | Where to look |
|---|---|
| Sign-in, sessions, sign-out on the server | `server/auth.js`, `server/routes/accounts.js` |
| Two-step sign-in, lockout after ten wrong tries | `server/twostep.js`, `server/signins.js` |
| Who may see a course, section or paper | `courseFor` in `server/http.js`, `sees_*` functions in `server/schema.js` |
| Every address tried as somebody who should not get in | `tests/reach.test.js` |
| Content security policy, limits on requests | `server/app.js`, `firebase.json` |
| Database rules | `firestore.rules`, `database.rules.json` |
| Code scanning on every push and once a week | `.github/workflows/codeql.yml` |
| Secret scanning with push protection, security fixes for dependencies | repository settings, `.github/dependabot.yml` |

The table *Security* in the [README](README.md#security) lists each risk and what is done about it. *Known limitations* lists what is not covered.

## Keys

No key belongs in this repository. `.env` is ignored by git, and `.env.example` holds no secret. Keys are set at the host, or on the System page, where they are stored encrypted.
