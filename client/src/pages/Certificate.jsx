import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { date, useLoad } from '../api.js';
import { Logo } from '../session.jsx';

export function CodeForm() {
  const go = useNavigate();
  const [v, setV] = useState('');
  return (
    <form
      className="inline code-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) go(`/verify/${encodeURIComponent(v.trim().toUpperCase())}`);
      }}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        aria-label="Certificate code"
        placeholder="XXXX-XXXX-XXXX-XXXX"
        maxLength={40}
        autoComplete="off"
      />
      <button className="btn primary">Check</button>
    </form>
  );
}
export default function Verify({ framed }) {
  const { code } = useParams();
  useEffect(() => {
    document.title = 'Certificate · Marksense';
  }, []);
  const inner = code ? (
    <Check key={code} code={code} />
  ) : (
    <div className="legal">
      <h1>Check a certificate</h1>
      <p>Enter the code printed at the bottom of a Marksense certificate.</p>
      <CodeForm />
    </div>
  );
  return framed ? (
    inner
  ) : (
    <div className="legal-page">
      <header className="no-print">
        <Link to="/" aria-label="Marksense home">
          <Logo />
        </Link>
        <Link className="btn" to="/login">
          Sign in
        </Link>
      </header>
      <main>{inner}</main>
    </div>
  );
}
function Check({ code }) {
  const { data: c, error } = useLoad(`/verify/${encodeURIComponent(code)}`);
  if (error)
    return (
      <div className="legal">
        <h1>{error.status === 404 ? 'No such certificate' : 'Could not check it'}</h1>
        <p>
          {error.status === 404 ? (
            <>
              No certificate has the code <b>{code}</b>. Compare it with the paper and try again.
            </>
          ) : (
            error.message
          )}
        </p>
        <CodeForm />
      </div>
    );
  if (!c) return <p className="loading">Checking…</p>;
  return (
    <>
      <p className="valid no-print">
        <b>✓ This certificate is genuine.</b> It was issued on {date(c.created_at)}.{' '}
        <button className="btn small" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </p>
      <article className="certificate">
        <Logo />
        <p>This is to certify that</p>
        <h1>{c.name}</h1>
        <p>passed the test</p>
        <h2>{c.title}</h2>
        <p>
          in {c.course} ({c.course_code}) on {date(c.submitted_at)}, with a score of <b>{c.pct}%</b>.
        </p>
        <footer>
          <div>
            <b>{c.instructor ?? 'Course office'}</b>
            <small>Instructor</small>
          </div>
          <div className="stamp ok">Passed</div>
          <div>
            <b>{c.code}</b>
            <small>Check it at {window.location.host}/verify</small>
          </div>
        </footer>
        <p className="muted">Issued by a demonstration system. Not an official academic record.</p>
      </article>
    </>
  );
}
