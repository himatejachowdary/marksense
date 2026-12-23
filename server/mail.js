// Emails that carry a sign-in code. They go out through Brevo's web API: free hosts such as Render block the usual mail ports.
// Invitations and password links are sent by Firebase (see firebase.js).
export const mailReady = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
const url = () => (process.env.NODE_ENV !== 'production' && process.env.BREVO_TEST_URL) || 'https://api.brevo.com/v3/smtp/email';

export async function sendMail({ to, subject, text }) {
  const res = await fetch(url(), {
    method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'Marksense', email: process.env.MAIL_FROM }, to: [{ email: to }], subject, textContent: text }),
  });
  if (!res.ok) throw new Error(`Brevo answered ${res.status}`);
}
