import { useState } from 'react';
import { plural, post } from '../api.js';
import { Field, Modal, useAction, useToast } from '../ui.jsx';

/** Paste a list or choose a CSV file, check it, then add it. Used for people and for questions. */
export default function Import({ title, path, word, columns, sample, extra, body = {}, blocked, onClose, onDone }) {
  const [text, setText] = useState('');
  const [report, setReport] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const edit = (v) => { setText(v); setReport(null); };
  const send = async (dry_run) => {
    const r = await run(() => post(path, { text, ...body, dry_run }));
    if (!r) return;
    if (r.added) { toast(`${plural(r.added, word, word === 'person' ? 'people' : undefined)} added${r.not_sent ? `. ${plural(r.not_sent, 'invitation')} could not be sent; use Reset sign-in to try again` : ''}`, Boolean(r.not_sent)); onDone(); }
    else setReport(r);
  };
  return <Modal wide title={title} onClose={onClose}>
    <p>Copy the rows from Excel or Google Sheets and paste them here, with the column names in the first row: <code>{columns}</code></p>
    <Field label="Rows"><textarea rows={9} className="mono" value={text} onChange={(e) => edit(e.target.value)} placeholder={sample} spellCheck={false} /></Field>
    <div className="actions import-tools"><label className="btn small file-btn">Choose a CSV file<input type="file" accept=".csv,.txt,.tsv" onChange={async (e) => { const f = e.target.files[0]; if (f) edit(await f.text()); e.target.value = ''; }} /></label><button type="button" className="btn small" onClick={() => edit(sample)}>Fill in an example</button></div>
    {extra}
    {report && (report.problems.length ? <div className="notice bad"><p><b>Nothing was added.</b> Correct these rows and check again:</p><ul>{report.problems.map((p, i) => <li key={i}>Row {p.line}: {p.message}</li>)}</ul></div> : <div className="notice"><p>Every row is fine. {plural(report.ready, word, word === 'person' ? 'people' : undefined)} can be added.</p></div>)}
    <div className="form-foot"><button className="btn" onClick={onClose}>Cancel</button>{report?.ready ? <button className="btn primary" disabled={busy || blocked} onClick={() => send(false)}>{busy ? 'Adding…' : `Add ${plural(report.ready, word, word === 'person' ? 'people' : undefined)}`}</button> : <button className="btn primary" disabled={busy || !text.trim() || blocked} onClick={() => send(true)}>Check rows</button>}</div></Modal>;
}
