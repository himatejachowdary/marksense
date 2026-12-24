import { useState } from 'react';
import { encode } from 'uqr';
import { dateTime, plural, post, useLoad } from '../api.js';
import { useUser } from '../session.jsx';
import { Field, Load, Modal, useAction } from '../ui.jsx';

function Qr({ text }) {
  const { data, size } = encode(text, { border: 2 });
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code for your authenticator app"
    >
      <rect width={size} height={size} fill="#fff" />
      <path
        fill="#0f1115"
        d={data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')}
      />
    </svg>
  );
}
const CodeInput = (p) => (
  <input
    name="code"
    inputMode="numeric"
    autoComplete="one-time-code"
    required
    maxLength={20}
    className="code-in"
    {...p}
  />
);

export default function TwoStep({ shared }) {
  const user = useUser();
  const s = useLoad('/me/security');
  const [step, setStep] = useState(null); // null | {secret, uri} | {codes} | 'off'
  const [run, busy] = useAction();
  const close = () => {
    setStep(null);
    s.reload();
  };
  const confirm = async (e) => {
    e.preventDefault();
    const r = await run(() => post('/me/two-step/confirm', { code: e.target.code.value }));
    if (r) setStep(r);
  };
  const off = async (e) => {
    e.preventDefault();
    if (await run(() => post('/me/two-step/off', { code: e.target.code.value }), 'Two-step sign-in is off')) close();
  };
  const byMail = async (e) => {
    e.preventDefault();
    const r = await run(() => post('/me/two-step/email', { email: e.target.email.value }));
    if (r) setStep(r);
  };
  const mailed = async (e) => {
    e.preventDefault();
    const r = await run(() => post('/me/two-step/email/confirm', { code: e.target.code.value }));
    if (r) setStep(r);
  };
  if (shared) return null;
  const mail = async (e) => {
    await run(() => post('/me/mail', { on: e.target.checked }), 'Saved');
    s.reload();
  };
  return (
    <>
      <section>
        <h2>Two-step sign-in</h2>
        <Load state={s} what="your sign-in settings">
          {(d) =>
            d.totp_on || d.mail_on ? (
              <>
                <p>
                  <span className="pass">On.</span>{' '}
                  {d.mail_on
                    ? `After your password you enter a code that we send to ${d.code_email}.`
                    : 'After your password you enter a code from your phone.'}
                </p>
                <p className="muted">{plural(d.codes_left, 'recovery code')} left.</p>
                <button
                  className="btn"
                  onClick={async () => {
                    if (!d.mail_on || (await run(() => post('/me/two-step/send'), 'We sent you a code')))
                      setStep('off');
                  }}
                >
                  Turn off
                </button>
              </>
            ) : (
              <>
                {d.by_rule ? (
                  <p>
                    <span className="pass">On.</span> Admins confirm every sign-in with a code. Yours goes to{' '}
                    {d.mailbox}. You can use another address or an app instead.
                  </p>
                ) : (
                  <p>
                    With this on, a stolen password is not enough: signing in also needs a code from your phone
                    {d.can_mail && ' or your email'}.
                  </p>
                )}
                <div className="actions">
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={async () => {
                      const r = await run(() => post('/me/two-step/start'));
                      if (r) setStep(r);
                    }}
                  >
                    Use an app
                  </button>
                  {d.can_mail && (
                    <button className="btn" onClick={() => setStep('email')}>
                      Use email
                    </button>
                  )}
                </div>
              </>
            )
          }
        </Load>
      </section>
      <section>
        <h2>Recent sign-ins</h2>
        <Load state={s} what="your sign-ins">
          {(d) => (
            <>
              <ul className="list tight">
                {d.sign_ins.map((x, i) => (
                  <li key={i}>
                    <div>
                      <b>{x.device}</b>
                      <small>{dateTime(x.at)}</small>
                    </div>
                    {x.ok ? (
                      <span className="muted">Signed in</span>
                    ) : (
                      <span className="fail">Wrong password or code</span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="hint">
                Something you do not recognise? Change your password. That signs out every other device.
              </p>
            </>
          )}
        </Load>
      </section>
      <Load state={s} what="your email settings">
        {(d) =>
          d.can_mail && (
            <section>
              <h2>Emails</h2>
              {d.mailbox ? (
                <>
                  <p>They go to {d.mailbox}.</p>
                  <label className="check">
                    <input type="checkbox" checked={!d.mail_off} disabled={busy} onChange={mail} />
                    Email me about my courses: new classes, assessments, results, written work and announcements
                  </label>
                  <p className="hint">Emails about your password and sign-in are always sent.</p>
                </>
              ) : (
                <p>There is no mailbox for this account.</p>
              )}
            </section>
          )
        }
      </Load>
      {step?.secret && (
        <Modal title="Set up two-step sign-in" onClose={close}>
          <form onSubmit={confirm}>
            <p>Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or Aegis.</p>
            <Qr text={step.uri} />
            <details>
              <summary>I cannot scan it</summary>
              <p>
                Type this key into the app: <code className="wrap">{step.secret.match(/.{4}/g).join(' ')}</code>
              </p>
            </details>
            <Field label="Code from the app" hint="Six digits, new every 30 seconds">
              <CodeInput />
            </Field>
            <div className="form-foot">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Turn on
              </button>
            </div>
          </form>
        </Modal>
      )}
      {step === 'email' && (
        <Modal title="Codes by email" onClose={close}>
          <form onSubmit={byMail}>
            <p>We send a code there now, to see that it arrives.</p>
            <Field label="Email">
              <input name="email" type="email" required defaultValue={user.role === 'admin' ? '' : user.email} />
            </Field>
            <div className="form-foot">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Send the code
              </button>
            </div>
          </form>
        </Modal>
      )}
      {step?.sent && (
        <Modal title="Enter the code" onClose={close}>
          <form onSubmit={mailed}>
            <p>We sent six digits to {step.sent}. Look in the spam folder too.</p>
            <Field label="Code">
              <CodeInput autoFocus />
            </Field>
            <div className="form-foot">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Turn on
              </button>
            </div>
          </form>
        </Modal>
      )}
      {step?.codes && (
        <Modal title="Keep these recovery codes" onClose={close}>
          <p>If you cannot get a code, each of these signs you in once. They are shown only now.</p>
          <ul className="codes">
            {step.codes.map((c) => (
              <li key={c}>
                <code>{c}</code>
              </li>
            ))}
          </ul>
          <div className="form-foot">
            <button
              className="btn"
              onClick={() => run(() => navigator.clipboard.writeText(step.codes.join('\n')), 'Copied')}
            >
              Copy
            </button>
            <button className="btn primary" onClick={close}>
              I have saved them
            </button>
          </div>
        </Modal>
      )}
      {step === 'off' && (
        <Modal title="Turn off two-step sign-in" onClose={close}>
          <form onSubmit={off}>
            <Field label="Code" hint="From the app or the email, or a recovery code">
              <CodeInput />
            </Field>
            <div className="form-foot">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn danger" disabled={busy}>
                Turn off
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
