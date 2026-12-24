import { useState } from 'react';
import { api, post, useDebounced, useLoad } from '../api.js';
import { Key, Rich, rightText } from '../answer.jsx';
import { ConfirmButton, Empty, Load, useAction } from '../ui.jsx';
import { GenerateQuestions, LEVELS, PasteQuestions, QuestionEditor, Source } from '../questions.jsx';

const BLANK = { topic: '', difficulty: '', status: '', pool: '', search: '' };

export default function Questions({ course, reload }) {
  const [f, setF] = useState(BLANK);
  const [open, setOpen] = useState(null); // 'paste', 'ai', or { q } for the editor
  const search = useDebounced(f.search);
  const s = useLoad(`/courses/${course.id}/questions?${new URLSearchParams({ ...f, search })}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const saved = () => {
      s.reload();
      reload();
    },
    shut = () => setOpen(null),
    parts = { course, onClose: shut, onSaved: saved };
  return (
    <>
      <div className="filters">
        <input
          type="search"
          placeholder="Search questions"
          aria-label="Search questions"
          value={f.search}
          onChange={set('search')}
        />
        <select aria-label="Topic" value={f.topic} onChange={set('topic')}>
          <option value="">All topics</option>
          {course.topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select aria-label="Difficulty" value={f.difficulty} onChange={set('difficulty')}>
          <option value="">Any difficulty</option>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select aria-label="Status" value={f.status} onChange={set('status')}>
          <option value="">Any status</option>
          <option value="pending">Waiting for review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <select aria-label="Used for" value={f.pool} onChange={set('pool')}>
          <option value="">Assessments and practice</option>
          <option value="exam">Assessments</option>
          <option value="practice">Practice</option>
        </select>
        <span className="grow" />
        <a className="btn" href={`/api/courses/${course.id}/questions.csv`}>
          Export
        </a>
      </div>
      <div className="add-questions">
        <button className="btn primary" onClick={() => setOpen({ q: undefined })}>
          Write a question
        </button>
        <button className="btn" onClick={() => setOpen('paste')}>
          Paste a question paper
        </button>
        <button className="btn" onClick={() => setOpen('ai')}>
          Write with AI
        </button>
      </div>
      <Reported course={course} />
      <Load state={s} what="questions">
        {(d) => (
          <>
            {d.questions.length ? (
              <ul className="qbank">
                {d.questions.map((q) => (
                  <Question key={q.id} q={q} onEdit={() => setOpen({ q })} reload={s.reload} />
                ))}
              </ul>
            ) : (
              <Empty>
                {Object.values(f).some(Boolean)
                  ? 'No question matches these filters.'
                  : 'No questions yet. Write one, paste a question paper you already have, or let AI draft some from your notes.'}
              </Empty>
            )}
            {open === 'ai' && <GenerateQuestions {...parts} ai={d.ai} />}
          </>
        )}
      </Load>
      {open === 'paste' && <PasteQuestions {...parts} ai={s.data?.ai} />}
      {open && typeof open === 'object' && <QuestionEditor {...parts} q={open.q} />}
    </>
  );
}
function Reported({ course }) {
  const s = useLoad(`/courses/${course.id}/question-reports`);
  const [run, busy] = useAction();
  if (!s.data?.length) return null;
  return (
    <section className="reported">
      <h2>Reported by students</h2>
      <ul className="list">
        {s.data.map((r) => (
          <li key={r.id}>
            <div className="grow">
              <b>{r.text}</b>
              <small>Marked right: {rightText(r)}</small>
              <p>
                {r.name}: “{r.note}”
              </p>
            </div>
            <button
              className="btn small"
              disabled={busy}
              onClick={() =>
                run(() => post(`/question-reports/${r.id}/resolve`), 'Marked as dealt with').then(s.reload)
              }
            >
              Dealt with
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Question({ q, onEdit, reload }) {
  const [run, busy] = useAction();
  const review = (decision) =>
    run(
      () => post(`/questions/${q.id}/review`, { decision }),
      decision === 'approved' ? 'Approved. It can be used now.' : 'Rejected',
    ).then(reload);
  return (
    <li className={q.status}>
      <div className="qmeta">
        <span className={`tag ${q.status}`}>
          {{ pending: 'Waiting for review', approved: 'Approved', rejected: 'Rejected' }[q.status]}
        </span>
        <span>{q.topic}</span>
        <span>{q.difficulty}</span>
        <span>{q.pool === 'practice' ? 'Practice' : 'Assessments'}</span>
        {q.source === 'ai' && <span>Drafted by {q.generator}</span>}
      </div>
      <p className="q">
        <b>
          <Rich text={q.text} />
        </b>
      </p>
      <Key q={q} />
      {q.explanation && (
        <p className="explain">
          <Rich text={q.explanation} />
        </p>
      )}
      <Source q={q} />
      <div className="actions">
        {q.status !== 'approved' && (
          <button className="btn primary small" disabled={busy} onClick={() => review('approved')}>
            Approve
          </button>
        )}
        {!q.frozen && (
          <button className="btn small" onClick={onEdit}>
            Edit
          </button>
        )}
        {q.status === 'pending' && (
          <button className="btn small danger-text" disabled={busy} onClick={() => review('rejected')}>
            Reject
          </button>
        )}
        {!q.used_in && q.status !== 'pending' && (
          <ConfirmButton
            className="btn small danger-text"
            danger
            title="Delete this question?"
            text="This cannot be undone."
            yes="Delete question"
            onYes={async () => {
              await api(`/questions/${q.id}`, { method: 'DELETE' });
              reload();
            }}
          >
            Delete
          </ConfirmButton>
        )}
        {q.frozen && <small className="muted">In a published assessment, so it can no longer change</small>}
      </div>
    </li>
  );
}
