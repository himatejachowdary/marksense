import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Eye, EyeOff, LockKeyhole, User } from 'lucide-react';
import { api, post } from '../api.js';
import { Field, Waking } from '../ui.jsx';
import { Logo } from '../session.jsx';
import { LegalLinks } from './Legal.jsx';
import { ReadingCorner } from '../art.jsx';

const Consent = () => <label className="check consent"><input type="checkbox" name="consent" required /><span>I am 18 or older, and I agree to the <Link to="/privacy" target="_blank">privacy notice</Link> and the <Link to="/terms" target="_blank">terms</Link>.</span></label>;
export function PasswordInput(props) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const look = (e) => setCaps(Boolean(e.getModifierState?.('CapsLock')));
  return <><span className="pass-in"><input type={show ? 'text' : 'password'} required onKeyUp={look} onBlur={() => setCaps(false)} {...props} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={19} /> : <Eye size={19} />}</button></span>{caps && <span className="hint" role="status">Caps Lock is on.</span>}</>;
}

/** The frame of every page before the app: the form in a card on the left, a drawing on the right. */
function AuthPage({ title, intro, children, corner }) {
  useEffect(() => { document.title = `${title} · Marksense`; }, [title]);
  return <main className="auth"><div className="auth-in"><p className="auth-corner"><Link to="/" aria-label="Marksense home"><Logo /></Link>{corner ?? <Link to="/"><ArrowLeft size={16} aria-hidden="true" /> Website</Link>}</p>
    <div className="auth-row"><section className="auth-form"><h1>{title}</h1>{intro && <p className="auth-intro">{intro}</p>}{children}</section><ReadingCorner /></div>
    <div className="auth-foot"><p>No advertising and no tracking.</p><LegalLinks /></div></div></main>;
}
const Problem = ({ children }) => (children ? <p className="auth-error" role="alert">{children}</p> : null);
const Submit = ({ busy, children }) => <><button className="btn primary auth-go" disabled={busy}>{busy ? 'One moment…' : children}</button>{busy && <p className="auth-note"><Waking /></p>}</>;

/** Google reCAPTCHA v3: no puzzle, it only gives a score. Loaded on these pages alone, and only if the server uses it. */
let captcha = null;
function loadCaptcha(key) {
  captcha ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(key)}`; s.onload = () => window.grecaptcha.ready(() => ok((action) => window.grecaptcha.execute(key, { action }))); s.onerror = () => { captcha = null; no(new Error()); }; document.head.append(s); });
  return captcha;
}
const useConfig = () => { const [c, set] = useState({ email: true }); useEffect(() => { api('/auth/config').then((x) => { set(x); if (x.captcha) loadCaptcha(x.captcha).catch(() => {}); }, () => {}); }, []); return c; };
const proof = async (c, action) => (c.captcha ? { captcha: await loadCaptcha(c.captcha).then((go) => go(action)).catch(() => undefined) } : {});
const CaptchaNote = ({ on }) => (on ? <p className="captcha-note">Protected by reCAPTCHA. Google’s <a href="https://policies.google.com/privacy">privacy policy</a> and <a href="https://policies.google.com/terms">terms</a> apply.</p> : null);

const STEPS = {
  in: { title: 'Login' },
  consent: { title: 'Before you start', intro: 'Marksense stores your answers and scores, to show your progress to you and your instructors.' },
  code: { title: 'Enter your code', intro: 'Open your authenticator app and type the six digits for Marksense.' },
};
const EmailInput = (props) => <span className="icon-in"><User size={18} aria-hidden="true" /><input type="email" required aria-label="Email" placeholder="Email" autoComplete="username" {...props} /></span>;
export default function Login({ onLogin }) {
  const [step, setStep] = useState('in');
  const { state } = useLocation();
  const [f, setF] = useState({ code: '', email: state?.email ?? '', password: '', remember: false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const config = useConfig();
  const [sent, setSent] = useState(null); // where the code went, when it goes by email
  const go = (s) => { setStep(s); setError(''); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e, again) => {
    e.preventDefault(); setBusy(true); setError('');
    try { return onLogin(await post('/auth/login', { email: f.email, password: f.password, remember: f.remember, consent: step === 'consent', ...(step === 'code' && !again && { code: f.code }), ...await proof(config, 'login') })); }
    catch (x) { if (x.need === 'code' && x.status === 428) setSent(/sent/.test(x.message) ? x.message : null); if (x.need && x.need !== step) go(x.need); if (x.status !== 428) setError(x.message); }
    setBusy(false);
  };
  return <AuthPage {...STEPS[step]} {...(step === 'code' && sent && { intro: sent })}><form onSubmit={submit}>
    {step === 'in' && <><div className="field"><EmailInput autoFocus value={f.email} onChange={set('email')} /></div>
      <div className="field"><span className="icon-in"><LockKeyhole size={18} aria-hidden="true" /><PasswordInput aria-label="Password" placeholder="Password" autoComplete="current-password" value={f.password} onChange={set('password')} /></span></div>
      <div className="auth-opts"><label className="check" title="For 30 days, on this device"><input type="checkbox" checked={f.remember} onChange={(e) => setF({ ...f, remember: e.target.checked })} />Remember me</label>{config.email && <Link to="/forgot-password" state={{ email: f.email }}>Forgot password?</Link>}</div></>}
    {step === 'consent' && <Consent />}
    {step === 'code' && <Field label="Code" hint={`${sent ? 'No email?' : 'No phone?'} Use one of your recovery codes.`}><input className="code-in" autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={20} value={f.code} onChange={set('code')} /></Field>}
    <Problem>{error}</Problem>
    <Submit busy={busy}>{{ in: 'Login', consent: 'Agree and continue', code: 'Confirm' }[step]}</Submit></form>
    {step === 'code' && sent && <p className="auth-note"><button type="button" className="link-btn" disabled={busy} onClick={(e) => submit(e, true)}>Send a new code</button></p>}
    {step === 'in' ? <><p className="auth-note">No account yet? Your college admin adds you.</p><CaptchaNote on={config.captcha} /></>
      : <p className="auth-note"><button type="button" className="link-btn" onClick={() => { go('in'); setF({ ...f, code: '' }); }}>Use a different account</button></p>}
  </AuthPage>;
}

export function ForgotPassword() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState(state?.email ?? ''), config = useConfig();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await post('/auth/forgot', { email, ...await proof(config, 'forgot') }); setSent(true); } catch (x) { setError(x.message); }
    setBusy(false);
  };
  const back = () => navigate('/login', { state: { email } });
  if (sent) return <AuthPage title="Check your email" intro={<>If <b>{email}</b> has an account, a link to choose a new password will arrive in a few minutes.</>}>
    <button className="btn primary auth-go" onClick={back}>Back to sign in</button><p className="auth-note">Nothing there? Look in spam, or <button type="button" className="link-btn" onClick={() => setSent(false)}>send it again</button>. If your admin gave you a password by hand, ask them to reset it.</p></AuthPage>;
  return <AuthPage title="Reset your password" intro="Enter your email address, and we will send you a link to choose a new one."><form onSubmit={submit}>
    <div className="field"><EmailInput autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div><Problem>{error}</Problem><Submit busy={busy}>Send the link</Submit></form>
    <p className="auth-note"><button type="button" className="link-btn" onClick={back}>Back to sign in</button></p></AuthPage>;
}

/** Shown instead of the app while a password set by an admin is still in use. */
export function FirstPassword({ user, onDone, onLogout }) {
  const [p, setP] = useState({ current: '', next: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setP({ ...p, [k]: e.target.value });
  const rules = [['8 characters or more', p.next.length >= 8], ['Different from the first password', p.next !== '' && p.next !== p.current], ['Typed the same twice', p.next !== '' && p.next === p.again]];
  const submit = async (e) => {
    e.preventDefault(); setError('');
    const missing = rules.find(([, ok]) => !ok);
    if (missing) return setError(`Your new password is not ready yet. Still missing: ${missing[0].toLowerCase()}.`);
    setBusy(true);
    try { await post('/me/password', { current: p.current, next: p.next, consent: e.target.consent.checked }); await onDone(); }
    catch (x) { setError(x.message); setBusy(false); }
  };
  return <AuthPage title="Choose your own password" intro="Your admin gave you a first password. Replace it now, so only you know it." corner={<button type="button" className="link-btn" onClick={onLogout}>Sign out</button>}>
    <form onSubmit={submit}><Field label="Password from your admin"><PasswordInput autoComplete="current-password" value={p.current} onChange={set('current')} /></Field>
      <Field label="New password"><PasswordInput maxLength={72} autoComplete="new-password" value={p.next} onChange={set('next')} /></Field><Field label="New password again"><PasswordInput maxLength={72} autoComplete="new-password" value={p.again} onChange={set('again')} /></Field>
      <ul className="pass-rules">{rules.map(([t, ok]) => <li key={t} className={ok ? 'ok' : ''}><span className="tick" aria-hidden="true">{ok && <Check size={13} strokeWidth={3} />}</span>{t}<span className="sr">{ok ? ': done' : ': not yet'}</span></li>)}</ul>
      <Consent /><Problem>{error}</Problem><Submit busy={busy}>Save and continue</Submit></form></AuthPage>;
}
