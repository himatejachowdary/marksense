import { useState } from 'react';
import { plural, post } from '../api.js';
import { Field, Modal, useAction, useToast } from '../ui.jsx';

/**
 * Paste a list or choose a CSV file, check it, then add it. Used for people and for questions. With `into`, the
 * name of a section, the file comes first: choosing it checks it at once.
 */
export default function Import({
  title,
  path,
  word,
  columns,
  sample,
  extra,
  body = {},
  blocked,
  into,
  onClose,
  onDone,
}) {
  const [text, setText] = useState(''),
    [file, setFile] = useState(''),
    [paste, setPaste] = useState(!into);
  const [report, setReport] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const many = (n) => plural(n, word, word === 'person' ? 'people' : undefined);
  const edit = (v, name = '') => {
    setText(v);
    setFile(name);
    setReport(null);
  };
  const send = async (dry_run, rows = text) => {
    const { password, ...rest } = body; // a check needs no password yet
    const r = await run(() =>
      post(path, { text: rows, ...rest, ...(!dry_run && password !== undefined && { password }), dry_run }),
    );
    if (!r) return;
    if (r.added) {
      toast(
        `${many(r.added)} added${into ? ` to ${into}` : ''}${r.not_sent ? `. ${plural(r.not_sent, 'invitation')} could not be sent; use Reset sign-in to try again` : ''}`,
        Boolean(r.not_sent),
      );
      onDone();
    } else {
      setReport(r);
      if (into && r.problems.length) setPaste(true);
    } // the rows to correct
  };
  const take = async (f) => {
    if (!f) return;
    const v = await f.text();
    if (/\.xlsx?$/i.test(f.name) || v.startsWith('PK'))
      return toast('This is an Excel file. In Excel choose File, Save as, CSV, and upload that file.', true);
    edit(v, f.name);
    if (into) send(true, v);
  };
  const input = (
    <input
      type="file"
      accept=".csv,.txt,.tsv"
      onChange={async (e) => {
        const f = e.target.files[0];
        await take(f);
        e.target.value = '';
      }}
    />
  );
  return (
    <Modal wide title={title} onClose={onClose}>
      {into ? (
        <>
          <p>
            Everybody in the file is added to <b>{into}</b> only. The first row holds the column names:{' '}
            <code>{columns}</code>
          </p>
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              take(e.dataTransfer.files[0]);
            }}
          >
            <b>{file || 'Choose a CSV file'}</b>
            <small>{file ? 'Choose another file' : 'or drop it here'}</small>
            {input}
          </label>
          <div className="actions import-tools">
            <a
              className="btn small"
              download="students.csv"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(sample)}`}
            >
              Example file
            </a>
            <button type="button" className="btn small" aria-expanded={paste} onClick={() => setPaste(!paste)}>
              {paste ? 'Hide the rows' : file ? 'See the rows' : 'Paste rows instead'}
            </button>
          </div>
        </>
      ) : (
        <p>
          Copy the rows from Excel or Google Sheets and paste them here, with the column names in the first row:{' '}
          <code>{columns}</code>
        </p>
      )}
      {paste && (
        <Field label="Rows">
          <textarea
            rows={into ? 7 : 9}
            className="mono"
            value={text}
            onChange={(e) => edit(e.target.value)}
            placeholder={sample}
            spellCheck={false}
          />
        </Field>
      )}
      {!into && (
        <div className="actions import-tools">
          <label className="btn small file-btn">Choose a CSV file{input}</label>
          <button type="button" className="btn small" onClick={() => edit(sample)}>
            Fill in an example
          </button>
        </div>
      )}
      {!into && extra}
      {report &&
        (report.problems.length ? (
          <div className="notice bad">
            <p>
              <b>Nothing was added.</b> Correct these rows and check again:
            </p>
            <ul>
              {report.problems.map((p, i) => (
                <li key={i}>
                  Row {p.line}: {p.message}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="notice">
            <p>
              Every row is fine. {many(report.ready)} can be added
              {into && (
                <>
                  {' '}
                  to <b>{into}</b>
                </>
              )}
              .
            </p>
            {into && report.people?.length > 0 && (
              <ul className="first-rows">
                {report.people.map((p) => (
                  <li key={p.email}>
                    <span className="code">{p.roll_no}</span>
                    <span>{p.name}</span>
                  </li>
                ))}
                {report.ready > report.people.length && <li>and {report.ready - report.people.length} more</li>}
              </ul>
            )}
          </div>
        ))}
      {into && report?.ready > 0 && extra}
      <div className="form-foot">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        {report?.ready ? (
          <button className="btn primary" disabled={busy || blocked} onClick={() => send(false)}>
            {busy ? 'Adding…' : `Add ${many(report.ready)}`}
          </button>
        ) : (
          <button className="btn primary" disabled={busy || !text.trim()} onClick={() => send(true)}>
            {busy && into ? 'Checking…' : 'Check rows'}
          </button>
        )}
      </div>
    </Modal>
  );
}
