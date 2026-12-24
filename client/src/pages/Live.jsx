import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, dateTime, post, useLoad } from '../api.js';
import { Empty, Field, Load, Modal, Phase, Stats, Title, useAction } from '../ui.jsx';

export const localTime = (d) => {
  const x = new Date(d);
  return new Date(x - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const NOTED = {
  fullscreen: 'left full screen',
  copy: 'copied',
  paste: 'pasted',
  print: 'printed',
  device: 'second device',
};
const noticed = (p) =>
  [
    p.focus_losses > 0 && `left the page ${p.focus_losses}×`,
    ...(p.events ?? []).filter((e) => NOTED[e.kind]).map((e) => `${NOTED[e.kind]}${e.n > 1 ? ` ${e.n}×` : ''}`),
  ]
    .filter(Boolean)
    .join(', ');
export default function Live() {
  const { id } = useParams();
  const s = useLoad(`/assessments/${id}/live`, { progress: true });
  const [run, busy] = useAction();
  const [now, setNow] = useState(Date.now());
  const [offset, setOffset] = useState(0);
  const [later, setLater] = useState(false);
  const { reload } = s;
  useEffect(() => {
    const a = setInterval(reload, 15_000),
      b = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [reload]);
  useEffect(() => {
    if (s.data) setOffset(new Date(s.data.server_now) - Date.now());
  }, [s.data]);
  const give = (p, minutes) =>
    run(() => post(`/attempts/${p.attempt_id}/extend`, { minutes }), `${minutes} more minutes for ${p.name}`).then(
      reload,
    );
  return (
    <Load state={s} what="the live view">
      {({ assessment: a, people }) => {
        const writing = people.filter((p) => p.attempt_id && !p.submitted_at),
          done = people.filter((p) => p.submitted_at);
        return (
          <>
            <Title
              back={[`/assessments/${id}`, a.title]}
              sub={
                <>
                  <Phase a={a} /> {a.phase === 'closed' ? 'Closed' : a.phase === 'open' ? 'Closes' : 'Opens'}{' '}
                  {dateTime(a.phase === 'scheduled' ? a.opens_at : a.closes_at)}. This page updates by itself.
                </>
              }
              actions={
                a.can_edit &&
                ['open', 'scheduled'].includes(a.phase) && (
                  <button className="btn" onClick={() => setLater(true)}>
                    Move closing time
                  </button>
                )
              }
            >
              Live view
            </Title>
            {a.entry_code && a.phase !== 'closed' && (
              <div className="notice entry">
                <p>Students need this code to begin. Say it, or write it on the board.</p>
                <b className="code">{a.entry_code}</b>
              </div>
            )}
            <Stats
              items={[
                [writing.length, 'writing now'],
                [done.length, 'handed in'],
                [people.length - writing.length - done.length, 'not started'],
                [
                  writing.length ? clock(Math.min(...writing.map((p) => new Date(p.deadline_at))) - now - offset) : '–',
                  'until the next paper ends',
                ],
              ]}
            />
            <section>
              <h2>Students</h2>
              {people.length ? (
                <div className="scroll">
                  <table className="live">
                    <thead>
                      <tr>
                        <th>Roll no.</th>
                        <th>Name</th>
                        <th>Answered</th>
                        <th className="n">Time left</th>
                        <th>Noticed</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {people.map((p) => {
                        const on = p.attempt_id && !p.submitted_at,
                          left = new Date(p.deadline_at) - now - offset;
                        return (
                          <tr key={p.id}>
                            <td className="code">{p.roll_no}</td>
                            <td>
                              <b>{p.name}</b>
                              {p.section && a.batches.length > 1 && <small>{p.section}</small>}
                              {p.attempt_no > 1 && <small>attempt {p.attempt_no}</small>}
                              {p.extra_time_pct > 0 && <small>has {p.extra_time_pct}% extra time</small>}
                            </td>
                            <td>
                              {p.attempt_id ? (
                                <span
                                  className="meter"
                                  role="img"
                                  aria-label={`${p.answered} of ${a.question_count} answered`}
                                >
                                  <i style={{ width: `${(100 * p.answered) / a.question_count}%` }} />
                                </span>
                              ) : (
                                <span className="muted">Not started</span>
                              )}
                              {p.attempt_id && (
                                <small>
                                  {p.answered} of {a.question_count}
                                  {p.flagged > 0 && on ? `, ${p.flagged} marked` : ''}
                                </small>
                              )}
                            </td>
                            <td className={`n ${on && left < 60_000 ? 'fail' : ''}`}>
                              {on ? (
                                clock(left)
                              ) : p.submitted_at ? (
                                <span className="muted">{p.auto_submitted ? 'Time ran out' : 'Handed in'}</span>
                              ) : (
                                '–'
                              )}
                            </td>
                            <td>{noticed(p) || <span className="muted">–</span>}</td>
                            <td className="n nowrap">
                              {on && (
                                <>
                                  <button className="btn small" disabled={busy} onClick={() => give(p, 5)}>
                                    +5 min
                                  </button>{' '}
                                  <button className="btn small" disabled={busy} onClick={() => give(p, 15)}>
                                    +15 min
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No students are enrolled in this course yet.</Empty>
              )}
            </section>
            {later && (
              <Modal title="Move the closing time" onClose={() => setLater(false)}>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (
                      await run(
                        () =>
                          api(`/assessments/${id}/closing`, {
                            method: 'POST',
                            body: { closes_at: new Date(e.target.at.value).toISOString() },
                          }),
                        'Closing time moved',
                      )
                    ) {
                      setLater(false);
                      reload();
                    }
                  }}
                >
                  <Field
                    label="New closing time"
                    hint="Students who are already writing keep their own time. Use +5 min to give them more."
                  >
                    <input
                      name="at"
                      type="datetime-local"
                      required
                      min={localTime(a.closes_at)}
                      defaultValue={localTime(+new Date(a.closes_at) + 864e5)}
                    />
                  </Field>
                  <div className="form-foot">
                    <button type="button" className="btn" onClick={() => setLater(false)}>
                      Cancel
                    </button>
                    <button className="btn primary" disabled={busy}>
                      Move closing time
                    </button>
                  </div>
                </form>
              </Modal>
            )}
          </>
        );
      }}
    </Load>
  );
}
