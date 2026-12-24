import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck, ChartNoAxesColumn, Check, Eye, FileText, Sparkles } from 'lucide-react';
import { api, demoHere, demoUrl, LETTERS, wakeDemo } from '../api.js';
import { Logo } from '../session.jsx';
import { AUTHOR } from '../site.js';
import ClassLines from '../lines.jsx';
import { CodeForm } from './Certificate.jsx';

/** A sample college to walk through, without an account. It opens on a page where you choose a role. */
const TryDemo = ({ children = 'Try demo', ...p }) =>
  demoHere ? (
    <Link to={demoUrl} {...p}>
      {children}
    </Link>
  ) : (
    <a href={demoUrl} {...p}>
      {children}
    </a>
  );

export default function Landing() {
  const [contact, setContact] = useState(null);
  useEffect(() => {
    wakeDemo();
    document.title = 'Marksense: know what to teach next';
    api('/auth/config').then(
      (c) => setContact(c.contact),
      () => {},
    );
  }, []);
  return (
    <div className="land">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="land-top">
        <Link to="/" aria-label="Marksense home">
          <Logo />
        </Link>
        <nav aria-label="Page">
          <a href="#product">Product</a>
          <a href="#tests">Tests</a>
          <a href="#college">Departments</a>
          <a href="#roles">Roles</a>
          <a href="#features">Features</a>
          <a href="#faq">Questions</a>
        </nav>
        <span className="land-in">
          <TryDemo className="btn land-demo" />
          <Link className="btn primary" to="/login">
            Login
          </Link>
        </span>
      </header>

      <section className="hero" id="main">
        <p className="mint-label">Learning analytics for colleges</p>
        <h1>
          Know what to teach next, <br />
          not just who passed
        </h1>
        <p className="hero-sub">
          Marksense runs your classes, written work and timed assessments. It marks every paper at once, and shows each
          student the topic to study next, section by section.
        </p>
        <div className="actions">
          <TryDemo className="btn primary big-btn">
            Try demo <ArrowRight size={18} aria-hidden="true" />
          </TryDemo>
          <a className="btn big-btn" href="#try">
            Take a sample test
          </a>
        </div>
        <p className="hero-note">Look around a sample college as admin, instructor or student. No account needed.</p>
        <ProductWindow />
      </section>

      <section className="land-wide mid" id="product">
        <h2>
          A mark tells you who.
          <br />A topic tells you what to do.
        </h2>
        <p className="land-sub">
          Every question belongs to a topic. So a finished test becomes a reading list, a practice set and a plan for
          your next class.
        </p>
        <div className="trio">
          <article>
            <div className="trio-pic">
              <ClassLines />
            </div>
            <h3>See the topic behind the mark</h3>
            <p>
              Each line is one student. Move across them: most of this class drops at the same place, so that is the
              topic to teach again.
            </p>
          </article>
          <article>
            <div className="trio-pic">
              <NextSteps />
            </div>
            <h3>Every weak topic gets a next step</h3>
            <p>
              Below 50%, a student gets the note to read, questions to practise and a day to see them again. Tick them
              off here.
            </p>
          </article>
          <article>
            <div className="trio-pic">
              <Release />
            </div>
            <h3>Results reach everyone at once</h3>
            <p>Students see nothing until the instructor releases the test. Then every open page changes by itself.</p>
          </article>
        </div>
      </section>

      <College />

      <Rules />

      <section className="land-row" id="try">
        <div>
          <h2>Sit a test yourself</h2>
          <p>
            Three questions, three minutes, marked like a real one. Refresh the page halfway: the clock and your answers
            survive.
          </p>
          <p className="muted">Nothing is sent to us. Your answers stay in this browser.</p>
        </div>
        <Paper />
      </section>

      <section className="land-wide" id="roles">
        <h2>One college, three desks</h2>
        <p className="land-sub">Everyone signs in at the same place and sees only what is theirs.</p>
        <div className="roles">
          {ROLES.map(([as, t, d, list]) => (
            <article key={as} className={as === 'instructor' ? 'black' : ''}>
              <h3>{t}</h3>
              <p>{d}</p>
              <ul>
                {list.map((x) => (
                  <li key={x}>
                    <Check size={16} aria-hidden="true" />
                    {x}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <Features />

      <section className="land-row check-row" id="check">
        <div>
          <h2>Check a certificate</h2>
          <p>
            Students can turn a passed test into a certificate. Each one has a code, and anybody can check it here
            without an account.
          </p>
        </div>
        <div>
          <CodeForm />
          <p className="hint">You find the code at the bottom of the certificate.</p>
        </div>
      </section>

      <section className="land-row faq" id="faq">
        <div>
          <h2>Questions</h2>
        </div>
        <div>
          {[
            [
              'How do I get an account?',
              'Your college admin adds you, as a student or an instructor. You receive an email with a link to choose your password, or a first password that you replace when you sign in. There is no public sign-up, so nobody can walk into a class by themselves.',
            ],
            [
              'I forgot my password.',
              <>
                Choose <Link to="/login">Forgot password?</Link> on the sign-in page. If the address has an account, a
                link arrives by email. Your admin can also reset it for you.
              </>,
            ],
            [
              'Can an instructor see other sections?',
              'No. An instructor sees the students, papers and doubts of the sections they teach. The head of a department sees that department, and only the main admin sees all of them.',
            ],
            [
              'Does the AI see student names or marks?',
              'It never receives names, emails or roll numbers. For questions it gets the course material. For a study plan it gets the topic, the percentage and the questions that went wrong, without saying whose they are.',
            ],
            [
              'What if a student needs more time?',
              'An admin can give a student 25, 50 or 100 per cent more time in every test. During a test, the instructor can add minutes for one person from the live view.',
            ],
            [
              'What happens to my data?',
              <>
                You can download it or ask for its deletion on your account page. The{' '}
                <Link to="/privacy">privacy notice</Link> lists everything that is stored.
              </>,
            ],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="land-end">
        <h2>Your next lesson is in the last test</h2>
        <p>Sign in with the account your college gave you.</p>
        <div className="actions">
          <Link className="btn primary big-btn" to="/login">
            Sign in
          </Link>
          <TryDemo className="btn big-btn" />
        </div>
      </section>
      <footer className="land-foot">
        <div className="foot-in">
          <div>
            <Logo />
            <p>Know what to teach next, not just who passed.</p>
          </div>
          <nav aria-label="Product">
            <b>Product</b>
            <a href="#product">Overview</a>
            <a href="#features">Features</a>
            <a href="#tests">Fair tests</a>
            <Link to="/verify">Check a certificate</Link>
          </nav>
          <nav aria-label="Your college">
            <b>College</b>
            <a href="#college">Departments and sections</a>
            <a href="#roles">Roles</a>
            <TryDemo />
            <Link to="/login">Sign in</Link>
          </nav>
          <nav aria-label="Policies">
            <b>Policies</b>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms and refunds</Link>
            <Link to="/cookies">Cookies</Link>
            {contact && <a href={`mailto:${contact}`}>Contact</a>}
          </nav>
        </div>
        <p className="foot-line">
          <span>A demonstration project. All people and results in it are fictional.</span>
          {AUTHOR.name && (
            <span>
              Designed and built by {AUTHOR.url ? <a href={AUTHOR.url}>{AUTHOR.name}</a> : AUTHOR.name},{' '}
              {AUTHOR.role.toLowerCase()}
            </span>
          )}
        </p>
      </footer>
    </div>
  );
}

const ROLES = [
  [
    'student',
    'Student',
    'Study, sit the test, see what to repair.',
    [
      'Notes, classes and due dates in one place',
      'Timed tests that survive a refresh',
      'A report by topic, with next steps',
      'Daily review of missed questions',
      'Certificates anyone can check',
    ],
  ],
  [
    'instructor',
    'Instructor',
    'Prepare, teach, and see where the class is stuck.',
    [
      'Question drafts by AI, approved by you',
      'Attendance in under a minute',
      'Written work, marked one after the other',
      'A live view while a test is running',
      'Your sections, each on its own',
    ],
  ],
  [
    'admin',
    'Admin',
    'Keep the college running, with nothing hidden.',
    [
      'Departments with their own heads',
      'One instructor per subject and section',
      'Changes for many people at once',
      'A watch list with the reasons written out',
      'Activity log, sign-ins and a recycle bin',
      'Every report as a spreadsheet',
    ],
  ],
];

// ---- the product, small enough to try. The people in it are the sample class. ----
const PANES = {
  Reports: {
    Icon: ChartNoAxesColumn,
    head: 'Indexing is the topic to teach again',
    sub: 'Unit Test 2, section Alpha',
    body: () => (
      <ul className="pw-bars">
        {[
          ['Normalisation', 72],
          ['SQL and joins', 66],
          ['Transactions', 58],
          ['Indexing', 41],
        ].map(([t, v]) => (
          <li key={t} className={v < 50 ? 'low' : ''}>
            <span>{t}</span>
            <i>
              <b style={{ width: `${v}%` }} />
            </i>
            <em>{v}%</em>
          </li>
        ))}
      </ul>
    ),
  },
  'Watch list': {
    Icon: Eye,
    head: 'Three students to talk to',
    sub: 'With the reasons written out',
    body: () => (
      <ul className="pw-list">
        {[
          ['Vikram', 'Average 28%', 'Attendance 67%'],
          ['Divya', 'Missed 3 tests', 'Average 46%'],
          ['Sneha', '2 papers missing', 'Last test down 19'],
        ].map(([n, ...w]) => (
          <li key={n}>
            <b>{n}</b>
            <span>
              {w.map((x) => (
                <i key={x} className="pin">
                  {x}
                </i>
              ))}
            </span>
          </li>
        ))}
      </ul>
    ),
  },
  Questions: {
    Icon: FileText,
    head: 'Drafts waiting for you',
    sub: 'Written from your notes',
    body: () => (
      <ul className="pw-list">
        {[
          ['Which index suits a range search?', 'Medium'],
          ['What does a covering index avoid?', 'Hard'],
          ['When does an index slow a table down?', 'Easy'],
        ].map(([q, l]) => (
          <li key={q}>
            <b>{q}</b>
            <span>
              <i className="pin grey">{l}</i>
            </span>
          </li>
        ))}
      </ul>
    ),
  },
  Attendance: {
    Icon: CalendarCheck,
    head: 'Everyone starts as present',
    sub: 'Section Alpha, Thursday 10:00',
    body: () => (
      <ul className="pw-list">
        {[
          ['Ananya', 'Present'],
          ['Rahul', 'Late'],
          ['Vikram', 'Absent'],
          ['Zoya', 'Present'],
        ].map(([n, w]) => (
          <li key={n}>
            <b>{n}</b>
            <span>
              <i className={`pin ${w === 'Absent' ? '' : 'grey'}`}>{w}</i>
            </span>
          </li>
        ))}
      </ul>
    ),
  },
};
const LIVE = [
  ['Ananya', 9],
  ['Rahul', 6],
  ['Fatima', 8],
  ['Joel', 4],
  ['Zoya', 7],
];
function ProductWindow() {
  const [at, setAt] = useState('Reports');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setTick((n) => (document.hidden ? n : (n + 1) % 12)), 1600);
    return () => clearInterval(t);
  }, []);
  const p = PANES[at];
  return (
    <figure className="pw">
      <div className="pw-bar">
        <span className="pw-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>marksense / alpha</span>
      </div>
      <div className="pw-in">
        <div className="pw-side" role="group" aria-label="Look at">
          <small>Database Systems</small>
          {Object.entries(PANES).map(([k, { Icon }]) => (
            <button key={k} aria-pressed={k === at} onClick={() => setAt(k)}>
              <Icon size={16} aria-hidden="true" />
              {k}
            </button>
          ))}
        </div>
        <div className="pw-main" role="status">
          <b className="pw-head">{p.head}</b>
          <small>{p.sub}</small>
          {p.body()}
        </div>
        <div className="pw-live" aria-hidden="true">
          <small>Writing now</small>
          <ul>
            {LIVE.map(([n, d], i) => {
              const done = Math.min(10, d + Math.floor((tick + i) / 4));
              return (
                <li key={n}>
                  <span>{n}</span>
                  <i>
                    <b style={{ width: `${done * 10}%` }} />
                  </i>
                  <em>{done === 10 ? 'in' : `${done}/10`}</em>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <figcaption>Sample class. Choose a page to look at.</figcaption>
    </figure>
  );
}

// ---- three small pieces of the product ----
const STEPS = [
  ['Read “Indexing: lecture notes”', 'today'],
  ['Practise five questions', 'today'],
  ['See the missed ones again', 'in 3 days'],
  ['Ask in Doubts if it is still unclear', 'any time'],
];
function NextSteps() {
  const [done, setDone] = useState([true, false, false, false]);
  return (
    <div className="mini">
      <p className="mini-top">
        <b>Indexing</b>
        <i className="pin">41%</i>
      </p>
      <ul className="mini-steps">
        {STEPS.map(([t, w], i) => (
          <li key={t}>
            <label>
              <input
                type="checkbox"
                checked={done[i]}
                onChange={() => setDone(done.map((x, k) => (k === i ? !x : x)))}
              />
              <span>{t}</span>
            </label>
            <small>{w}</small>
          </li>
        ))}
      </ul>
      <p className="mini-end" role="status">
        {done.every(Boolean)
          ? 'All done. The next test will tell.'
          : `${done.filter(Boolean).length} of ${STEPS.length} done`}
      </p>
    </div>
  );
}
const WAITING = [
  ['Divya', 82],
  ['Rahul', 61],
  ['Fatima', 74],
];
function Release() {
  const [out, setOut] = useState(false);
  return (
    <div className="mini">
      <p className="mini-top">
        <b>Unit Test 2</b>
        <button className="btn small primary" onClick={() => setOut(!out)}>
          {out ? 'Start over' : 'Release'}
        </button>
      </p>
      <ul className="mini-people" role="status">
        {WAITING.map(([n, m]) => (
          <li key={n} className={out ? 'out' : ''}>
            <span>
              <b>{n}</b>
              <small>{out ? 'Results are out' : 'Waiting for the instructor'}</small>
            </span>
            <strong>{out ? `${m}%` : '··'}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- how a test stays fair: one idea open at a time, with its picture beside it ----
const Trail = ({ rows, end }) => (
  <div className="trail">
    <ol>
      {rows.map(([t, d, hot]) => (
        <li key={d} className={hot ? 'hot' : ''}>
          <time>{t}</time>
          <span>{d}</span>
        </li>
      ))}
    </ol>
    <p>{end}</p>
  </div>
);
const RULES = [
  [
    'AI drafts, a teacher decides',
    'Every draft shows the sentence it was written from, and Marksense checks that the sentence really is in your notes. Nothing enters a test until an instructor approves it.',
    () => <DraftDesk />,
  ],
  [
    'The clock runs on the server',
    'Closing the laptop does not stop it, and a lost connection loses nothing. Each answer is stored when the bubble is filled.',
    () => (
      <Trail
        rows={[
          ['10:00', 'Paper opened. The deadline is fixed: 10:25'],
          ['10:08', 'Question 4 answered and stored'],
          ['10:11', 'Connection lost', 1],
          ['10:13', 'Page opened again. 12 minutes left, all answers there'],
          ['10:25', 'Time is up. Handed in by the server'],
        ]}
        end="A second attempt is refused by the database itself, unless the instructor allows several."
      />
    ),
  ],
  [
    'Odd papers are pointed out',
    'Leaving the page, copying, a second device or the same wrong answers as a neighbour are collected as signs. They prove nothing, so a person decides.',
    () => (
      <Trail
        rows={[
          ['3×', 'left the page, 48 seconds in all', 1],
          ['1×', 'second device', 1],
          ['5 of 6', 'wrong answers shared with one other paper', 1],
          ['—', 'no fast answers'],
        ]}
        end="The instructor clears the paper or keeps it for a talk. The student’s mark does not change by itself."
      />
    ),
  ],
  [
    'The answer key stays hidden',
    'Students cannot find it in the page, because it is not sent. Scores and answers appear only after the instructor releases the results.',
    () => (
      <Trail
        rows={[
          ['before', 'question text and options'],
          ['during', 'the student’s own answers'],
          ['after release', 'score, right answers and explanations', 1],
        ]}
        end="What a student’s browser receives, and when."
      />
    ),
  ],
];
// ---- departments, sections, instructors: the sample college ----
const COLLEGE = [
  [
    'CSE Data Science',
    'Raghav Shetty',
    {
      Alpha: [
        ['Database Systems', 'Meera Nair'],
        ['Operating Systems', 'Arvind Rao'],
        ['Python Programming', 'Nisha Thomas'],
      ],
      Beta: [
        ['Database Systems', 'Meera Nair'],
        ['Operating Systems', 'Revathi Naidu'],
        ['Python Programming', 'Nisha Thomas'],
      ],
      Gamma: [
        ['Database Systems', 'Sanjay Bhat'],
        ['Operating Systems', 'Arvind Rao'],
        ['Python Programming', 'Nisha Thomas'],
      ],
    },
  ],
  [
    'AI and Machine Learning',
    'Farhan Ali',
    {
      Alpha: [
        ['Python Programming', 'Leela Prasad'],
        ['Database Systems', 'Ayesha Siddiqui'],
      ],
      Beta: [
        ['Python Programming', 'Gautam Sen'],
        ['Database Systems', 'Ayesha Siddiqui'],
      ],
    },
  ],
  [
    'Information Technology',
    'Sunitha Reddy',
    {
      Alpha: [
        ['Operating Systems', 'Mohan Krishna'],
        ['Python Programming', 'Rakesh Dubey'],
      ],
      Beta: [
        ['Operating Systems', 'Priya Chandran'],
        ['Python Programming', 'Rakesh Dubey'],
      ],
    },
  ],
];
function College() {
  const [d, setD] = useState(0);
  const [sec, setSec] = useState('Alpha');
  const [name, head, sections] = COLLEGE[d],
    at = sections[sec] ? sec : 'Alpha';
  return (
    <section className="land-wide mid" id="college">
      <h2>Built the way a college is built</h2>
      <p className="land-sub">
        Departments have sections, and each section has its own instructor for each subject. Everyone works with their
        own part and nothing else.
      </p>
      <div className="college">
        <div className="college-tree">
          <small>School of Engineering</small>
          <div role="group" aria-label="Department">
            {COLLEGE.map(([n], i) => (
              <button key={n} aria-pressed={i === d} onClick={() => setD(i)}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="college-pic" role="status">
          <h3>{name}</h3>
          <p>Headed by {head}, who sees this department only.</p>
          <div className="seg" role="group" aria-label="Section">
            {Object.keys(sections).map((x) => (
              <button key={x} aria-pressed={x === at} onClick={() => setSec(x)}>
                {x}
              </button>
            ))}
          </div>
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>Instructor of {at}</th>
              </tr>
            </thead>
            <tbody>
              {sections[at].map(([s, t]) => (
                <tr key={s}>
                  <td>{s}</td>
                  <td>{t}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Rules() {
  const [at, setAt] = useState(0);
  const Pic = RULES[at][2];
  return (
    <section className="land-row rules" id="tests">
      <div>
        <h2>A test that holds up</h2>
        <p>A test page can be refreshed, copied or tampered with. So nothing that matters is decided there.</p>
        <div className="acc">
          {RULES.map(([t, d], i) => (
            <div key={t} className={i === at ? 'open' : ''}>
              <button aria-expanded={i === at} onClick={() => setAt(i)}>
                {t}
                <span aria-hidden="true">{i === at ? '−' : '+'}</span>
              </button>
              {i === at && <p>{d}</p>}
            </div>
          ))}
        </div>
      </div>
      <div className="acc-pic" key={at}>
        <Pic />
      </div>
    </section>
  );
}

// ---- the sample test: a small copy of the real one ----
const TEST = [
  {
    topic: 'Databases',
    q: 'Two people book the last seat at the same moment. What stops it being sold twice?',
    o: ['A faster server', 'A transaction', 'A longer password', 'A second table'],
    a: 1,
    why: 'A transaction makes both bookings take turns.',
    next: 'Read “Transactions”, then five practice questions',
  },
  {
    topic: 'Python',
    q: 'What does len("exam") return?',
    o: ['3', '5', '4', '"exam"'],
    a: 2,
    why: 'len counts the characters, starting from one.',
    next: 'Read “Strings”, then five practice questions',
  },
  {
    topic: 'Networks',
    q: 'Which one turns a website name into an address?',
    o: ['DNS', 'HTML', 'USB', 'CSS'],
    a: 0,
    why: 'DNS is the phone book of the internet.',
    next: 'Read “Names and addresses”, then five practice questions',
  },
];
const KEY = 'sample-paper',
  MINUTES = 3;
const stored = () => {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(p?.answers) && p.answers.length === TEST.length && Number.isFinite(p.deadline) ? p : null;
  } catch {
    return null;
  }
};
const keep = (p) => {
  try {
    if (p) localStorage.setItem(KEY, JSON.stringify(p));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage is off: the paper still works until the page is closed */
  }
};

function Paper() {
  const [paper, setPaper] = useState(stored);
  const [resumed] = useState(() => Boolean(paper && !paper.done));
  const [at, setAt] = useState(() => Math.max(0, paper?.answers.indexOf(null) ?? 0));
  const [now, setNow] = useState(Date.now());
  const head = useRef(null);
  const save = (p) => {
    keep(p);
    setPaper(p);
  };
  const running = paper && !paper.done;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [running]);
  const left = running ? Math.max(0, Math.ceil((paper.deadline - now) / 1000)) : 0;
  useEffect(() => {
    if (running && paper.deadline <= now) save({ ...paper, done: true, late: true });
  });
  const step = (i) => {
    setAt(i);
    head.current?.focus({ preventScroll: true });
  };

  if (!paper)
    return (
      <div className="paper">
        <div className="paper-head">
          <b>Sample test</b>
          <span>
            {TEST.length} questions, {MINUTES} minutes
          </span>
        </div>
        <h2 className="paper-q">Three topics. One of them is probably your weak one.</h2>
        <ul className="paper-list">
          {TEST.map((t) => (
            <li key={t.topic}>
              <span className="bubble" />
              {t.topic}
            </li>
          ))}
        </ul>
        <button
          className="btn primary big-btn"
          onClick={() => {
            setNow(Date.now());
            setAt(0);
            save({ answers: TEST.map(() => null), deadline: Date.now() + MINUTES * 60_000 });
          }}
        >
          Start the test
        </button>
        <p className="hint">Nothing is sent to us. Your answers stay in this browser.</p>
      </div>
    );

  if (paper.done) {
    const right = TEST.filter((t, i) => paper.answers[i] === t.a).length;
    const weak = TEST.filter((t, i) => paper.answers[i] !== t.a);
    return (
      <div className="paper" role="status">
        <div className="paper-head">
          <b>Sample test</b>
          <span>{paper.late ? 'Time ran out, handed in for you' : 'Marked'}</span>
        </div>
        <div className="paper-score">
          <span className={`stamp ${right >= 2 ? 'ok' : ''}`}>
            {right}/{TEST.length}
          </span>
          <p>
            {right === TEST.length
              ? 'Full marks. Nothing to repair here.'
              : right === 0
                ? 'A blank slate. Here is where to begin.'
                : `You lost marks in ${weak.map((w) => w.topic).join(' and ')}.`}
          </p>
        </div>
        <ol className="paper-marks">
          {TEST.map((t, i) => {
            const ok = paper.answers[i] === t.a;
            return (
              <li key={t.topic}>
                <span className={ok ? 'pass' : 'fail'}>{ok ? '✓' : '✗'}</span>
                <div>
                  <b>{t.topic}</b>
                  <small>{ok ? t.why : `${LETTERS[t.a]}: ${t.o[t.a]}. ${t.why}`}</small>
                  {!ok && (
                    <small className="next">
                      <ArrowRight size={14} /> {t.next}
                    </small>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="actions">
          <Link className="btn primary" to="/login">
            Sign in for the full report
          </Link>
          <button
            className="btn"
            onClick={() => {
              save(null);
              setAt(0);
            }}
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
  const t = TEST[at],
    filled = paper.answers.filter((x) => x !== null).length;
  const choose = (i) => save({ ...paper, answers: paper.answers.map((x, k) => (k === at ? i : x)) });
  return (
    <div className="paper">
      <div className="paper-head">
        <b>
          Question {at + 1} of {TEST.length}
        </b>
        <span className={left <= 30 ? 'fail clock-s' : 'clock-s'} aria-label="Time left">
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </div>
      <h2 className="paper-q" ref={head} tabIndex={-1}>
        {t.q}
      </h2>
      <div className="try-opts">
        {t.o.map((o, i) => (
          <button key={o} aria-pressed={paper.answers[at] === i} onClick={() => choose(i)}>
            <span className={`bubble ${paper.answers[at] === i ? 'on' : ''}`}>{LETTERS[i]}</span>
            {o}
          </button>
        ))}
      </div>
      <div className="paper-foot">
        <span className="paper-dots">
          {TEST.map((x, i) => (
            <button
              key={x.topic}
              className={`bubble ${paper.answers[i] !== null ? 'on' : ''}`}
              aria-current={i === at || undefined}
              aria-label={`Question ${i + 1}, ${paper.answers[i] === null ? 'not answered' : 'answered'}`}
              onClick={() => step(i)}
            >
              {i + 1}
            </button>
          ))}
        </span>
        {at < TEST.length - 1 ? (
          <button className="btn primary" onClick={() => step(at + 1)}>
            Next
          </button>
        ) : (
          <button className="btn primary" onClick={() => save({ ...paper, done: true })}>
            Hand in
          </button>
        )}
      </div>
      <p className="hint">
        {resumed
          ? 'Welcome back. The clock kept running, and your answers are still here.'
          : filled === 0
            ? 'Fill in a bubble. You can change it until you hand in.'
            : 'Now refresh the page. The clock and your answers will survive.'}
      </p>
    </div>
  );
}

// ---- approving an AI draft ----
function DraftDesk() {
  const [state, setState] = useState('pending');
  return (
    <div className="desk">
      <p className="desk-line">
        <FileText size={19} />
        <span>
          <b>From your notes:</b>{' '}
          <span className={state === 'pending' ? 'lit' : ''}>
            “A dirty read is a read of data written by a transaction that has not committed yet.”
          </span>
        </span>
      </p>
      <div className="desk-card">
        <p className="desk-line">
          <Sparkles size={19} />
          <b>Transaction 1 reads a row that transaction 2 changed but has not committed. What is this?</b>
        </p>
        <ul className="opts">
          {['A phantom read', 'A dirty read', 'A deadlock', 'A lost update'].map((o, i) => (
            <li key={o} className={i === 1 ? 'right' : ''}>
              <span className={`bubble ${i === 1 ? 'on' : ''}`}>{LETTERS[i]}</span>
              {o}
            </li>
          ))}
        </ul>
        <div className="desk-foot" role="status">
          {state === 'pending' ? (
            <>
              <button className="btn primary" onClick={() => setState('approved')}>
                Approve
              </button>
              <button className="btn" onClick={() => setState('rejected')}>
                Reject
              </button>
              <span className="muted">Not visible to students</span>
            </>
          ) : (
            <>
              {state === 'approved' ? (
                <span className="pass">
                  <Check size={16} /> Approved. It can go into a test now.
                </span>
              ) : (
                <span className="fail">Rejected. No student will ever see it.</span>
              )}
              <button className="btn small" onClick={() => setState('pending')}>
                Undo
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- everything it does, by role ----
const S = 'student',
  I = 'instructor',
  A = 'admin';
export const FEATURES = [
  ['Timetable', 'Weekly classes for each section', [S, I, A]],
  ['Attendance', 'Present, late, absent or excused, with a percentage', [S, I, A]],
  ['Written work', 'Hand in text, a file or a link; read the feedback', [S, I]],
  ['Watch list', 'Who may be drifting away, with the reasons written out', [I, A]],
  ['Departments and heads', 'A main admin for all, a head for each department', [A]],
  [
    'Years and sections',
    'Four years, each with sections from Alpha to Sigma, filled one by one or from a CSV file',
    [S, I, A],
  ],
  ['Who teaches what', 'One table: subjects, sections and an instructor in each cell', [A]],
  ['Tests for a section', 'One tap takes all of its students', [I, A]],
  ['Polls', 'One vote each, totals without names', [S, I]],
  ['Topic and section reports', 'What to teach again, and to whom', [I, A]],
  ['Instructor report', 'What is done and what waits on each desk', [A]],
  ['Everything about one person', 'Courses, attendance, tests, sign-ins and activity', [A]],
  ['Changes for many people', 'Move to a section or deactivate a whole selection', [A]],
  ['Recycle bin', 'Bring back a deleted material or announcement', [A]],
  ['System page', 'Database, AI, email and sign-ins at a glance', [A]],
  ['Live updates', 'Results, tests and news appear without a refresh', [S, I, A]],
  ['Report for each test', 'Topics, spread, timing, questions, who was missing', [I, A]],
  ['Course progress', 'One percentage from notes read and tests taken', [S, I, A]],
  ['Papers to check', 'Signs of cheating, collected for a person to judge', [I, A]],
  ['All tests on one page', 'Open, coming up, waiting and marked', [S]],
  ['Several attempts', 'Up to five, or one more for a single student', [S, I]],
  ['Exam mode', 'Full screen, no copying or right click', [I]],
  ['Student activity', 'Study days, streaks and practice beside the marks', [I, A]],
  ['Topic report', 'Marks by topic, with a trend over time', [S]],
  ['Next steps', 'Reading and practice for every topic under 50%', [S]],
  ['Study plan by AI', 'Three to five steps, built on what you missed', [S]],
  ['Daily review', 'Missed questions return after 1, 3 and 7 days', [S]],
  ['Ask your notes', 'Answers come with the sentence they are based on', [S, I]],
  ['Private notes', 'Written next to the material, saved as you type', [S]],
  ['Listen to a note', 'Your browser reads it aloud', [S, I]],
  ['You and the class', 'Your topics beside the class average, never names', [S]],
  ['Weekly goal', 'Choose your study days and fill the bubbles', [S]],
  ['Badges', 'Earned by real work, not by opening the app', [S]],
  ['Certificates', 'With a code that anyone can check', [S]],
  ['Report a question', 'Tell the instructor when an answer key looks wrong', [S]],
  ['Doubts', 'Ask in the course, and mark the reply that solved it', [S, I]],
  ['Course calendar', 'Classes, due dates and tests; export to Google Calendar or Outlook', [S, I]],
  ['Announcements', 'Posted by staff, delivered as notifications', [S, I]],
  ['Search', 'Ctrl K finds courses, notes and tests', [S, I, A]],
  ['AI question drafts', 'By topic, difficulty or your own material', [I]],
  ['Approval desk', 'Edit, approve or reject each draft', [I]],
  ['Live view', 'See who is writing, and how far they are', [I, A]],
  ['Extra minutes', 'For one student, while the test is running', [I, A]],
  ['Pick for me', 'A balanced paper from your question bank', [I]],
  ['Copy a test', 'Same questions, new dates', [I]],
  ['Question bank as a spreadsheet', 'Import and export, checked line by line', [I]],
  ['Class register', 'Every student against every topic', [I, A]],
  ['Results as CSV', 'Filtered by course, test, date or outcome', [I, A]],
  ['Add instructors and students', 'By email invitation or first password', [A]],
  ['Import a class list', 'Paste it from Excel; all rows or none', [A]],
  ['Reset a sign-in', 'Send a new link or set a new first password', [A]],
  ['Exam allowance', '25, 50 or 100% more time for a student', [A]],
  ['Activity log', 'Who did what, and when, with filters and export', [A]],
  ['Data requests', 'Download your data, or ask for its deletion', [S, I, A]],
  ['Two-step sign-in', 'A code from your phone after the password', [S, I, A]],
  ['Recent sign-ins', 'Which device, and when, wrong tries included', [S, I, A]],
  ['Dark mode and text size', 'Remembered on your device', [S, I, A]],
];
function Features() {
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const list = FEATURES.filter(
    ([t, d, r]) => (!role || r.includes(role)) && `${t} ${d}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const shown = all || role || q ? list : list.slice(0, 12);
  return (
    <section className="land-wide" id="features">
      <h2>What is inside</h2>
      <div className="filters">
        <div className="seg" role="group" aria-label="Show features for">
          {[
            ['', 'Everyone'],
            [S, 'Students'],
            [I, 'Instructors'],
            [A, 'Admins'],
          ].map(([v, l]) => (
            <button key={l} aria-pressed={role === v} onClick={() => setRole(v)}>
              {l}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search features"
          placeholder="Search features"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="muted" role="status">
          {list.length} of {FEATURES.length}
        </span>
        <span className="role-key">S student, I instructor, A admin</span>
      </div>
      {list.length ? (
        <ul className="feature-list">
          {shown.map(([t, d, r]) => (
            <li key={t}>
              <b>{t}</b>
              <span>{d}</span>
              <i aria-label={`For ${r.join(', ')}`}>
                {[S, I, A].map((x) => (
                  <span key={x} className={r.includes(x) ? 'on' : ''} aria-hidden="true" title={x}>
                    {x[0].toUpperCase()}
                  </span>
                ))}
              </i>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing matches “{q}”.</p>
      )}
      {shown.length < list.length && (
        <button className="btn more" onClick={() => setAll(true)}>
          Show all {list.length} features
        </button>
      )}
    </section>
  );
}
