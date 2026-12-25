import { useState } from 'react';
import { date, post, useLoad } from '../api.js';
import { Field, Modal, useAction } from '../ui.jsx';
import { yearName } from '../years.jsx';

/** Moves a student to another section, or a teacher to another department, with the reason. Earlier moves below. */
export function TransferForm({ u, onClose, onDone }) {
  const student = u.role === 'student';
  const colleges = useLoad('/admin/departments'),
    depts = colleges.data?.departments ?? [];
  const history = useLoad(`/admin/users/${u.id}/moves`);
  const [department, setDepartment] = useState(''),
    [section, setSection] = useState(''),
    [reason, setReason] = useState('');
  const [run, busy] = useAction();
  const chosen = depts.find((d) => d.id === Number(department || (student ? u.department_id : 0)));
  const save = async (e) => {
    e.preventDefault();
    const body = student ? { section_id: Number(section), reason } : { department_id: Number(department), reason };
    if (
      await run(
        () => post(`/admin/users/${u.id}/transfer`, body),
        (r) =>
          r.left
            ? `${u.name} moved. ${r.left} class places in the old department now need an instructor.`
            : `${u.name} moved`,
      )
    )
      onDone();
  };
  return (
    <Modal title={`Transfer ${u.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Department">
          <select
            required={!student}
            value={department || (student ? (u.department_id ?? '') : '')}
            onChange={(e) => {
              setDepartment(e.target.value);
              setSection('');
            }}
          >
            <option value="">Choose</option>
            {depts.map((d) => (
              <option key={d.id} value={d.id} disabled={!student && d.id === u.department_id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        {student && (
          <Field label="Year and section">
            <select required value={section} onChange={(e) => setSection(e.target.value)}>
              <option value="">Choose</option>
              {(chosen?.sections ?? []).map((x) => (
                <option key={x.id} value={x.id} disabled={x.id === u.section_id}>
                  {yearName(x.year)}, {x.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Reason" hint="Kept with the record.">
          <textarea rows={3} required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            Transfer
          </button>
        </div>
      </form>
      {history.data?.length > 0 && (
        <>
          <h3>Earlier transfers</h3>
          <ul className="list">
            {history.data.map((m) => (
              <li key={m.id}>
                <div>
                  {m.from_place} to {m.to_place}
                  <small>
                    {m.reason} ({date(m.at)}
                    {m.by && `, by ${m.by}`})
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
