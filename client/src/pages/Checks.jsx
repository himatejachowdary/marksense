import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { dateTime, plural, post, useLoad } from '../api.js';
import { Empty, Load, Modal, Title, useAction } from '../ui.jsx';

// What a teacher or an admin should look at twice: written work that is alike, and test papers with unusual signs.
const WHY = { text: 'answers', file: 'file', link: 'link' },
  SAID = { fine: ['pass', 'Looked at, fine'], copied: ['fail', 'Copied'] };
const Who = ({ x }) => (
  <span className="pair-who">
    <b>{x.name}</b>
    <small className="code">
      {x.roll_no}
      {x.section && ` · ${x.section}`}
    </small>
  </span>
);
/** Pairs of students with the same work. `title` names the work where several are listed together. */
export function Matches({ list, onOpen, title }) {
  return (
    <ul className="pairs-list">
      {list.map((m) => (
        <li key={m.id} className={m.decision ? 'decided' : ''}>
          <b className="alike">
            {m.pct}%<small>{m.why === 'text' ? 'alike' : `same ${WHY[m.why]}`}</small>
          </b>
          <div className="pair">
            <Who x={m.a} />
            <span aria-hidden="true">=</span>
            <Who x={m.b} />
            {title && (
              <small className="pair-title">
                {m.code} · {m.title}
              </small>
            )}
          </div>
          {m.decision && <span className={SAID[m.decision][0]}>{SAID[m.decision][1]}</span>}
          <button type="button" className={`btn small ${m.decision ? '' : 'primary'}`} onClick={() => onOpen(m.id)}>
            {m.decision ? 'See again' : 'Compare'}
          </button>
        </li>
      ))}
    </ul>
  );
}
function Side({ x, other }) {
  return (
    <section className="one-work">
      <header>
        <b>{x.name}</b>
        <small>
          {x.roll_no}
          {x.section && ` · ${x.section}`} · handed in {dateTime(x.at)}
          {new Date(x.at) < new Date(other.at) && ', first'}
        </small>
      </header>
      {!x.mine ? (
        <p className="muted">
          This student is in a section that you do not teach, so only the name is shown. The head of the department can
          read both.
        </p>
      ) : (
        <>
          {x.parts.map((p) => (
            <div key={p.name}>
              <h4>{p.name}</h4>
              <p className="work-text">{p.pieces.map((y, i) => (y.same ? <mark key={i}>{y.t}</mark> : y.t))}</p>
            </div>
          ))}
          {!x.parts.length && <p className="muted">There is no readable text.</p>}
          {(x.file_name || x.link) && (
            <p className="actions">
              {x.file_name && (
                <a className="btn small" href={`/api/submissions/${x.submission}/file`}>
                  Download {x.file_name}
                </a>
              )}
              {x.link && (
                <a className="btn small" href={x.link} target="_blank" rel="noopener noreferrer nofollow">
                  Open link
                </a>
              )}
            </p>
          )}
        </>
      )}
    </section>
  );
}
/** Both pieces of work side by side. The person decides, and the students are told nothing by the system. */
export function Compare({ id, onClose, onDone }) {
  const s = useLoad(`/work-matches/${id}`, { live: false }),
    [note, setNote] = useState(null),
    [run, busy] = useAction();
  return (
    <Modal className="two-works" title="The same work twice?" onClose={onClose}>
      {s.error ? (
        <Load state={s} what="this comparison" />
      ) : !s.data ? (
        <p className="loading" role="status">
          Loading both…
        </p>
      ) : (
        (() => {
          const m = s.data,
            text = note ?? m.note ?? '',
            decide = (decision) =>
              run(
                () => post(`/work-matches/${id}/decide`, { decision, note: text }),
                { fine: 'Marked as fine', copied: 'Marked as copied', none: 'Decision taken back' }[decision],
              ).then((ok) => {
                if (ok) {
                  onDone();
                  onClose();
                }
              });
          return (
            <>
              <p>
                {m.why === 'text' ? (
                  <>
                    <b>{m.pct}%</b> of the shorter one is also in the other. What both have is marked.
                  </>
                ) : (
                  <>
                    Both handed in the same <b>{WHY[m.why]}</b>.
                  </>
                )}{' '}
                A shared source or work done together can look like this too, so talk to both before you decide.
              </p>
              <div className="both-works">
                <Side x={m.a} other={m.b} />
                <Side x={m.b} other={m.a} />
              </div>
              {m.decision && (
                <p className="decision">
                  <b className={SAID[m.decision][0]}>{SAID[m.decision][1]}</b> {m.decided_by && `by ${m.decided_by}, `}
                  {dateTime(m.decided_at)}
                </p>
              )}
              <label className="note-in">
                <span>
                  Note <small>only staff can read it</small>
                </span>
                <input maxLength={500} value={text} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="form-foot">
                <button type="button" className="btn" disabled={busy} onClick={() => decide('fine')}>
                  Nothing wrong
                </button>
                <button type="button" className="btn danger-text" disabled={busy} onClick={() => decide('copied')}>
                  This was copied
                </button>
                {m.decision && (
                  <button type="button" className="link-btn" disabled={busy} onClick={() => decide('none')}>
                    Take the decision back
                  </button>
                )}
                <span className="grow" />
                <Link className="link-btn" to={`/assignments/${m.assignment_id}`} onClick={onClose}>
                  Go to the marks
                </Link>
              </div>
            </>
          );
        })()
      )}
    </Modal>
  );
}

export default function Checks() {
  const s = useLoad('/checks', { progress: true }),
    [params, setParams] = useSearchParams(),
    open = Number(params.get('match')) || null,
    [all, setAll] = useState(false);
  const show = (id) => setParams(id ? { match: id } : {}, { replace: true });
  return (
    <>
      <Title sub="Marksense points at things that look unusual. Each of them can be innocent, so a person decides.">
        To check
      </Title>
      <Load state={s} what="this list">
        {({ work, tests }) => {
          const waiting = work.filter((m) => !m.decision),
            list = all ? work : waiting;
          return (
            <>
              <section>
                <div className="head-row">
                  <h2>The same written work</h2>
                  {work.length > waiting.length && (
                    <button type="button" className="link-btn" onClick={() => setAll(!all)}>
                      {all ? 'Only what is open' : `Show the ${work.length - waiting.length} decided`}
                    </button>
                  )}
                </div>
                <p className="muted">
                  Everything students hand in is compared inside the class and with the other sections of the same work:
                  answers, files and links. You are told as soon as two are alike.
                </p>
                {list.length ? (
                  <Matches list={list} onOpen={show} title />
                ) : (
                  <Empty>{work.length ? 'Everything is decided.' : 'No two pieces of work are alike.'}</Empty>
                )}
              </section>
              <section>
                <h2>Papers of assessment tests</h2>
                <p className="muted">
                  Left the page often, finished far too fast, used a second device, or shares many wrong answers with
                  somebody.
                </p>
                {tests.length ? (
                  <ul className="list">
                    {tests.map((t) => (
                      <li key={t.id}>
                        <div>
                          <Link to={`/assessments/${t.id}?tab=check`}>{t.title}</Link>
                          <small>
                            {t.code} ·{' '}
                            {new Date(t.closes_at) > Date.now() ? 'still open' : `closed ${dateTime(t.closes_at)}`}
                          </small>
                        </div>
                        <Link className="btn small" to={`/assessments/${t.id}?tab=check`}>
                          {plural(t.n, 'paper')}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>No paper needs a closer look.</Empty>
                )}
              </section>
            </>
          );
        }}
      </Load>
      {open && <Compare key={open} id={open} onClose={() => show(null)} onDone={s.reload} />}
    </>
  );
}
