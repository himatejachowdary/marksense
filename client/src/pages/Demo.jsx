import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { demoSite, mainSite, post } from '../api.js';
import { Waking } from '../ui.jsx';
import { AuthPage, Problem } from './Login.jsx';

// Fictional people of the sample college. Their password is public on purpose, and these accounts exist nowhere else.
const PASSWORD = 'Marksense#2026';
const ROLES = [
  ['admin', 'Main admin', 'The whole college and its reports'],
  ['hod.ds', 'Head of department', 'Only CSE Data Science'],
  ['instructor', 'Instructor', 'Questions, assessments and marks'],
  ['student', 'Student', 'Sit a test, see what to study next'],
];

/** Behind "Try demo" on the starting page: choose a role and you are in. */
export default function Demo({ onLogin }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const open = async (name) => {
    setBusy(name);
    setError('');
    try {
      const u = await post(
        '/auth/login',
        { email: `${name}@marksense.test`, password: PASSWORD, remember: false },
        { twice: true },
      );
      window.history.replaceState(null, '', '/');
      return onLogin(u);
    } catch (x) {
      setError(x.message);
    }
    setBusy(null);
  };
  return (
    <AuthPage
      title="Try the demo"
      intro="A sample college with made-up people and results. Who do you want to be?"
      corner={
        demoSite ? (
          <a href={mainSite}>
            <ArrowLeft size={16} aria-hidden="true" /> Website
          </a>
        ) : undefined
      }
    >
      <ul className="demo-roles">
        {ROLES.map(([name, role, what]) => (
          <li key={name}>
            <button type="button" disabled={Boolean(busy)} aria-busy={busy === name} onClick={() => open(name)}>
              <span>
                <b>{role}</b>
                <small>{busy === name ? 'Opening…' : what}</small>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {busy && (
        <p className="auth-note">
          <Waking />
        </p>
      )}
      <Problem>{error}</Problem>
      <details className="demo-keys">
        <summary>Emails and password</summary>
        <dl>
          {ROLES.map(([name, role]) => (
            <div key={name}>
              <dt>{role}</dt>
              <dd>{name}@marksense.test</dd>
            </div>
          ))}
          <div>
            <dt>Password for all</dt>
            <dd>{PASSWORD}</dd>
          </div>
        </dl>
        <p>
          To type them yourself, use the <Link to="/login">login page</Link> of this demo.
        </p>
      </details>
      <p className="auth-note">Try anything you like. The demo starts afresh after a quiet while.</p>
    </AuthPage>
  );
}
