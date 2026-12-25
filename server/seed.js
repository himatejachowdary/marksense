import bcrypt from 'bcryptjs';
import { COURSES, HANDED, MORE, PENDING } from './seed-content.js';
import { compareTexts } from './likeness.js';

export const DEMO_PASSWORD = 'Marksense#2026'; // public on purpose: these accounts exist for evaluators
const at_ = (n) => `${n}@marksense.test`;
/**
 * A fictional college. One main admin, and a head for three of the four departments: four administrators in
 * all. teach: subject -> { section: teacher }. The first name of each teacher is also the address before the @.
 */
const MAIN = ['Kavya Menon', 'admin'];
const COLLEGE = [
  {
    school: 'School of Engineering',
    code: 'DS',
    name: 'CSE Data Science',
    head: ['Raghav Shetty', 'hod.ds'],
    roll: '24DS',
    year: 3,
    staff: [
      ['Meera Nair', 'instructor'],
      ['Arvind Rao', 'arvind'],
      ['Nisha Thomas', 'nisha'],
      ['Sanjay Bhat', 'sanjay'],
      ['Revathi Naidu', 'revathi'],
    ],
    sections: {
      Alpha: [
        'Ishaan Verma',
        'Divya Krishnan',
        'Rahul Deshpande',
        'Fatima Sheikh',
        'Karthik Subramanian',
        'Sneha Patil',
        'Joel Mathew',
        'Lakshmi Iyer',
      ],
      Beta: [
        'Pooja Yadav',
        'Aditya Kulkarni',
        'Nandini Ghosh',
        'Harpreet Singh',
        'Zoya Khan',
        'Vikram Reddy',
        'Tanvi Joshi',
        'Manoj Pillai',
      ],
      Gamma: [
        'Keerthi Varma',
        'Imran Qureshi',
        'Swathi Goud',
        'Dev Malhotra',
        'Bhavna Desai',
        'Naveen Chary',
        'Ritika Bose',
        'Samuel George',
      ],
    },
    courses: [
      { from: 'CS301', code: 'DS301', teach: { Alpha: 'instructor', Beta: 'instructor', Gamma: 'sanjay' } },
      { from: 'CS302', code: 'DS302', teach: { Alpha: 'arvind', Gamma: 'arvind', Beta: 'revathi' } },
      { from: 'CS210', code: 'DS210', teach: { Alpha: 'nisha', Beta: 'nisha', Gamma: 'nisha' } },
    ],
    planned: ['DS320', 'Computer Networks'],
  },
  {
    school: 'School of Engineering',
    code: 'AIML',
    name: 'CSE AI and Machine Learning',
    head: ['Farhan Ali', 'hod.aiml'],
    roll: '24AI',
    year: 2,
    staff: [
      ['Leela Prasad', 'leela'],
      ['Gautam Sen', 'gautam'],
      ['Ayesha Siddiqui', 'ayesha'],
    ],
    sections: {
      Alpha: [
        'Charan Teja',
        'Megha Rathore',
        'Yusuf Pathan',
        'Anjali Nambiar',
        'Rohan Shinde',
        'Deepika Sahu',
        'Kiran Gowda',
      ],
      Beta: [
        'Sahana Murthy',
        'Abhinav Tiwari',
        'Noor Fathima',
        'Prakash Jena',
        'Shreya Mukherjee',
        'Tarun Bansal',
        'Ivan Dsouza',
      ],
    },
    courses: [
      { from: 'CS210', code: 'AI210', teach: { Alpha: 'leela', Beta: 'gautam' } },
      { from: 'CS301', code: 'AI301', teach: { Alpha: 'ayesha', Beta: 'ayesha' } },
    ],
  },
  {
    school: 'School of Engineering',
    code: 'IT',
    name: 'CSE Information Technology',
    head: ['Sunitha Reddy', 'hod.it'],
    roll: '24IT',
    year: 2,
    staff: [
      ['Mohan Krishna', 'mohan'],
      ['Priya Chandran', 'priya'],
      ['Rakesh Dubey', 'rakesh'],
    ],
    sections: {
      Alpha: [
        'Ananya Hegde',
        'Suresh Babu',
        'Mariam Beig',
        'Nikhil Saxena',
        'Pallavi Rane',
        'Gopal Das',
        'Trisha Paul',
      ],
      Beta: ['Varun Kaushik', 'Hema Latha', 'Omar Farooq', 'Sindhu Rani', 'Ajay Thakur', 'Lavanya Setty', 'Peter Lobo'],
    },
    courses: [
      { from: 'CS302', code: 'IT302', teach: { Alpha: 'mohan', Beta: 'priya' } },
      { from: 'CS210', code: 'IT210', teach: { Alpha: 'rakesh', Beta: 'rakesh' } },
    ],
  },
  // Just being set up: no head, no subjects. The main admin sees what is missing.
  {
    school: 'School of Allied Health Sciences',
    code: 'AHS',
    name: 'Medical Laboratory Technology',
    roll: '24ML',
    year: 1,
    staff: [['Asha Kurian', 'asha']],
    sections: { Alpha: ['Bindu Madhavi', 'Clement Raj', 'Jyothi Kumari', 'Salman Shaikh'] },
    courses: [],
    planned: ['ML101', 'Human Anatomy'],
  },
];

// Small seeded random generator, so every fresh database gets the same demo results.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const HOUR = 3600_000,
  DAY = 24 * HOUR;

const inserter = (c) => async (table, cols, rows) => {
  // One statement per table keeps the first cloud start quick.
  const types = (
    await c.query('select column_name as n, udt_name as t from information_schema.columns where table_name=$1', [table])
  ).rows;
  const def = cols.map((k) => `"${k}" ${types.find((x) => x.n === k).t}`).join(', ');
  const list = cols.map((k) => `"${k}"`).join(', ');
  const data = rows.map((r) => Object.fromEntries(cols.map((k, i) => [k, r[i]])));
  const from = cols
    .map((k) => (types.find((x) => x.n === k).t === 'jsonb' ? `nullif("${k}", 'null'::jsonb)` : `"${k}"`))
    .join(', '); // an empty jsonb column stays empty
  return (
    await c.query(
      `insert into ${table} (${list}) select ${from} from jsonb_to_recordset($1::jsonb) as x(${def}) returning *`,
      [JSON.stringify(data)],
    )
  ).rows;
};

/**
 * Loads fictional people, courses and answers. Scores are never written by hand here: the seed stores what each
 * student ticked, and the same grading rules as in production turn that into marks.
 */
export async function seedDemo(c) {
  const rand = rng(2026);
  const now = Date.now();
  const at = (days) => new Date(now + days * DAY);
  const insert = inserter(c);

  const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
  const departments = await insert(
    'departments',
    ['school', 'code', 'name'],
    COLLEGE.map((d) => [d.school, d.code, d.name]),
  );
  const dept = (d) => departments.find((x) => x.code === d.code).id;
  const people = COLLEGE.flatMap((d) => [
    ...(d.head ? [[...d.head, 'admin', dept(d)]] : []),
    ...d.staff.map((x) => [...x, 'instructor', dept(d)]),
  ]);
  // Accounts named in the README are shared by many visitors, so their sign-in cannot be changed.
  const staff = await insert(
    'users',
    ['name', 'email', 'role', 'password_hash', 'shared', 'demo', 'department_id'],
    [[...MAIN, 'admin', null], ...people].map(([n, e, r, d]) => [
      n,
      at_(e),
      r,
      hash,
      r === 'admin' || ['instructor', 'arvind'].includes(e),
      true,
      d,
    ]),
  );
  const who = (e) => staff.find((x) => x.email === at_(e));
  const sections = await insert(
    'sections',
    ['department_id', 'name', 'year'],
    COLLEGE.flatMap((d) => Object.keys(d.sections).map((n) => [dept(d), n, d.year])),
  );
  const section = (d, n) => sections.find((x) => x.department_id === dept(d) && x.name === n);
  const students = await insert(
    'users',
    [
      'name',
      'email',
      'role',
      'roll_no',
      'password_hash',
      'shared',
      'extra_time_pct',
      'demo',
      'department_id',
      'section_id',
    ],
    COLLEGE.flatMap((d) => {
      let no = 101;
      return Object.entries(d.sections).flatMap(([sec, names]) =>
        names.map((n) => [
          n,
          at_(n === 'Ishaan Verma' ? 'student' : n.split(' ')[0].toLowerCase()),
          'student',
          `${d.roll}${no++}`,
          hash,
          n === 'Ishaan Verma',
          n === 'Lakshmi Iyer' ? 25 : 0,
          true,
          dept(d),
          section(d, sec).id,
        ]),
      );
    }),
  );
  await c.query('update users set created_at=$1 where demo', [at(-120)]); // before the first class

  for (const [ci, { d, k }] of COLLEGE.flatMap((d) => d.courses.map((k) => ({ d, k }))).entries()) {
    const src = COURSES.find((x) => x.code === k.from);
    const [course] = await insert(
      'courses',
      ['code', 'title', 'description', 'department_id'],
      [[k.code, src.title, src.description, dept(d)]],
    );
    const batches = await insert(
      'batches',
      ['course_id', 'section_id', 'name', 'instructor_id'],
      Object.entries(k.teach).map(([n, t]) => [course.id, section(d, n).id, n, who(t).id]),
    );
    const class_ = students.filter((s) => batches.some((x) => x.section_id === s.section_id));
    const batchOf = (s) => batches.find((x) => x.section_id === s.section_id);
    await insert(
      'enrollments',
      ['course_id', 'student_id', 'batch_id'],
      class_.map((s) => [course.id, s.id, batchOf(s).id]),
    );
    // Each teacher works with their own sections. Material and questions belong to the subject, so its teachers
    // share them.
    const groups = [...new Set(Object.values(k.teach))].map((t) => ({
      teacher: who(t),
      batches: batches.filter((x) => x.instructor_id === who(t).id),
    }));
    const teacher = groups[0].teacher;
    const topics = await insert(
      'topics',
      ['course_id', 'name'],
      src.topics.map((t) => [course.id, t.name]),
    );
    const materials = await insert(
      'materials',
      ['course_id', 'topic_id', 'title', 'kind', 'body', 'created_at'],
      src.topics.map((t, i) => [course.id, topics[i].id, `${t.name}: lecture notes`, 'note', t.note, at(-50 + i)]),
    );
    await insert(
      'material_views',
      ['material_id', 'student_id', 'pct', 'first_opened'],
      materials.flatMap((m, mi) =>
        class_
          .filter((s) => (s === students[0] ? mi < 2 : rand() < 0.6))
          .map((s) => [m.id, s.id, 100, at(-45 + mi * 9 - rand() * 4)]),
      ),
    );

    const flat = src.topics.flatMap((t, ti) =>
      t.q.map(([text, options, explanation, difficulty], qi) => {
        const order = [0, 1, 2, 3]
          .map((k) => [rand(), k])
          .sort((a, b) => a[0] - b[0])
          .map((x) => x[1]);
        return {
          ti,
          qi,
          row: [
            course.id,
            topics[ti].id,
            text,
            order.map((k) => options[k]),
            order.indexOf(0),
            explanation,
            difficulty,
            qi >= 5 ? 'practice' : 'exam',
            teacher.id,
          ],
        };
      }),
    );
    const saved = await insert(
      'questions',
      ['course_id', 'topic_id', 'text', 'options', 'correct', 'explanation', 'difficulty', 'pool', 'created_by'],
      flat.map((f) => f.row),
    );
    const more = await insert(
      'questions',
      [
        'course_id',
        'topic_id',
        'kind',
        'text',
        'options',
        'correct',
        'key',
        'explanation',
        'difficulty',
        'pool',
        'created_by',
      ],
      MORE[src.code].map(([t, kind, text, options, right, why, level], i, all) => [
        course.id,
        topics.find((x) => x.name === t).id,
        kind,
        text,
        options,
        kind === 'single' ? right : null,
        kind === 'single' ? null : right,
        why,
        level,
        i === all.length - 1 ? 'practice' : 'exam',
        teacher.id,
      ]),
    );
    const byText = new Map(saved.map((q) => [q.text, q]));
    const pick = (...qis) =>
      flat
        .filter((f) => qis.includes(f.qi))
        .sort((a, b) => a.qi - b.qi)
        .map((f) => byText.get(f.row[2]));

    const secondReleased = src.code !== 'CS302'; // one paper waits for release, so that step can be tried
    const plan = [
      {
        title: `${src.title}: Unit Test 1`,
        qs: pick(0, 1),
        opens: -40 + (ci % 3),
        closes: -38 + (ci % 3),
        released: at(-37 + (ci % 3)),
        dur: 15,
        skill: 0,
      },
      {
        title: `${src.title}: Unit Test 2`,
        qs: pick(2, 3),
        opens: -12 + (ci % 3),
        closes: -9 + (ci % 3),
        released: secondReleased ? at(-8 + (ci % 3)) : null,
        dur: 15,
        skill: 0.1,
      },
      {
        title: `${src.title}: Revision Test`,
        qs: pick(4),
        opens: -1,
        closes: 120,
        released: null,
        dur: 10,
        open: true,
        tries: src.code === 'CS302' ? 3 : 1,
      },
      {
        title: `${src.title}: Mid-term`,
        qs: pick(1, 4),
        opens: 4 + (ci % 3) * 2,
        closes: 34 + (ci % 3) * 2,
        released: null,
        dur: 25,
        open: true,
        guard: true,
        code: 'HALL24',
      },
      {
        title: `${src.title}: Lab Quiz`,
        qs: more.filter((q) => q.pool === 'exam'),
        opens: -0.5,
        closes: 119,
        released: null,
        dur: 20,
        open: true,
        lab: true,
      },
    ];
    for (const g of groups)
      for (const p of plan) {
        const own = class_.filter((s) => g.batches.includes(batchOf(s)));
        const [a] = await insert(
          'assessments',
          [
            'course_id',
            'title',
            'instructions',
            'duration_min',
            'pass_pct',
            'negative_pct',
            'opens_at',
            'closes_at',
            'status',
            'release_mode',
            'released_at',
            'shuffle',
            'max_attempts',
            'guard',
            'entry_code',
            'calculator',
            'partial',
          ],
          [
            [
              course.id,
              p.title,
              p.lab
                ? 'Some questions have several right answers, others ask for a number. You may use the calculator on the page.'
                : 'Each question has one right answer. Your answers are saved as you go.',
              p.dur,
              40,
              p.open && !p.lab ? 25 : 0,
              at(p.opens),
              at(p.closes),
              'published',
              'manual',
              p.released,
              true,
              p.tries ?? 1,
              Boolean(p.guard),
              p.code ?? null,
              Boolean(p.lab),
              Boolean(p.lab),
            ],
          ],
        );
        await insert(
          'assessment_questions',
          ['assessment_id', 'question_id', 'position', 'marks'],
          p.qs.map((q, i) => [a.id, q.id, i + 1, q.difficulty === 'hard' ? 2 : 1]),
        );
        await insert(
          'assessment_batches',
          ['assessment_id', 'batch_id'],
          g.batches.map((x) => [a.id, x.id]),
        );
        if (p.open) continue; // left untouched so every demo student can sit it

        const sitting = own.filter((s) => s === students[0] || rand() > 0.08);
        const attempts = await insert(
          'attempts',
          ['assessment_id', 'student_id', 'layout', 'started_at', 'deadline_at', 'submitted_at', 'focus_losses'],
          sitting.map((s) => {
            const start = at(p.opens + rand() * (p.closes - p.opens - 0.2));
            return [
              a.id,
              s.id,
              p.qs.map((q) => ({ q: q.id, o: [0, 1, 2, 3] })),
              start,
              new Date(+start + p.dur * 60_000),
              new Date(+start + (5 + rand() * 9) * 60_000),
              rand() < 0.2 ? Math.ceil(rand() * 4) : 0,
            ];
          }),
        );
        // One paper has unusual signs, so the second look at papers can be tried.
        if (ci === 0 && p === plan[1] && g === groups[0]) {
          const odd = attempts[3],
            t0 = +new Date(odd.started_at);
          await insert(
            'attempt_events',
            ['attempt_id', 'kind', 'seconds', 'at'],
            [
              ['left', 41, 2],
              ['left', 28, 3],
              ['left', 35, 4],
              ['device', null, 4.5],
            ].map(([kind, sec, min]) => [odd.id, kind, sec, new Date(t0 + min * 60_000)]),
          );
          await c.query('update attempts set focus_losses=3 where id=$1', [odd.id]);
        }
        await insert(
          'answers',
          ['attempt_id', 'question_id', 'chosen'],
          attempts.flatMap((t) => {
            const si = students.findIndex((s) => s.id === t.student_id);
            return p.qs.map((q) => {
              const ti = topics.findIndex((x) => x.id === q.topic_id);
              // The main demo student is strong in two topics and weak in two, to show recommendations.
              const base =
                si === 0
                  ? [0.95, 0.8, 0.38, 0.45][(ti + ci) % 4]
                  : 0.42 + ((si * 7) % 13) / 24 - ((ti * 5 + si * 3) % 7) / 18;
              const chance = base + p.skill - (q.difficulty === 'hard' ? 0.18 : 0);
              if (rand() < chance) return [t.id, q.id, q.correct];
              return [t.id, q.id, rand() < 0.1 ? null : (q.correct + 1 + Math.floor(rand() * 3)) % 4];
            });
          }),
        );
      }

    await insert(
      'announcements',
      ['course_id', 'author_id', 'batch_id', 'body', 'created_at'],
      batches.flatMap((x) => [
        [
          course.id,
          x.instructor_id,
          x.id,
          `Welcome to ${src.title}. The lecture notes for all four topics are under Materials.`,
          at(-50),
        ],
        [
          course.id,
          x.instructor_id,
          x.id,
          'The Revision Test is open. Wrong answers cost a quarter of the marks this time, so skip a question if you are only guessing.',
          at(-1),
        ],
      ]),
    );
    if (src.doubt) {
      const mates = class_.filter((s) => batchOf(s) === batches[0]),
        by = (n) => mates[n % mates.length].id;
      const [q] = await insert(
        'doubts',
        ['course_id', 'topic_id', 'author_id', 'batch_id', 'title', 'body', 'created_at'],
        [
          [
            course.id,
            topics[src.doubt.topic].id,
            by(src.doubt.by),
            batches[0].id,
            src.doubt.title,
            src.doubt.body,
            at(-3),
          ],
        ],
      );
      const replies = await insert(
        'doubt_replies',
        ['doubt_id', 'author_id', 'body', 'created_at'],
        src.doubt.replies.map(([w, text], i) => [
          q.id,
          w === 'teacher' ? batches[0].instructor_id : by(w),
          text,
          at(-2.5 + i / 2),
        ]),
      );
      if (src.doubt.solved) await c.query('update doubts set accepted_reply=$2 where id=$1', [q.id, replies.at(-1).id]);
    }
    // A few weeks of practice, so the streak, the study calendar and the daily review have something to show.
    const drills = saved.filter((q) => q.pool === 'practice');
    await insert(
      'practice_answers',
      ['student_id', 'question_id', 'chosen', 'is_correct', 'created_at'],
      class_.flatMap((s) =>
        Array.from({ length: s === students[0] ? 26 : 8 }, (_, i) => {
          const q = drills[Math.floor(rand() * drills.length)];
          const right = rand() < 0.65;
          const day = s === students[0] && i < 4 ? i + (ci % 3) * 0.1 + 1 : rand() * 60 + 1;
          return { q, right, s, day };
        })
          .sort((a, b) => b.day - a.day)
          .map(({ q, right, day }) => [s.id, q.id, right ? q.correct : (q.correct + 1) % 4, right, at(-day)]),
      ),
    );
    if (ci === 0) {
      await insert(
        'questions',
        [
          'course_id',
          'topic_id',
          'text',
          'options',
          'correct',
          'explanation',
          'difficulty',
          'source',
          'status',
          'generator',
          'material_id',
          'source_quote',
          'quote_verified',
          'created_by',
        ],
        PENDING.map((p) => {
          const ti = src.topics.findIndex((t) => t.name === p.topic);
          return [
            course.id,
            topics[ti].id,
            p.text,
            p.options,
            p.correct,
            p.explanation,
            p.difficulty,
            'ai',
            'pending',
            'demo sample',
            materials[ti].id,
            p.quote,
            p.verified,
            teacher.id,
          ];
        }),
      );
    }
    await seedClassroom({ insert, course: { ...course, from: k.from }, ci, topics, batches, class_ });
  }
  // Nobody has to be told about the sample classes.
  await c.query('update enrollments set told=true');
  await c.query('update batches set told_to=instructor_id');
  await c.query('update courses set told_to=instructor_id');

  // Grade everything with the production rules (see grading.js).
  await c.query(`update answers an set is_correct = (an.chosen is not distinct from q.correct),
      marks_awarded = case when an.chosen = q.correct then aq.marks else 0 end
    from questions q, assessment_questions aq, attempts t
    where q.id=an.question_id and t.id=an.attempt_id and aq.question_id=q.id and aq.assessment_id=t.assessment_id`);
  await c.query(`
    update attempts t
    set score=x.score, max_score=x.total, pct=round((100*x.score/x.total)::numeric,1)::float8,
      passed=100*x.score/x.total >= x.pass_pct
    from (
      select at.id, sum(an.marks_awarded) as score, sum(aq.marks)::float8 as total, a.pass_pct
      from attempts at
      join assessments a on a.id=at.assessment_id
      join assessment_questions aq on aq.assessment_id=a.id
      join answers an on an.attempt_id=at.id and an.question_id=aq.question_id
      group by at.id, a.pass_pct
    ) x
    where x.id=t.id
  `);

  await insert(
    'courses',
    ['code', 'title', 'description', 'department_id'],
    COLLEGE.filter((d) => d.planned).map((d) => [
      ...d.planned,
      'Planned for next semester. No teacher has been chosen yet.',
      dept(d),
    ]),
  );
  // A week for every section: its subjects in turn, without giving a teacher two rooms in one hour.
  await c.query(`
    insert into timetable (section_id, day, period, course_id, room)
    select section_id, day, period, course_id, 'Room ' || (100 + section_id)
    from (
      select b.section_id, d as day, p as period, b.course_id,
        row_number() over (partition by b.instructor_id, d, p order by b.section_id) as taken,
        row_number() over (partition by b.section_id, d, p order by b.course_id) as pick,
        (count(*) over (partition by b.section_id, d, p))::int as n
      from batches b
      cross join generate_series(1,5) d
      cross join generate_series(1,4) p
      where b.section_id is not null
    ) x
    where pick = 1 + (day + period) % n and taken = 1
    on conflict do nothing
  `);
  await c.query(`
    insert into feedback (course_id, student_id, rating, comment)
    select course_id, student_id, 3 + (student_id + course_id) % 3,
      (array['Examples in class help a lot.', 'A little fast near the end of a unit.', 'Please share notes before the class.', 'More practice questions would help.', 'Doubts are answered patiently.', ''])[1 + (student_id / 2 + course_id) % 6]
    from enrollments
    where student_id % 2 = 0
    on conflict do nothing
  `);
  await c.query("insert into activity (user_id, action, detail) values ($1,'system','Demo college loaded')", [
    staff[0].id,
  ]);
}

/**
 * The sample college is prepared when the server is built, maybe weeks before somebody opens it. This moves all
 * its dates on by
 * whole days, so that open tests are open and last week's class was last week. */
export async function datesToToday(c) {
  const {
    rows: [made],
  } = await c.query(
    `
      select floor(extract(epoch from now() - max(created_at)) / 86400)::int as days
      from activity
      where action='system'
    `,
  );
  if (made?.days > 0) await moveDates(c, made.days);
}
export async function moveDates(c, days) {
  const { rows } = await c.query(`
      select table_name as t,
        string_agg(
          format('%1$I = %1$I + make_interval(hours => %2$s)', column_name, ${Math.trunc(days) * 24}), ', '
        ) as moves
      from information_schema.columns
      join information_schema.tables
      using (table_schema, table_name)
      where table_schema = 'public' and table_type = 'BASE TABLE' and data_type = 'timestamp with time zone'
      group by table_name
    `);
  for (const { t, moves } of rows) await c.query(`update "${t}" set ${moves}`);
}

const WORK = {
  CS301: [
    [
      'Design tables for a small library',
      'Draw the tables for members, books and loans. Name the keys, and explain in two or three sentences why your design is in third normal form.',
    ],
    [
      'Three queries, three plans',
      'Write one query each for a join, an aggregate and a subquery on the sample shop database. Say which index would help each one.',
    ],
  ],
  CS210: [
    [
      'A word counter',
      'Write a program that reads a text file and prints the ten most common words. Hand in the code and one example of its output.',
    ],
    [
      'Handle a broken file',
      'Extend your word counter so that a missing or empty file gives a helpful message instead of an error.',
    ],
  ],
  CS302: [
    [
      'Trace a scheduler',
      'For the five processes in the table, work out waiting times under first come first served and round robin with a quantum of 3.',
    ],
    ['Find the deadlock', 'Explain which of the four conditions holds in the printer example, and remove one of them.'],
  ],
};
/** Classes with attendance, assignments and polls of one subject, separately for each section. */
async function seedClassroom({ insert, course: k, ci, topics, batches, class_ }) {
  const rand = rng(77 + ci),
    now = Date.now();
  // Classes are at fixed hours of India time, whatever the clock of the server says.
  const midnight = Math.floor((now + 5.5 * HOUR) / DAY) * DAY - 5.5 * HOUR;
  const slot = (day, hour) => new Date(midnight + day * DAY + hour * HOUR);
  const demo = (p) => p.email === at_('student');
  for (const [bi, b] of batches.entries()) {
    const people = class_.filter((s) => s.section_id === b.section_id);
    const sessions = await insert(
      'class_sessions',
      ['course_id', 'batch_id', 'title', 'starts_at', 'duration_min', 'place', 'link', 'created_by'],
      Array.from({ length: 9 }, (_, i) => i - 6).map((w) => [
        k.id,
        b.id,
        topics[(w + 6) % topics.length].name,
        slot(w * 7 + (ci % 3) + (w === 0 ? 1 : 0), [10, 14, 11][bi]),
        60,
        `Room ${204 + ci * 3 + bi}`,
        w >= 0 && bi ? 'https://meet.example.com/' + k.code.toLowerCase() : null,
        b.instructor_id,
      ]),
    );
    const held = sessions.filter((s) => +new Date(s.starts_at) < now - HOUR);
    // The newest class still waits for its attendance, so that step can be tried.
    await insert(
      'attendance',
      ['session_id', 'student_id', 'status', 'marked_by', 'marked_at'],
      held.slice(0, -1).flatMap((s, hi) =>
        people.map((p) => {
          // Each student has a habit of their own; some have been drifting away lately.
          const n = Number(p.id),
            drift = n % 9 === 3 && hi > held.length / 2,
            r = rand();
          const status =
            r < (drift ? 0.35 : 0.8 + (n % 4) * 0.04)
              ? 'present'
              : r < (drift ? 0.45 : 0.93)
                ? 'late'
                : r > 0.985
                  ? 'excused'
                  : 'absent';
          return [s.id, p.id, status, b.instructor_id, new Date(+new Date(s.starts_at) + HOUR)];
        }),
      ),
    );
    const [first, second] = WORK[k.from];
    const work = await insert(
      'assignments',
      ['course_id', 'batch_id', 'topic_id', 'title', 'body', 'max_marks', 'due_at', 'created_by', 'created_at'],
      [
        [k.id, b.id, topics[0].id, ...first, 20, slot(-10 + (ci % 3), 23), b.instructor_id, slot(-20, 9)],
        [k.id, b.id, topics[1].id, ...second, 10, slot(5 + (ci % 3), 23), b.instructor_id, slot(-3, 9)],
      ],
    );
    const handed = (a, list, marked) =>
      list.map((p, i) => {
        const at = new Date(+new Date(a.due_at) - (rand() * 5 - (i % 6 === 5 ? 6 : 0)) * DAY);
        const m = Math.round(a.max_marks * (0.45 + rand() * 0.5));
        return [
          a.id,
          p.id,
          'Solution written for the demonstration.',
          at > now ? new Date(now - rand() * DAY) : at,
          marked ? m : null,
          marked
            ? m >= a.max_marks * 0.75
              ? 'Clear and complete.'
              : 'The idea is right. Explain the last step in more detail.'
            : '',
          marked ? b.instructor_id : null,
          marked ? new Date(Math.min(now - HOUR, +at + 2 * DAY)) : null,
        ];
      });
    const waiting = handed(
        work[1],
        people.filter((p, i) => i % 3 === 1 && !demo(p)),
        false,
      ),
      texts = HANDED[k.from],
      pair = bi === 0 && ci % 4 === 0 && waiting.length > 1,
      bits = texts.join(' ').split(/(?<=\.) /);
    // In a few courses one pair handed in the same text, so the comparison has something to show. The others
    // wrote short answers.
    waiting.forEach((s, i) => {
      s[2] = !pair
        ? bits[(i + bi * 3) % bits.length]
        : i === 0
          ? texts[0]
          : i === waiting.length - 1
            ? `Here is my solution. ${texts[0].replace('I ', 'We ')}`
            : texts[1];
    });
    const sent = await insert(
      'submissions',
      ['assignment_id', 'student_id', 'body', 'submitted_at', 'marks', 'feedback', 'marked_by', 'marked_at'],
      [
        ...handed(
          work[0],
          people.filter((_, i) => i % 5 !== 4),
          true,
        ),
        ...waiting,
      ],
    );
    if (pair) {
      const [x, y] = [sent.at(-waiting.length), sent.at(-1)];
      await insert(
        'work_matches',
        ['a', 'b', 'pct', 'why', 'found_at'],
        [
          [
            Math.min(x.id, y.id),
            Math.max(x.id, y.id),
            compareTexts(x.body, y.body, second.join(' ')),
            'text',
            new Date(Math.max(+x.submitted_at, +y.submitted_at)),
          ],
        ],
      );
    }
    const [poll] = await insert(
      'polls',
      ['course_id', 'batch_id', 'question', 'options', 'closes_at', 'created_by', 'created_at'],
      [
        [
          k.id,
          b.id,
          'Which topic should we go over once more before the mid-term?',
          topics.map((t) => t.name),
          slot(30, 18),
          b.instructor_id,
          slot(-2, 11),
        ],
      ],
    );
    await insert(
      'poll_votes',
      ['poll_id', 'student_id', 'choice'],
      people
        .filter((p, i) => i % 4 !== 3 && !demo(p))
        .map((p) => [poll.id, p.id, Math.floor(rand() ** 1.6 * topics.length)]),
    );
  }
}

/**
 * Earlier versions came with another demo class, without departments. This takes it out, so that the new
 * college can replace it. People and courses that somebody added themselves stay.
 */
export async function removeOldDemo(c) {
  const q = (sql, p) => c.query(sql, p);
  const { rows } = await q('select 1 from users where shared and email=$1 and not exists (select 1 from departments)', [
    at_('admin'),
  ]);
  if (!rows.length) return false;
  const OLD = "(select id from users where demo and email like '%@marksense.test')";
  const GONE = `
    (
      select c.id
      from courses c
      where c.code in ('CS301','CS302','CS210','CS320')
        and (c.instructor_id is null or c.instructor_id in ${OLD})
    )
  `;
  await q(
    `
      delete from attempts
      where student_id in ${OLD} or assessment_id in (select id from assessments where course_id in ${GONE})
    `,
  );
  await q(`delete from assessments where course_id in ${GONE}`);
  await q(`delete from questions where course_id in ${GONE}`);
  await q(`delete from courses where id in ${GONE}`);
  await q(
    `
      update questions
      set created_by = case when created_by in ${OLD} then null else created_by end,
        reviewed_by = case when reviewed_by in ${OLD} then null else reviewed_by end
    `,
  );
  await q(`update courses set instructor_id = null where instructor_id in ${OLD}`);
  await q(`delete from activity where user_id in ${OLD} or (user_id is null and action = 'system')`);
  await q(`delete from users where id in ${OLD}`);
  return true;
}

/**
 * SEED_DEMO=remove: takes the whole sample college out, for a database that real people already use. Demo
 * people go, and everybody whom the demo admin added; the sample courses go with all their content, also what
 * real people did in them. Real people, their own courses and their departments stay. A sample course that a
 * real person teaches by now, or has made questions for, stays too, but only with what real people put into it.
 * Once no demo people are left it does nothing, so a course added later may use any code.
 */
export async function removeDemo(c) {
  const q = (sql) =>
    c.query(sql, [
      COLLEGE.map((d) => d.code),
      COLLEGE.flatMap((d) => [...(d.courses ?? []).map((k) => k.code), ...(d.planned ? [d.planned[0]] : [])]),
    ]);
  const {
    rows: [n],
  } = await c.query('select count(*)::int as n from users where demo');
  if (!n.n) return false;
  const run = (sql) => c.query(sql);
  await run('create temp table gone_people on commit drop as select id from users where demo');
  await q(`
    create temp table gone_courses on commit drop as
    select k.id
    from courses k
    where code = any($2) and $1::text[] is not null
      and not exists (
        select 1
        from users u
        where not u.demo
          and (
            u.id = k.instructor_id or u.id in (select instructor_id from batches where course_id = k.id)
              or u.id in (select created_by from questions where course_id = k.id)
          )
      )
  `);
  await q(
    `
      create temp table used_courses on commit drop as
      select id, title
      from courses
      where code = any($2) and $1::text[] is not null and id not in (select id from gone_courses)
    `,
  );
  const P = '(select id from gone_people)',
    C = '(select id from gone_courses)',
    U = '(select id from used_courses)';
  await run(
    `
      delete from attempts
      where student_id in ${P} or assessment_id in (select id from assessments where course_id in ${C})
    `,
  );
  await run(`delete from assessments where course_id in ${C}`);
  await run(`delete from questions where course_id in ${C}`);
  await run(`delete from courses where id in ${C}`);
  // The sample part of the courses that stay. Sample assessments and notes are known by their titles.
  const papers =
    "(select id from assessments a where exists (select 1 from used_courses u where u.id = a.course_id and a.title in (u.title || ': Unit Test 1', u.title || ': Unit Test 2', u.title || ': Revision Test', u.title || ': Mid-term', u.title || ': Lab Quiz')))";
  await run(`delete from attempts where assessment_id in ${papers}`);
  await run(`delete from assessments where id in ${papers}`);
  for (const t of ['assignments', 'polls', 'class_sessions'])
    await run(`delete from ${t} where course_id in ${U} and created_by in ${P}`);
  for (const t of ['announcements', 'doubts'])
    await run(`delete from ${t} where course_id in ${U} and author_id in ${P}`);
  await c.query(`delete from materials where course_id in ${U} and title = any($1)`, [
    COURSES.flatMap((k) => k.topics.map((t) => `${t.name}: lecture notes`)),
  ]);
  await run(
    `
      delete from questions x
      where course_id in ${U} and created_by in ${P}
        and not exists (select 1 from assessment_questions where question_id = x.id)
    `,
  );
  await run(`
    delete from batches b
    where course_id in ${U} and instructor_id in ${P}
      and not exists (select 1 from enrollments where batch_id = b.id and student_id not in ${P})
      and not exists (select 1 from assignments where batch_id = b.id)
      and not exists (select 1 from class_sessions where batch_id = b.id)
      and not exists (select 1 from polls where batch_id = b.id)
      and not exists (select 1 from assessment_batches where batch_id = b.id)
  `);
  await c.query(
    `
      delete from topics t
      where course_id in ${U} and name = any($1)
        and not exists (select 1 from questions where topic_id = t.id)
        and not exists (select 1 from assignments where topic_id = t.id)
        and not exists (select 1 from materials where topic_id = t.id)
    `,
    [COURSES.flatMap((k) => k.topics.map((t) => t.name))],
  );
  await run(
    `
      update questions
      set created_by = case when created_by in ${P} then null else created_by end,
        reviewed_by = case when reviewed_by in ${P} then null else reviewed_by end
      where created_by in ${P} or reviewed_by in ${P}
    `,
  );
  await run(`update courses set instructor_id = null where instructor_id in ${P}`);
  await run(`delete from activity where user_id in ${P} or (user_id is null and action = 'system')`);
  await run(`delete from users where id in ${P}`);
  await run(
    `
      update courses
      set description = ''
      where description = 'Planned for next semester. No teacher has been chosen yet.'
    `,
  );
  // A sample department that somebody uses by now stays, with the sections that every department has.
  await q(
    `
      delete from departments d
      where code = any($1) and $2::text[] is not null
        and not exists (select 1 from users where department_id = d.id)
        and not exists (select 1 from courses where department_id = d.id)
    `,
  );
  return true;
}
