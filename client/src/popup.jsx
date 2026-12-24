import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateTime, plural, useLoad, when } from './api.js';
import { useUser } from './session.jsx';
import { Modal } from './ui.jsx';
import { StartButton } from './pages/Student.jsx';

/** Live messages that this window already tells, so they need no second message at the bottom of the page. */
export const TOLD = /^(is open now|has been announced|is new written work)$/;

/**
 * A window for students the moment something is set for them, or at their next visit if they were away. Each
 * thing is shown once in this browser: when it is announced, and when it opens.
 */
export function NewForYou() {
  const at = `told-${useUser().id}`,
    s = useLoad('/me/new');
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!s.data) return;
    const told = JSON.parse(localStorage.getItem(at) ?? '[]'),
      fresh = s.data.filter((x) => !told.includes(x.key));
    // What was begun, handed in or taken back meanwhile leaves the window again.
    setList((l) => [
      ...l.filter((x) => s.data.some((y) => y.key === x.key)),
      ...fresh.filter((x) => !l.some((y) => y.key === x.key)),
    ]);
    if (fresh.length) localStorage.setItem(at, JSON.stringify([...told, ...fresh.map((x) => x.key)].slice(-300)));
  }, [s.data]);
  if (!list.length) return null;
  // After a long break there can be a lot. What can be started now comes first, and four are enough for a window.
  const close = () => setList([]),
    one = list.length === 1 ? list[0] : null,
    first = [...list].sort((a, b) => (b.phase === 'open') - (a.phase === 'open')).slice(0, 4);
  return (
    <Modal
      title={
        one
          ? one.kind === 'work'
            ? 'New written work'
            : one.phase === 'open'
              ? 'New assessment, open now'
              : 'New assessment'
          : `${list.length} new things for you`
      }
      onClose={close}
    >
      {one ? (
        <div className="new-one">
          <small>
            {one.code} {one.course}
          </small>
          <h3>{one.title}</h3>
          <dl>
            {one.kind === 'work' ? (
              <>
                <div>
                  <dt>Due</dt>
                  <dd>{when(one.due_at)}</dd>
                </div>
                {one.question_count > 0 && (
                  <div>
                    <dt>Questions</dt>
                    <dd>{one.question_count}</dd>
                  </div>
                )}
                <div>
                  <dt>Marks</dt>
                  <dd>{one.max_marks}</dd>
                </div>
              </>
            ) : (
              <>
                <div>
                  <dt>Time</dt>
                  <dd>{one.duration_min} min</dd>
                </div>
                <div>
                  <dt>Questions</dt>
                  <dd>{one.question_count}</dd>
                </div>
                <div>
                  <dt>Marks</dt>
                  <dd>{one.total_marks}</dd>
                </div>
              </>
            )}
          </dl>
          {one.kind === 'test' && (
            <p>
              {one.phase === 'open'
                ? `It closes ${when(one.closes_at)}.`
                : `It opens ${when(one.opens_at)} and closes ${dateTime(one.closes_at)}.`}{' '}
              Right answers are shown after the results are released.
            </p>
          )}
        </div>
      ) : (
        <>
          <ul className="list">
            {first.map((x) => (
              <li key={x.key}>
                <div>
                  <b>{x.title}</b>
                  <small>
                    {x.code} ·{' '}
                    {x.kind === 'work'
                      ? `written work, due ${when(x.due_at)}`
                      : `${plural(x.question_count, 'question')}, ${x.duration_min} min, ${x.phase === 'open' ? `closes ${when(x.closes_at)}` : `opens ${when(x.opens_at)}`}`}
                  </small>
                </div>
                <span className="right">
                  {x.kind === 'work' ? (
                    <Link className="btn small" to={`/assignments/${x.id}`} onClick={close}>
                      Open
                    </Link>
                  ) : x.phase === 'open' ? (
                    <StartButton a={x} className="btn small primary" />
                  ) : (
                    <span className="muted">Not open yet</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {list.length > 4 && <p className="muted gap">And {list.length - 4} more under Assessments.</p>}
        </>
      )}
      <div className="form-foot">
        <button type="button" className="btn" onClick={close}>
          {one?.phase === 'scheduled' ? 'Got it' : 'Not now'}
        </button>
        {one?.kind === 'work' && (
          <Link className="btn primary" to={`/assignments/${one.id}`} onClick={close}>
            Open it
          </Link>
        )}
        {one?.kind === 'test' && one.phase === 'open' && <StartButton a={one} label="Start now" />}
        {(!one || one.phase === 'scheduled') && (
          <Link className="btn primary" to="/assessments" onClick={close}>
            See my assessments
          </Link>
        )}
      </div>
    </Modal>
  );
}
