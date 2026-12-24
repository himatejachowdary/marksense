import { Link } from 'react-router-dom';
import { date, post, useLoad } from '../api.js';
import { useState } from 'react';
import { ConfirmButton, Field, Load, Title, useAction } from '../ui.jsx';
import { PasswordInput } from './Login.jsx';
import TwoStep from './TwoStep.jsx';

function Security({ u }) {
  const [run, busy] = useAction();
  const [error, setError] = useState('');
  if (u.shared)
    return (
      <section>
        <h2>Password and devices</h2>
        <p>
          This is a shared demo account, so its password stays the same for every visitor. On a normal account you
          change it here, and you can sign out all other devices.
        </p>
      </section>
    );
  const submit = async (e) => {
    e.preventDefault();
    const form = e.target,
      b = Object.fromEntries(new FormData(form));
    setError('');
    if (b.next !== b.again) return setError('The two new passwords are not the same.');
    if (
      await run(
        () => post('/me/password', { current: b.current, next: b.next }),
        'Password changed. Other devices are signed out.',
      )
    )
      form.reset();
  };
  return (
    <section>
      <h2>Password and devices</h2>
      <form onSubmit={submit}>
        <Field label="Current password">
          <PasswordInput name="current" autoComplete="current-password" />
        </Field>
        <Field label="New password" hint="At least 8 characters">
          <PasswordInput name="next" minLength={8} maxLength={72} autoComplete="new-password" />
        </Field>
        <Field label="New password again">
          <PasswordInput name="again" autoComplete="new-password" />
        </Field>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          Change password
        </button>
      </form>
      <p className="gap">Signed in somewhere you should not be?</p>
      <ConfirmButton
        title="Sign out everywhere else?"
        text="This device stays signed in. Every other one has to sign in again."
        yes="Sign out other devices"
        onYes={() => run(() => post('/me/sign-out-others'), 'Other devices are signed out')}
      >
        Sign out other devices
      </ConfirmButton>
    </section>
  );
}
function TextSize() {
  const [v, setV] = useState(localStorage.getItem('text-size') ?? '');
  return (
    <section>
      <h2>Text size</h2>
      <div className="seg" role="group" aria-label="Text size">
        {[
          ['', 'Normal'],
          ['112.5%', 'Large'],
          ['125%', 'Largest'],
        ].map(([k, l]) => (
          <button
            key={l}
            aria-pressed={v === k}
            onClick={() => {
              localStorage.setItem('text-size', k);
              document.documentElement.style.fontSize = k;
              setV(k);
            }}
          >
            {l}
          </button>
        ))}
      </div>
      <p className="muted">Kept on this device.</p>
    </section>
  );
}

export default function Account() {
  const s = useLoad('/me/account');
  const ask = (request) => async () => {
    await post('/me/deletion', { request });
    s.reload();
  };
  return (
    <>
      <Title>Account and privacy</Title>
      <Load state={s} what="your account">
        {(u) => (
          <div className="split even">
            <section>
              <h2>Your details</h2>
              <dl className="facts-list">
                <dt>Name</dt>
                <dd>{u.name}</dd>
                <dt>Email</dt>
                <dd>{u.email}</dd>
                <dt>Role</dt>
                <dd>{u.role}</dd>
                {u.roll_no && (
                  <>
                    <dt>Roll number</dt>
                    <dd>{u.roll_no}</dd>
                  </>
                )}
                <dt>Member since</dt>
                <dd>{date(u.created_at)}</dd>
                {u.consent_at && (
                  <>
                    <dt>Privacy notice accepted</dt>
                    <dd>{date(u.consent_at)}</dd>
                  </>
                )}
              </dl>
              <p className="muted">Something wrong here? Your admin can correct it.</p>
            </section>
            <section>
              <h2>Your data</h2>
              <p>Everything Marksense stores about you, in one file.</p>
              <p>
                <a className="btn" href="/api/me/export">
                  Download my data
                </a>
              </p>
              <h3 className="gap">Delete my data</h3>
              {u.shared ? (
                <p>A shared demo account cannot be deleted.</p>
              ) : u.deletion_requested_at ? (
                <>
                  <p>You asked for deletion on {date(u.deletion_requested_at)}. An admin will complete it.</p>
                  <button className="btn" onClick={ask(false)}>
                    Withdraw the request
                  </button>
                </>
              ) : (
                <>
                  <p>
                    This withdraws your consent. An admin removes your name, email, roll number, practice and study
                    plans. Test marks stay in class averages without your name.
                  </p>
                  <ConfirmButton
                    className="btn danger-text"
                    danger
                    title="Ask for your data to be deleted?"
                    text="Once an admin completes it, you lose access and it cannot be undone. Until then you can withdraw the request here."
                    yes="Send request"
                    onYes={ask(true)}
                  >
                    Request deletion
                  </ConfirmButton>
                </>
              )}
              <p className="gap">
                <Link to="/privacy">Read the privacy notice</Link>
              </p>
            </section>
            <Security u={u} />
            <TwoStep shared={u.shared} />
            <TextSize />
          </div>
        )}
      </Load>
    </>
  );
}
