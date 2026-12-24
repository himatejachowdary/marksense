import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, dateTime, plural, post, useLoad } from '../api.js';
import { Avatar, ConfirmButton, Empty, Field, Load, Modal, Title, useAction } from '../ui.jsx';

export function DoubtList({ course }) {
  const s = useLoad(`/courses/${course.id}/doubts`);
  const go = useNavigate();
  const [f, setF] = useState({ search: '', show: '' });
  const [asking, setAsking] = useState(false);
  const [run, busy] = useAction();
  const ask = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    const r = await run(() =>
      post(`/courses/${course.id}/doubts`, { ...b, topic_id: b.topic_id ? Number(b.topic_id) : null }),
    );
    if (r) go(`/doubts/${r.id}`);
  };
  return (
    <>
      <div className="filters">
        <input
          type="search"
          placeholder="Search doubts"
          aria-label="Search doubts"
          value={f.search}
          onChange={(e) => setF({ ...f, search: e.target.value })}
        />
        <select aria-label="Status" value={f.show} onChange={(e) => setF({ ...f, show: e.target.value })}>
          <option value="">All doubts</option>
          <option value="open">Waiting for an answer</option>
          <option value="solved">Answered</option>
        </select>
        <span className="grow" />
        <button className="btn primary" onClick={() => setAsking(true)}>
          Ask a doubt
        </button>
      </div>
      <Load state={s} what="doubts">
        {(all) => {
          const list = all.filter(
            (d) =>
              d.title.toLowerCase().includes(f.search.toLowerCase()) && (!f.show || d.solved === (f.show === 'solved')),
          );
          return list.length ? (
            <ul className="list">
              {list.map((d) => (
                <li key={d.id}>
                  <div className="grow">
                    <Link to={`/doubts/${d.id}`}>{d.title}</Link>
                    <small>
                      {d.author ?? 'Former member'}
                      {d.topic && ` · ${d.topic}`} · {dateTime(d.created_at)}
                    </small>
                  </div>
                  <span className="right">
                    {d.solved ? (
                      <span className="pass">✓ Answered</span>
                    ) : (
                      <span className="muted">
                        {d.replies ? plural(d.replies, 'reply', 'replies') : 'No reply yet'}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{all.length ? 'No doubt matches.' : 'Nobody has asked anything yet. Be the first.'}</Empty>
          );
        }}
      </Load>
      {asking && (
        <Modal title="Ask a doubt" onClose={() => setAsking(false)}>
          <form onSubmit={ask}>
            <Field label="Your question in one line">
              <input name="title" required minLength={5} maxLength={200} />
            </Field>
            <Field label="Details" hint="What did you try, and where did you get stuck?">
              <textarea name="body" rows={5} maxLength={3000} />
            </Field>
            <Field label="Topic">
              <select name="topic_id">
                <option value="">Not about one topic</option>
                {course.topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="hint">Everyone in this course can read it, with your name.</p>
            <div className="form-foot">
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Post doubt
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
export function DoubtPage() {
  const { id } = useParams();
  const go = useNavigate();
  const s = useLoad(`/doubts/${id}`);
  const [run, busy] = useAction();
  const accept = (reply_id) =>
    run(() => post(`/doubts/${id}/accept`, { reply_id }), reply_id ? 'Marked as the answer' : 'Mark removed').then(
      s.reload,
    );
  const reply = async (e) => {
    e.preventDefault();
    const form = e.target;
    if (await run(() => post(`/doubts/${id}/replies`, { body: form.body.value }), 'Reply posted')) {
      form.reset();
      s.reload();
    }
  };
  return (
    <Load state={s} what="this doubt">
      {(d) => (
        <div className="thread">
          <Title
            back={[`/courses/${d.course_id}?tab=doubts`, d.course]}
            sub={`${d.author ?? 'Former member'}, ${dateTime(d.created_at)}${d.topic ? `, about ${d.topic}` : ''}`}
            actions={
              (d.mine || d.staff) && (
                <ConfirmButton
                  className="btn danger-text"
                  danger
                  title="Delete this doubt?"
                  text="The replies are deleted too. This cannot be undone."
                  yes="Delete doubt"
                  onYes={async () => {
                    await api(`/doubts/${id}`, { method: 'DELETE' });
                    go(`/courses/${d.course_id}?tab=doubts`);
                  }}
                >
                  Delete
                </ConfirmButton>
              )
            }
          >
            {d.title}
          </Title>
          {d.body && (
            <section>
              <p className="prose">{d.body}</p>
            </section>
          )}
          <h2>{plural(d.replies.length, 'reply', 'replies')}</h2>
          <ul className="news">
            {d.replies.map((x) => (
              <li key={x.id} className={x.id === d.accepted_reply ? 'accepted' : ''}>
                <Avatar name={x.author ?? '?'} />
                <div>
                  <b>{x.author ?? 'Former member'}</b>
                  {x.teacher && <span className="tag">Staff</span>} <small>{dateTime(x.created_at)}</small>
                  {x.id === d.accepted_reply && <span className="pass"> ✓ This is the answer</span>}
                  <p>{x.body}</p>
                  {(d.mine || d.staff || x.mine) && (
                    <div className="actions">
                      {(d.mine || d.staff) &&
                        (x.id === d.accepted_reply ? (
                          <button className="btn small" disabled={busy} onClick={() => accept(null)}>
                            Remove mark
                          </button>
                        ) : (
                          <button className="btn small" disabled={busy} onClick={() => accept(x.id)}>
                            Mark as the answer
                          </button>
                        ))}
                      {(x.mine || d.staff) && (
                        <button
                          className="btn small danger-text"
                          disabled={busy}
                          onClick={() =>
                            run(() => api(`/doubt-replies/${x.id}`, { method: 'DELETE' }), 'Reply deleted').then(
                              s.reload,
                            )
                          }
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <section>
            <form onSubmit={reply}>
              <Field label="Your reply">
                <textarea name="body" rows={4} required maxLength={3000} />
              </Field>
              <button className="btn primary" disabled={busy}>
                Post reply
              </button>
            </form>
          </section>
        </div>
      )}
    </Load>
  );
}
