import { useState } from 'react';
import { api, plural, post, useLoad, when } from '../api.js';
import { ConfirmButton, Empty, Field, Load, Modal, useAction } from '../ui.jsx';
import { Meter } from '../charts.jsx';
import { useUser } from '../session.jsx';
import { SectionPicker, useSections } from '../sections.jsx';

/** Students choose first and see the totals afterwards. Staff see totals, never names. */
export function PollCard({ p, onDone, plain }) {
  const staff = useUser().role !== 'student';
  const [run, busy] = useAction();
  const [again, setAgain] = useState(false);
  const vote = (choice) =>
    run(() => post(`/polls/${p.id}/vote`, { choice }), 'Thank you, your vote counts').then((ok) => {
      if (ok) {
        setAgain(false);
        onDone();
      }
    });
  const choose = !staff && !p.closed && (p.mine == null || again),
    Box = plain ? 'div' : 'section';
  return (
    <Box className="poll">
      <h2>{p.question}</h2>
      <ul className="poll-opts">
        {p.options.map((o, i) => (
          <li key={o}>
            {choose ? (
              <button disabled={busy} onClick={() => vote(i)}>
                {o}
              </button>
            ) : (
              <div className="poll-row">
                <span>
                  {o}
                  {p.mine === i && <b> (your vote)</b>}
                </span>
                <b>{p.total ? Math.round((100 * p.counts[i]) / p.total) : 0}%</b>
                <Meter pct={p.total ? (100 * p.counts[i]) / p.total : 0} label={plural(p.counts[i], 'vote')} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="actions">
        <small>
          {plain && `${p.code}. `}
          {p.section && `Section ${p.section}. `}
          {p.total} of {plural(p.students, 'student')} voted. {p.closed ? 'Closed.' : `Closes ${when(p.closes_at)}.`}
        </small>
        {!staff && !p.closed && p.mine != null && !again && (
          <button className="link-btn" onClick={() => setAgain(true)}>
            Change my vote
          </button>
        )}
        {staff && !p.closed && (
          <button
            className="btn small"
            disabled={busy}
            onClick={() => run(() => post(`/polls/${p.id}/close`), 'Poll closed').then(onDone)}
          >
            Close now
          </button>
        )}
        {staff && (
          <ConfirmButton
            className="btn small danger-text"
            danger
            title="Delete this poll?"
            text="The votes are deleted too. This cannot be undone."
            yes="Delete poll"
            onYes={async () => {
              await api(`/polls/${p.id}`, { method: 'DELETE' });
              onDone();
            }}
          >
            Delete
          </ConfirmButton>
        )}
      </div>
    </Box>
  );
}
export default function Polls({ course }) {
  const staff = useUser().role !== 'student';
  const s = useLoad(`/courses/${course.id}/polls`, { progress: true });
  const [make, setMake] = useState(false);
  return (
    <>
      {staff && (
        <div className="filters">
          <span className="muted">You see totals, not who chose what.</span>
          <span className="grow" />
          <button className="btn primary" onClick={() => setMake(true)}>
            New poll
          </button>
        </div>
      )}
      <Load state={s} what="polls">
        {(list) =>
          list.length ? list.map((p) => <PollCard key={p.id} p={p} onDone={s.reload} />) : <Empty>No polls yet.</Empty>
        }
      </Load>
      {make && (
        <PollForm
          course={course}
          onClose={() => setMake(false)}
          onDone={() => {
            setMake(false);
            s.reload();
          }}
        />
      )}
    </>
  );
}
function PollForm({ course, onClose, onDone }) {
  const forWhom = useSections(course);
  const [opts, setOpts] = useState(['', '']);
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    if (
      await run(
        () =>
          post(`/courses/${course.id}/polls`, {
            question: e.target.question.value,
            days: Number(e.target.days.value),
            options: opts,
            batch_ids: forWhom.ids,
          }),
        'Poll started',
      )
    )
      onDone();
  };
  return (
    <Modal title="New poll" onClose={onClose}>
      <form onSubmit={save}>
        <SectionPicker s={forWhom} label="For" />
        <Field label="Question">
          <input name="question" required maxLength={300} />
        </Field>
        {opts.map((o, i) => (
          <Field key={i} label={`Choice ${i + 1}`}>
            <input
              required
              maxLength={120}
              value={o}
              onChange={(e) => setOpts(opts.map((x, k) => (k === i ? e.target.value : x)))}
            />
          </Field>
        ))}
        <p className="actions">
          {opts.length < 6 && (
            <button type="button" className="btn small" onClick={() => setOpts([...opts, ''])}>
              Add a choice
            </button>
          )}
          {opts.length > 2 && (
            <button type="button" className="btn small" onClick={() => setOpts(opts.slice(0, -1))}>
              Remove the last
            </button>
          )}
        </p>
        <Field label="Open for">
          <select name="days" defaultValue={3}>
            {[1, 2, 3, 7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {plural(d, 'day')}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-foot">
          <button className="btn primary" disabled={busy || !forWhom.ready}>
            Start poll
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
