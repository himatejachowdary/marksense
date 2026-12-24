import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { date, dateTime, num, plural, useDebounced, useLoad } from '../api.js';
import { Bands, Empty, Load, Mark, Outcome, Phase, Stats, Tabs, Title } from '../ui.jsx';
import { Fortnight, Meter, Spread } from '../charts.jsx';
import { useUser } from '../session.jsx';
import { Recent } from './Teach.jsx';

const BLANK = { course: '', assessment: '', outcome: '', search: '', from: '', to: '' };
// name of the view: [tab, what the search box finds, what it is for]
const VIEWS = {
  tests: [
    'Assessments',
    'Search assessment or course',
    'Open an assessment to see its topics, questions, timing and papers to check.',
  ],
  students: ['Students', 'Search name or roll number', 'Marks and study habits side by side.'],
  watch: [
    'Watch list',
    'Search name or roll number',
    'Students who may be drifting away, with the reasons written out.',
  ],
  attendance: ['Attendance', 'Search name or roll number', 'Lowest attendance first.'],
  batches: ['Sections', 'Search section or course', 'The same course, section against section.'],
  topics: ['Topics', 'Search topic or course', 'What to teach again: the hardest topics first.'],
  instructors: ['Instructors', 'Search name', 'What is done and what is waiting on each desk.'],
  results: ['Every result', 'Search student, roll number or assessment', 'One line for every paper that counts.'],
};
const DATED = ['tests', 'results'],
  BODY = {
    tests: ByTest,
    students: ByStudent,
    watch: Watch,
    attendance: ByAttendance,
    batches: ByBatch,
    topics: ByTopic,
    instructors: ByInstructor,
    results: Results,
  };
export default function Reports() {
  const [params, setParams] = useSearchParams();
  const admin = useUser().role === 'admin',
    asked = params.get('view'),
    view = VIEWS[asked] && (asked !== 'instructors' || admin) ? asked : 'tests',
    Body = BODY[view];
  const [f, setF] = useState(BLANK);
  const courses = useLoad('/courses');
  const search = useDebounced(f.search);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'course' && { assessment: '' }) });
  const used = {
    course: f.course,
    search,
    ...(DATED.includes(view) && { from: f.from, to: f.to }),
    ...(view === 'results' && { assessment: f.assessment, outcome: f.outcome }),
  };
  const query = new URLSearchParams(used).toString(),
    path = `/reports/${view}?${query}`;
  return (
    <>
      <Title
        sub={VIEWS[view][2]}
        actions={
          <>
            <button className="btn" onClick={() => window.print()}>
              Print
            </button>
            <a className="btn primary" href={`/api${path}&format=csv`}>
              Download CSV
            </a>
          </>
        }
      >
        Reports
      </Title>
      <Tabs
        items={Object.entries(VIEWS)
          .filter(([k]) => k !== 'instructors' || admin)
          .map(([k, [l]]) => [k, l])}
        value={view}
        onChange={(v) => setParams({ view: v }, { replace: true })}
      />
      <div className="filters no-print">
        <input
          type="search"
          placeholder={VIEWS[view][1]}
          aria-label={VIEWS[view][1]}
          value={f.search}
          onChange={set('search')}
        />
        {view !== 'instructors' && (
          <select aria-label="Course" value={f.course} onChange={set('course')}>
            <option value="">All courses</option>
            {courses.data?.map((c) =>
              c.batches.length ? (
                <optgroup key={c.id} label={`${c.code} ${c.title}`}>
                  <option value={c.id}>
                    {c.code}: {c.batches.length > 1 ? 'all sections' : c.batches[0].name}
                  </option>
                  {c.batches.length > 1 &&
                    c.batches.map((b) => (
                      <option key={b.id} value={`b${b.id}`}>
                        {c.code}: {b.name}
                      </option>
                    ))}
                </optgroup>
              ) : (
                <option key={c.id} value={c.id}>
                  {c.code} {c.title}
                </option>
              ),
            )}
          </select>
        )}
        {view === 'results' && (
          <>
            {f.course && (
              <TestSelect
                key={f.course}
                course={
                  f.course.startsWith('b')
                    ? courses.data?.find((c) => c.batches.some((b) => `b${b.id}` === f.course))?.id
                    : f.course
                }
                value={f.assessment}
                onChange={set('assessment')}
              />
            )}
            <select aria-label="Outcome" value={f.outcome} onChange={set('outcome')}>
              <option value="">Pass and fail</option>
              <option value="pass">Passed</option>
              <option value="fail">Failed</option>
            </select>
          </>
        )}
        {DATED.includes(view) && (
          <>
            <label className="filter">
              <span>From</span>
              <input type="date" value={f.from} max={f.to || undefined} onChange={set('from')} />
            </label>
            <label className="filter">
              <span>To</span>
              <input type="date" value={f.to} min={f.from || undefined} onChange={set('to')} />
            </label>
          </>
        )}
        {Object.values(f).some(Boolean) && (
          <button className="btn small" onClick={() => setF(BLANK)}>
            Clear filters
          </button>
        )}
      </div>
      <Body path={path} key={view} />
    </>
  );
}
function ByTest({ path }) {
  const s = useLoad(path);
  return (
    <Load state={s} what="the assessments">
      {(rows) => {
        if (!rows.length) return <Empty>No assessment matches. They appear here from the moment they open.</Empty>;
        const sat = rows.reduce((n, t) => n + t.sat, 0),
          seats = rows.reduce((n, t) => n + t.students, 0),
          flagged = rows.reduce((n, t) => n + t.flagged, 0);
        return (
          <>
            <Stats
              items={[
                [rows.length, rows.length === 1 ? 'assessment' : 'assessments'],
                [seats ? `${Math.round((100 * sat) / seats)}%` : '–', 'of students took them'],
                [
                  sat
                    ? `${Math.round((rows.reduce((n, t) => n + (t.average ?? 0) * t.sat, 0) / sat) * 10) / 10}%`
                    : '–',
                  'average',
                ],
                [flagged, flagged === 1 ? 'paper to check' : 'papers to check', flagged ? 'warn' : ''],
              ]}
            />
            <div className="scroll">
              <table className="by-test">
                <thead>
                  <tr>
                    <th>Assessment</th>
                    <th className="n">Sat</th>
                    <th className="n">Average</th>
                    <th>Lowest to highest</th>
                    <th className="n">Passed</th>
                    <th className="n">Minutes</th>
                    <th className="n">To check</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <Link to={`/assessments/${t.id}`}>{t.title}</Link>
                        <small>
                          {t.code}
                          {t.sections && ` ${t.sections}`} · {t.phase === 'open' ? 'closes' : 'closed'}{' '}
                          {date(t.closes_at)} <Phase a={t} />
                        </small>
                      </td>
                      <td className="n">
                        {t.sat}/{t.students}
                      </td>
                      <td className="n">
                        <Mark pct={t.average} />
                      </td>
                      <td>
                        <Spread t={t} />
                      </td>
                      <td className="n">{t.pass_rate == null ? '–' : `${t.pass_rate}%`}</td>
                      <td className="n">{t.minutes == null ? '–' : Math.round(t.minutes)}</td>
                      <td className="n">
                        {t.flagged ? (
                          <Link className="fail" to={`/assessments/${t.id}?tab=check`}>
                            {t.flagged}
                          </Link>
                        ) : (
                          '–'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              The line runs from the lowest to the highest mark. The dot is the average, the short tick the pass mark.
            </p>
          </>
        );
      }}
    </Load>
  );
}
const ORDER = {
  roll: ['Roll number', (a, b) => (a.roll_no ?? '').localeCompare(b.roll_no ?? '')],
  low: ['Lowest average first', (a, b) => (a.average ?? 101) - (b.average ?? 101)],
  high: ['Highest average first', (a, b) => (b.average ?? -1) - (a.average ?? -1)],
  streak: ['Longest streak first', (a, b) => b.streak - a.streak],
  quiet: ['Least active first', (a, b) => a.days_30 - b.days_30],
};
function ByStudent({ path }) {
  const s = useLoad(path);
  const [order, setOrder] = useState('roll');
  return (
    <Load state={s} what="the students">
      {(rows) =>
        rows.length ? (
          <>
            <Stats
              items={[
                [rows.length, rows.length === 1 ? 'student' : 'students'],
                [rows.filter((x) => x.today).length, 'studied today'],
                [rows.filter((x) => x.streak >= 3).length, 'on a streak of 3+ days'],
                [rows.filter((x) => x.weak).length, 'below 50% in a topic', rows.some((x) => x.weak) ? 'warn' : ''],
              ]}
            />
            <div className="filters no-print">
              <label className="filter">
                <span>Order</span>
                <select value={order} onChange={(e) => setOrder(e.target.value)}>
                  {Object.entries(ORDER).map(([k, [l]]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th className="n">Average</th>
                    <th className="n">Missed</th>
                    <th className="n">Weak topics</th>
                    <th className="n">Practice</th>
                    <th className="n">Materials</th>
                    <th>Last 14 days</th>
                    <th className="n">Streak</th>
                    <th>Last studied</th>
                  </tr>
                </thead>
                <tbody>
                  {[...rows].sort(ORDER[order][1]).map((x) => (
                    <tr key={x.id}>
                      <td>
                        <Link to={`/courses/${x.course_id}/students/${x.id}`}>{x.name}</Link>
                        <small className="code">{x.roll_no}</small>
                      </td>
                      <td className="n">
                        <Mark pct={x.average} />
                      </td>
                      <td className="n">
                        {x.missed}/{x.tests}
                      </td>
                      <td className="n">{x.weak || '–'}</td>
                      <td className="n">{x.practice}</td>
                      <td className="n">
                        {x.opened}/{x.materials}
                      </td>
                      <td>
                        <Fortnight days={x.fortnight} />
                      </td>
                      <td className="n">{x.streak || '–'}</td>
                      <td>{x.today ? 'Today' : x.last_day ? date(x.last_day) : 'Never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              A study day has at least one assessment handed in, one practice question answered, or one new material
              opened. The streak is the number of such days in a row.
            </p>
          </>
        ) : (
          <Empty>No student matches.</Empty>
        )
      }
    </Load>
  );
}
function Results({ path }) {
  const s = useLoad(path);
  const [limit, setLimit] = useState(50);
  return (
    <Load state={s} what="results">
      {({ rows, summary: m }) =>
        rows.length ? (
          <>
            <Stats
              items={[
                [m.n, 'results'],
                [`${m.average}%`, 'average score'],
                [`${Math.round((100 * m.passed) / m.n)}%`, 'pass rate'],
              ]}
            />
            <section>
              <h2>How the marks are spread</h2>
              <Bands bands={m.bands} />
            </section>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Roll no.</th>
                    <th>Name</th>
                    <th>Assessment</th>
                    <th className="n">Score</th>
                    <th className="n">%</th>
                    <th>Outcome</th>
                    <th>Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((r) => (
                    <tr key={r.attempt_id}>
                      <td className="code">
                        {r.roll_no}
                        <small>{r.section}</small>
                      </td>
                      <td>
                        <Link to={`/courses/${r.course_id}/students/${r.student_id}`}>{r.name}</Link>
                      </td>
                      <td>
                        <Link to={`/papers/${r.attempt_id}`}>{r.title}</Link>
                      </td>
                      <td className="n">
                        {num(r.score)}/{r.max_score}
                      </td>
                      <td className="n">{r.pct}</td>
                      <td>
                        <Outcome passed={r.passed} />
                      </td>
                      <td>{dateTime(r.submitted_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > limit && (
              <p>
                <button className="btn" onClick={() => setLimit(limit + 100)}>
                  Show more ({rows.length - limit} left)
                </button>
              </p>
            )}
          </>
        ) : (
          <Empty>No results match these filters.</Empty>
        )
      }
    </Load>
  );
}
function TestSelect({ course, value, onChange }) {
  const s = useLoad(`/courses/${course}/assessments`);
  return (
    <select aria-label="Assessment" value={value} onChange={onChange}>
      <option value="">All assessments</option>
      {s.data
        ?.filter((a) => a.phase !== 'draft')
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.title}
          </option>
        ))}
    </select>
  );
}

/** A table whose columns sort. Each column is [title, value for sorting, cell, is it a number]. */
function Sorted({ rows, columns, first, id }) {
  const [by, setBy] = useState(first ?? null);
  const [limit, setLimit] = useState(100);
  const list = by
    ? [...rows].sort((a, b) => {
        const x = columns[by[0]][1](a),
          y = columns[by[0]][1](b);
        return x == null ? 1 : y == null ? -1 : (typeof x === 'string' ? x.localeCompare(y) : x - y) * by[1];
      })
    : rows;
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map(([t, , , n], i) => (
                <th
                  key={t}
                  className={n ? 'n' : ''}
                  aria-sort={by?.[0] === i ? (by[1] > 0 ? 'ascending' : 'descending') : undefined}
                >
                  <button onClick={() => setBy([i, by?.[0] === i ? -by[1] : 1])}>
                    {t}
                    {by?.[0] === i && <span aria-hidden="true"> {by[1] > 0 ? '↑' : '↓'}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.slice(0, limit).map((r) => (
              <tr key={id(r)}>
                {columns.map(([t, , cell, n]) => (
                  <td key={t} className={n ? 'n' : ''}>
                    {cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > limit && (
        <p>
          <button className="btn" onClick={() => setLimit(limit + 200)}>
            Show more ({list.length - limit} left)
          </button>
        </p>
      )}
    </>
  );
}
const pc = (v, low) => (v == null ? '–' : <span className={low && v < low ? 'fail' : ''}>{v}%</span>);
const Who = ({ x, admin }) => (
  <>
    <Link to={admin ? `/people/${x.id}` : `/courses/${x.course_id}/students/${x.id}`}>{x.name}</Link>
    <small>
      <span className="code">{x.roll_no}</span>
      {x.section && ` · ${x.section}`}
    </small>
  </>
);
function Watch({ path }) {
  const s = useLoad(path),
    admin = useUser().role === 'admin';
  return (
    <Load state={s} what="the watch list">
      {(rows) =>
        rows.length ? (
          <>
            <Stats
              items={[
                [rows.length, rows.length === 1 ? 'student' : 'students'],
                [rows.filter((x) => x.signs.length > 2).length, 'with three or more signs', 'warn'],
                [rows.filter((x) => x.average != null && x.average < 50).length, 'average below 50%'],
                [rows.filter((x) => x.attendance != null && x.attendance < 75).length, 'attendance below 75%'],
              ]}
            />
            <Sorted
              rows={rows}
              id={(x) => x.id}
              columns={[
                ['Student', (x) => x.name, (x) => <Who x={x} admin={admin} />],
                [
                  'Why',
                  (x) => -x.signs.length,
                  (x) => (
                    <ul className="signs">
                      {x.signs.map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  ),
                ],
                ['Average', (x) => x.average, (x) => <Mark pct={x.average} />, 1],
                ['Attendance', (x) => x.attendance, (x) => pc(x.attendance, 75), 1],
              ]}
            />
            <p className="muted">
              A student is listed for an average below 50%, a last assessment 15 points under their usual, attendance
              below 75%, two or more missed assessments, work not handed in, or ten days without study. These are signs
              to start a conversation, not a verdict.
            </p>
          </>
        ) : (
          <Empty>No student shows any of the signs. Good.</Empty>
        )
      }
    </Load>
  );
}
function ByAttendance({ path }) {
  const s = useLoad(path),
    admin = useUser().role === 'admin';
  return (
    <Load state={s} what="attendance">
      {(rows) => {
        if (!rows.length) return <Empty>No attendance matches.</Empty>;
        const sum = (k) => rows.reduce((n, x) => n + x[k], 0),
          held = sum('held') - sum('excused');
        return (
          <>
            <Stats
              items={[
                [held ? `${Math.round((100 * (sum('present') + sum('late'))) / held)}%` : '–', 'attendance'],
                [rows.filter((x) => x.pct != null && x.pct < 75).length, 'below 75%', 'warn'],
                [sum('late'), 'times late'],
                [sum('absent'), 'times absent'],
              ]}
            />
            <Sorted
              rows={rows}
              id={(x) => `${x.id}-${x.course_id}`}
              columns={[
                ['Student', (x) => x.name, (x) => <Who x={x} admin={admin} />],
                [
                  'Course',
                  (x) => x.code,
                  (x) => (
                    <>
                      {x.code}
                      <small>{x.batch}</small>
                    </>
                  ),
                ],
                ['Attendance', (x) => x.pct, (x) => pc(x.pct, 75), 1],
                ['Classes', (x) => x.held, (x) => x.held, 1],
                ['Late', (x) => x.late, (x) => x.late || '–', 1],
                ['Absent', (x) => x.absent, (x) => x.absent || '–', 1],
                ['Last classes', (x) => x.pct, (x) => <Recent list={x.recent} />],
              ]}
            />
            <p className="muted">
              P present, L late, A absent, E excused, newest first. Late counts as attended; excused classes do not
              count.
            </p>
          </>
        );
      }}
    </Load>
  );
}
function ByBatch({ path }) {
  const s = useLoad(path);
  return (
    <Load state={s} what="the sections">
      {(rows) =>
        rows.length ? (
          <Sorted
            rows={rows}
            id={(x) => x.id}
            columns={[
              [
                'Section',
                (x) => `${x.code} ${x.name}`,
                (x) => (
                  <>
                    <Link to={`/courses/${x.course_id}?tab=sections`}>{x.name}</Link>
                    <small>
                      {x.code} {x.course}
                    </small>
                  </>
                ),
              ],
              ['Instructor', (x) => x.teacher ?? '', (x) => x.teacher ?? <span className="fail">Nobody yet</span>],
              ['Students', (x) => x.students, (x) => x.students, 1],
              ['Average', (x) => x.average, (x) => <Mark pct={x.average} />, 1],
              ['Pass rate', (x) => x.pass_rate, (x) => pc(x.pass_rate), 1],
              ['Attendance', (x) => x.attendance, (x) => pc(x.attendance, 75), 1],
              ['Work handed in', (x) => x.handed, (x) => pc(x.handed), 1],
            ]}
          />
        ) : (
          <Empty>No course has batches yet. Add them under Batches in a course.</Empty>
        )
      }
    </Load>
  );
}
function ByTopic({ path }) {
  const s = useLoad(path);
  return (
    <Load state={s} what="the topics">
      {(rows) =>
        rows.length ? (
          <>
            <Stats
              items={[
                [rows.length, rows.length === 1 ? 'topic' : 'topics'],
                [
                  rows.filter((x) => x.pct < 50).length,
                  'below 50% on average',
                  rows.some((x) => x.pct < 50) ? 'warn' : '',
                ],
                [rows.filter((x) => !x.materials).length, 'without any material'],
              ]}
            />
            <Sorted
              rows={rows}
              id={(x) => x.id}
              columns={[
                [
                  'Topic',
                  (x) => x.topic,
                  (x) => (
                    <>
                      <Link to={`/courses/${x.course_id}?tab=register`}>{x.topic}</Link>
                      <small>{x.code}</small>
                    </>
                  ),
                ],
                ['Average', (x) => x.pct, (x) => <Mark pct={x.pct} />, 1],
                [
                  'Students below 50%',
                  (x) => x.weak / x.students,
                  (x) => (
                    <span className="half">
                      <Meter pct={(100 * x.weak) / x.students} label={`${x.weak} of ${x.students}`} />
                      {x.weak} of {x.students}
                    </span>
                  ),
                ],
                ['Materials', (x) => x.materials, (x) => x.materials || <span className="fail">none</span>, 1],
                ['Questions', (x) => x.questions, (x) => x.questions, 1],
                ['Doubts', (x) => x.doubts, (x) => x.doubts || '–', 1],
              ]}
            />
          </>
        ) : (
          <Empty>Topics appear here after the first assessment.</Empty>
        )
      }
    </Load>
  );
}
function ByInstructor({ path }) {
  const s = useLoad(path),
    wait = (v) => (v ? <b>{v}</b> : '–');
  return (
    <Load state={s} what="the instructors">
      {(rows) =>
        rows.length ? (
          <>
            <Sorted
              rows={rows}
              id={(x) => x.id}
              columns={[
                [
                  'Instructor',
                  (x) => x.name,
                  (x) => (
                    <>
                      <Link to={`/people/${x.id}`}>{x.name}</Link>
                      <small>{x.courses || 'no course'}</small>
                    </>
                  ),
                ],
                ['Students', (x) => x.seats, (x) => x.seats, 1],
                ['Classes', (x) => x.classes, (x) => x.classes, 1],
                ['Assessments', (x) => x.tests, (x) => x.tests, 1],
                ['Attendance missing', (x) => x.no_attendance, (x) => wait(x.no_attendance), 1],
                ['To mark', (x) => x.to_mark, (x) => wait(x.to_mark), 1],
                ['To release', (x) => x.to_release, (x) => wait(x.to_release), 1],
                ['To review', (x) => x.to_review, (x) => wait(x.to_review), 1],
                ['Doubts', (x) => x.doubts, (x) => wait(x.doubts), 1],
                [
                  'Results after',
                  (x) => x.release_days,
                  (x) => (x.release_days == null ? '–' : plural(x.release_days, 'day')),
                  1,
                ],
              ]}
            />
            <p className="muted">
              “Results after” is the usual time between the end of an assessment and the release of its results.
            </p>
          </>
        ) : (
          <Empty>No instructor matches.</Empty>
        )
      }
    </Load>
  );
}
