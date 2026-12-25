// Whole database structure. Kept as a JS string so serverless bundlers always include it.
export const SCHEMA = `
create table users (
  id serial primary key,
  name text not null,
  email text not null unique,
  password_hash text,        -- only demo and local accounts; everyone else signs in through Firebase
  firebase_uid text unique,
  role text not null check (role in ('admin','instructor','student')),
  roll_no text unique,
  active boolean not null default true,
  shared boolean not null default false,      -- demo accounts used by many visitors: their sign-in cannot be changed
  must_change_password boolean not null default false,
  invited_at timestamptz,
  extra_time_pct int not null default 0 check (extra_time_pct between 0 and 100), -- exam accommodation
  weekly_goal int not null default 4 check (weekly_goal between 1 and 7),
  token_version int not null default 0,
  consent_at timestamptz,          -- when the person accepted the privacy notice
  deletion_requested_at timestamptz,
  notified_at timestamptz not null default now() - interval '14 days', -- notifications read up to here
  created_at timestamptz not null default now()
);

create table courses (
  id serial primary key,
  code text not null unique,
  title text not null,
  description text not null default '',
  instructor_id int references users(id),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table enrollments (
  course_id int not null references courses(id) on delete cascade,
  student_id int not null references users(id) on delete cascade,
  primary key (course_id, student_id)
);
create index on enrollments (student_id);

create table topics (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  name text not null,
  unique (course_id, name)
);

create table materials (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  topic_id int references topics(id) on delete set null,
  title text not null,
  kind text not null check (kind in ('note','file','link')),
  body text,                 -- note text, or text extracted from the uploaded file
  url text,
  file_name text,
  mime text,
  file_data bytea,           -- files live in Postgres: serverless hosts have no disk
  created_at timestamptz not null default now()
);
create index on materials (course_id);

create table announcements (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  author_id int references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index on announcements (course_id, created_at);

create table material_notes (  -- private to the student who wrote them
  material_id int not null references materials(id) on delete cascade,
  student_id int not null references users(id) on delete cascade,
  body text not null,
  updated_at timestamptz not null default now(),
  primary key (material_id, student_id)
);

create table doubts (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  topic_id int references topics(id) on delete set null,
  author_id int references users(id) on delete set null,
  title text not null,
  body text not null default '',
  accepted_reply int,
  created_at timestamptz not null default now()
);
create index on doubts (course_id, created_at);
create table doubt_replies (
  id serial primary key,
  doubt_id int not null references doubts(id) on delete cascade,
  author_id int references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index on doubt_replies (doubt_id);

create table material_views (
  material_id int not null references materials(id) on delete cascade,
  student_id int not null references users(id) on delete cascade,
  first_opened timestamptz not null default now(),
  primary key (material_id, student_id)
);

create table questions (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  topic_id int not null references topics(id),
  text text not null,
  options jsonb not null check (jsonb_array_length(options) = 4),
  correct int not null check (correct between 0 and 3),
  explanation text not null default '',
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  source text not null default 'manual' check (source in ('manual','ai')),
  generator text,            -- model name, or 'offline drafter'
  status text not null default 'approved' check (status in ('pending','approved','rejected')),
  pool text not null default 'exam' check (pool in ('exam','practice')),
  material_id int references materials(id) on delete set null,
  source_quote text,         -- sentence of the material the question rests on
  quote_verified boolean,    -- did we actually find that sentence in the material?
  created_by int references users(id),
  reviewed_by int references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on questions (course_id, status);
create index on questions (topic_id);

create table assessments (
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  title text not null,
  instructions text not null default '',
  duration_min int not null check (duration_min between 1 and 300),
  pass_pct int not null check (pass_pct between 1 and 100),
  negative_pct int not null default 0 check (negative_pct between 0 and 100),
  shuffle boolean not null default true,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft','published')),
  release_mode text not null default 'manual' check (release_mode in ('manual','on_close')),
  released_at timestamptz,
  created_at timestamptz not null default now(),
  check (closes_at > opens_at)
);
create index on assessments (course_id);

create table assessment_questions (
  assessment_id int not null references assessments(id) on delete cascade,
  question_id int not null references questions(id),
  position int not null,
  marks int not null default 1 check (marks between 1 and 20),
  primary key (assessment_id, question_id)
);

create table attempts (
  id serial primary key,
  assessment_id int not null references assessments(id),
  student_id int not null references users(id),
  layout jsonb not null,     -- [{q: questionId, o: [2,0,3,1]}] this student's own order
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  submitted_at timestamptz,
  auto_submitted boolean not null default false,
  focus_losses int not null default 0,
  score double precision,
  max_score double precision,
  pct double precision,
  passed boolean,
  unique (assessment_id, student_id)   -- one attempt each, enforced by the database
);
create index on attempts (student_id);

create table answers (
  attempt_id int not null references attempts(id) on delete cascade,
  question_id int not null references questions(id),
  chosen int check (chosen between 0 and 3),
  flagged boolean not null default false,
  is_correct boolean,
  marks_awarded double precision,
  primary key (attempt_id, question_id)
);

create table question_reports ( -- a student thinks a question or its answer key is wrong
  id serial primary key,
  question_id int not null references questions(id) on delete cascade,
  student_id int not null references users(id) on delete cascade,
  note text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (question_id, student_id)
);
create table certificates (
  code text primary key,
  attempt_id int not null unique references attempts(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table practice_answers (
  id serial primary key,
  student_id int not null references users(id) on delete cascade,
  question_id int not null references questions(id) on delete cascade,
  chosen int not null,
  is_correct boolean not null,
  created_at timestamptz not null default now()
);
create index on practice_answers (student_id, question_id);

create table study_plans (
  student_id int not null references users(id) on delete cascade,
  topic_id int not null references topics(id) on delete cascade,
  body text not null,
  generator text not null,
  created_at timestamptz not null default now(),
  primary key (student_id, topic_id)
);

create table activity (
  id serial primary key,
  user_id int references users(id) on delete set null,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index on activity (user_id, action, created_at);

-- Second line of defence for "AI questions must be approved before publishing":
-- even buggy API code cannot attach an unapproved question to an assessment.
create function require_approved_question() returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from questions q join assessments a on a.id = new.assessment_id
    where q.id = new.question_id and q.status = 'approved' and q.pool = 'exam' and q.course_id = a.course_id
  ) then
    raise exception 'question % is not an approved exam question of this course', new.question_id
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger approved_only before insert or update on assessment_questions
  for each row execute function require_approved_question();

-- Where each assessment is in its life, and whether students may see answers.
create view assessment_state as
select a.*,
  case when a.status = 'draft' then 'draft'
       when now() < a.opens_at then 'scheduled'
       when now() < a.closes_at then 'open'
       else 'closed' end as phase,
  (a.status = 'published' and now() >= a.closes_at and
    (a.released_at is not null or a.release_mode = 'on_close')) as released,
  (select count(*)::int from assessment_questions x where x.assessment_id = a.id) as question_count,
  (select coalesce(sum(marks),0)::int from assessment_questions x where x.assessment_id = a.id) as total_marks
from assessments a;

-- Every topic percentage in the product comes from this one view.
-- Unanswered questions count as wrong. Negative marks do not lower topic mastery.
create view topic_scores as
select t.student_id, s.course_id, s.id as assessment_id, s.released, t.submitted_at,
  q.topic_id,
  sum(aq.marks)::int as marks,
  sum(case when an.is_correct then aq.marks else 0 end)::int as earned,
  count(*)::int as asked,
  count(*) filter (where an.is_correct)::int as correct
from attempts t
join assessment_state s on s.id = t.assessment_id
join assessment_questions aq on aq.assessment_id = s.id
join questions q on q.id = aq.question_id
left join answers an on an.attempt_id = t.id and an.question_id = q.id
where t.submitted_at is not null
group by t.student_id, s.course_id, s.id, s.released, t.submitted_at, q.topic_id;
`;

/** Changes made after the first release. Safe to run at every start, on new and on existing databases. */
export const UPGRADE = `
-- the ADMIN_FIREBASE_UID that was last applied to this account
alter table users add column if not exists linked_uid text;
-- no course emails; security emails always go out
alter table users add column if not exists mail_off boolean not null default false;
alter table users add column if not exists cleared_at timestamptz; -- notifications up to here were cleared
alter table users add column if not exists reset_hash text; -- the link in a password email, hashed; it works once
alter table users add column if not exists reset_until timestamptz;
alter table courses add column if not exists year int check (year between 1 and 6); -- the year that studies it
alter table users add column if not exists reset_sent timestamptz;
-- sign-in codes by email, sent to code_email
alter table users add column if not exists mail_on boolean not null default false;
alter table users add column if not exists code_email text;
alter table users add column if not exists mail_to text;   -- where the last code went
alter table users add column if not exists mail_code text; -- hashed
alter table users add column if not exists mail_tries int not null default 0;
alter table users add column if not exists mail_at timestamptz;
do $$ begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = current_schema() and table_name = 'users' and column_name = 'demo'
  ) then
    -- demo: fictional people, and everyone added by the public demo admin. That admin can manage only these.
    alter table users add column demo boolean not null default false;
    update users set demo = true where shared or email like '%@rollbook.test';
    alter table users add column totp_secret text;            -- encrypted, see twostep.js
    alter table users add column totp_on boolean not null default false;
    alter table users add column totp_step bigint not null default 0; -- last code used, so none works twice
    alter table users add column recovery_codes text[] not null default '{}'; -- hashed
    create table sign_ins (
      id serial primary key,
      user_id int references users(id) on delete cascade,
      email_hash text not null,
      ok boolean not null,
      device text not null,
      at timestamptz not null default now()
    );
    create index on sign_ins (email_hash, at);
  end if;
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = current_schema() and table_name = 'assessments' and column_name = 'max_attempts'
  ) then
    alter table assessments add column max_attempts int not null default 1 check (max_attempts between 1 and 5);
    alter table assessments add column guard boolean not null default false;  -- full screen, and no copying
    -- A student may sit a test more than once if the instructor allows it. The best paper counts.
    alter table attempts drop constraint attempts_assessment_id_student_id_key;
    alter table attempts add column attempt_no int not null default 1;
    -- exactly one per student and test, see recount()
    alter table attempts add column counts boolean not null default true;
    alter table attempts add column voided boolean not null default false;
    alter table attempts add column review text check (review in ('cleared','cancelled'));
    alter table attempts add column review_note text;
    alter table attempts add column reviewed_by int references users(id) on delete set null;
    -- random mark of the browser that opened the paper, hashed
    alter table attempts add column device text;
    alter table attempts add unique (assessment_id, student_id, attempt_no);
    create unique index one_open_paper on attempts (assessment_id, student_id) where submitted_at is null;
    create unique index one_paper_counts on attempts (assessment_id, student_id) where counts;
    create table extra_attempts ( -- one more chance for one student, for example after a power cut
      assessment_id int not null references assessments(id) on delete cascade,
      student_id int not null references users(id) on delete cascade,
      extra int not null default 1,
      primary key (assessment_id, student_id)
    );
    create table attempt_events ( -- what the test page noticed: see integrity.js
      id serial primary key,
      attempt_id int not null references attempts(id) on delete cascade,
      kind text not null,
      seconds int,
      at timestamptz not null default now()
    );
    create index on attempt_events (attempt_id);
    -- how far a note was read
    alter table material_views add column pct int not null default 0 check (pct between 0 and 100);
    update material_views set pct = 100;
    drop view topic_scores; drop view assessment_state;
-- Where each assessment is in its life, and whether students may see answers.
create view assessment_state as
select a.*,
  case when a.status = 'draft' then 'draft'
       when now() < a.opens_at then 'scheduled'
       when now() < a.closes_at then 'open'
       else 'closed' end as phase,
  (a.status = 'published' and now() >= a.closes_at and
    (a.released_at is not null or a.release_mode = 'on_close')) as released,
  (select count(*)::int from assessment_questions x where x.assessment_id = a.id) as question_count,
  (select coalesce(sum(marks),0)::int from assessment_questions x where x.assessment_id = a.id) as total_marks
from assessments a;

-- Every topic percentage in the product comes from this one view.
-- Unanswered questions count as wrong. Negative marks do not lower topic mastery.
create view topic_scores as
select t.student_id, s.course_id, s.id as assessment_id, s.released, t.submitted_at,
  q.topic_id,
  sum(aq.marks)::int as marks,
  sum(case when an.is_correct then aq.marks else 0 end)::int as earned,
  count(*)::int as asked,
  count(*) filter (where an.is_correct)::int as correct
from attempts t
join assessment_state s on s.id = t.assessment_id
join assessment_questions aq on aq.assessment_id = s.id
join questions q on q.id = aq.question_id
left join answers an on an.attempt_id = t.id and an.question_id = q.id
where t.submitted_at is not null and t.counts
group by t.student_id, s.course_id, s.id, s.released, t.submitted_at, q.topic_id;
  end if;
  if to_regclass(current_schema() || '.batches') is null then
    create table batches ( -- sections of a course, such as Morning and Evening
      id serial primary key,
      course_id int not null references courses(id) on delete cascade,
      name text not null,
      unique (course_id, name)
    );
    alter table enrollments add column batch_id int references batches(id) on delete set null;
    create table class_sessions (
      id serial primary key,
      course_id int not null references courses(id) on delete cascade,
      batch_id int references batches(id) on delete cascade,   -- null: the whole course
      title text not null,
      starts_at timestamptz not null,
      duration_min int not null check (duration_min between 10 and 480),
      place text not null default '',      -- a room
      link text,                           -- or a meeting address
      created_by int references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index on class_sessions (course_id, starts_at);
    create table attendance (
      session_id int not null references class_sessions(id) on delete cascade,
      student_id int not null references users(id) on delete cascade,
      status text not null check (status in ('present','late','absent','excused')),
      marked_by int references users(id) on delete set null,
      marked_at timestamptz not null default now(),
      primary key (session_id, student_id)
    );
    create index on attendance (student_id);
    create table assignments (
      id serial primary key,
      course_id int not null references courses(id) on delete cascade,
      batch_id int references batches(id) on delete cascade,
      topic_id int references topics(id) on delete set null,
      title text not null,
      body text not null default '',
      max_marks int not null check (max_marks between 1 and 100),
      due_at timestamptz not null,
      allow_late boolean not null default true,
      created_by int references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index on assignments (course_id, due_at);
    create table submissions (
      id serial primary key,
      assignment_id int not null references assignments(id) on delete cascade,
      student_id int not null references users(id) on delete cascade,
      body text not null default '',
      link text,
      file_name text,
      mime text,
      file_data bytea,
      submitted_at timestamptz not null default now(),
      marks double precision check (marks >= 0),
      feedback text not null default '',
      marked_by int references users(id) on delete set null,
      marked_at timestamptz,
      unique (assignment_id, student_id)
    );
    create index on submissions (student_id);
    create table polls (
      id serial primary key,
      course_id int not null references courses(id) on delete cascade,
      question text not null,
      options jsonb not null check (jsonb_array_length(options) between 2 and 6),
      closes_at timestamptz not null,
      created_by int references users(id) on delete set null,
      created_at timestamptz not null default now()
    );
    create index on polls (course_id);
    create table poll_votes ( -- one vote each; staff see totals, never who chose what
      poll_id int not null references polls(id) on delete cascade,
      student_id int not null references users(id) on delete cascade,
      choice int not null check (choice between 0 and 5),
      primary key (poll_id, student_id)
    );
    create table bin ( -- deleted materials and announcements, so that an admin can put them back
      id serial primary key,
      kind text not null check (kind in ('material','announcement')),
      course_id int not null references courses(id) on delete cascade,
      title text not null,
      data jsonb not null,
      deleted_by int references users(id) on delete set null,
      deleted_at timestamptz not null default now()
    );
  end if;
  if to_regclass(current_schema() || '.departments') is null then
    -- The college: departments have sections, sections have students, and a teacher is chosen for each subject of each section.
    create table departments (
      id serial primary key,
      school text not null,              -- School of Engineering, School of Allied Health Sciences
      code text not null unique,
      name text not null unique,
      created_at timestamptz not null default now()
    );
    create table sections (
      id serial primary key,
      department_id int not null references departments(id) on delete cascade,
      name text not null,                -- Alpha, Beta, Gamma
      year int not null default 1 check (year between 1 and 6),
      unique (department_id, name)
    );
    -- An admin without a department is a main admin. With one, they are the head of that department.
    alter table users add column department_id int references departments(id) on delete set null;
    alter table users add column section_id int references sections(id) on delete set null;
    create index on users (section_id);
    alter table courses add column department_id int references departments(id) on delete set null;
    -- A batch is now "this subject, taught to this section, by this teacher".
    alter table batches add column section_id int references sections(id) on delete cascade;
    alter table batches add column instructor_id int references users(id) on delete set null;
    alter table batches add unique (course_id, section_id);
    create index on batches (instructor_id);
    create index on enrollments (batch_id);
    update batches b set instructor_id = c.instructor_id from courses c where c.id = b.course_id;
    create table assessment_batches (    -- who a test is for. No rows: everyone in the course
      assessment_id int not null references assessments(id) on delete cascade,
      batch_id int not null references batches(id) on delete cascade,
      primary key (assessment_id, batch_id)
    );
    alter table announcements add column batch_id int references batches(id) on delete cascade;
    alter table polls add column batch_id int references batches(id) on delete cascade;
    alter table doubts add column batch_id int references batches(id) on delete set null;
    update doubts d
    set batch_id = e.batch_id
    from enrollments e
    where e.course_id = d.course_id and e.student_id = d.author_id;
  end if;
end $$;

-- Who may see what. Every route asks these functions, so the rule for a person is written in one place.
-- uid is always the person who is asking.

-- All sections of a course: main admins, the head of its department, and a teacher who has the whole course.
create or replace function whole_course(uid int, cid int) returns boolean language sql stable as $f$
  select exists (select 1 from users u, courses c where u.id = uid and c.id = cid and
    (
      (u.role = 'admin' and (u.department_id is null or u.department_id = c.department_id))
        or (u.role in ('instructor','admin') and c.instructor_id = uid)
    )) $f$;
create or replace function sees_course(uid int, cid int) returns boolean language sql stable as $f$
  select whole_course(uid, cid) or exists (select 1 from batches b where b.course_id = cid and b.instructor_id = uid)
    or exists (select 1 from enrollments e where e.course_id = cid and e.student_id = uid) $f$;
-- Something made for one section. A null batch means it is for the whole course.
create or replace function sees_batch(uid int, cid int, bid int) returns boolean language sql stable as $f$
  select case when bid is null then sees_course(uid, cid) else whole_course(uid, cid)
    or exists (select 1 from batches b where b.id = bid and b.instructor_id = uid)
    or exists (select 1 from enrollments e where e.course_id = cid and e.student_id = uid and e.batch_id = bid) end $f$;
-- One student's marks and work in one course. only_batch narrows it down to one section; 0 means all.
create
  or replace function sees_seat(
    uid int, cid int, sid int, only_batch int default 0
  ) returns boolean language sql stable as $f$
  select (
    uid = sid or whole_course(uid, cid)
      or exists (
        select 1
        from enrollments e
        join batches b on b.id = e.batch_id
        where e.course_id = cid and e.student_id = sid and b.instructor_id = uid
      )
  )
    and (
      only_batch = 0
        or exists (
          select 1
          from enrollments e
          where e.course_id = cid and e.student_id = sid and e.batch_id = only_batch
        )
    ) $f$;
create or replace function test_for(aid int, bid int) returns boolean language sql stable as $f$
  select not exists (select 1 from assessment_batches x where x.assessment_id = aid)
    or exists (select 1 from assessment_batches x where x.assessment_id = aid and x.batch_id = bid) $f$;
create or replace function sees_test(uid int, aid int) returns boolean language sql stable as $f$
  select exists (select 1 from assessments a where a.id = aid and case when exists (select 1 from assessment_batches x where x.assessment_id = aid)
    then exists (
      select 1
      from assessment_batches x
      where x.assessment_id = aid and sees_batch(uid, a.course_id, x.batch_id)
    ) else sees_course(uid, a.course_id) end) $f$;
-- Which people an admin manages. The public demo admins reach fictional people only.
create or replace function sees_person(uid int, pid int) returns boolean language sql stable as $f$
  select exists (
    select 1
    from users a, users p
    where a.id = uid and p.id = pid and a.role = 'admin' and (p.demo or not a.shared)
      and (a.department_id is null or a.department_id = p.department_id)
  ) $f$;
-- Who stands in front of the class. An admin may teach too, and sees more than that, so this is asked separately.
-- Without a section, or with a null one, it is about the course as a whole.
create or replace function teaches_in(uid int, cid int, bid int default null) returns boolean language sql stable as $f$
  select exists (select 1 from courses c where c.id = cid and c.instructor_id = uid)
    or exists (
      select 1
      from batches b
      where b.course_id = cid and b.instructor_id = uid and (bid is null or b.id = bid)
    ) $f$;
create or replace function is_teacher(pid int) returns boolean language sql stable as $f$
  select exists (select 1 from users p where p.id = pid and (p.role = 'instructor'
    or (p.role = 'admin' and exists (select 1 from courses c where not c.archived and teaches_in(pid, c.id))))) $f$;
-- The teacher a student has, or all teachers of a course for staff.
create or replace function teachers_of(uid int, cid int) returns text language sql stable as $f$
  select coalesce((select u.name from enrollments e join batches b on b.id = e.batch_id join users u on u.id = b.instructor_id where e.course_id = cid and e.student_id = uid),
    (
      select string_agg(distinct u.name, ', ')
      from batches b
      join users u on u.id = b.instructor_id
      where b.course_id = cid and sees_batch(uid, cid, b.id)
        and not exists (select 1 from enrollments e where e.course_id = cid and e.student_id = uid)
    ),
    (select u.name from courses c join users u on u.id = c.instructor_id where c.id = cid)) $f$;
-- was the student emailed about this course?
alter table enrollments add column if not exists told boolean not null default true;
alter table enrollments alter column told set default false;
alter table attempts add column if not exists score_was double precision; -- the marks before an instructor changed them
alter table attempts add column if not exists marks_note text;
-- [{ text, marks, guide }]; empty for one free task
alter table assignments add column if not exists questions jsonb not null default '[]';
alter table submissions add column if not exists answers jsonb not null default '[]'; -- one text for each question
alter table submissions add column if not exists points jsonb; -- marks for each question
do $f$ begin
  if not exists (
    select 1
    from information_schema.columns
    where table_name='batches' and column_name='told_to' and table_schema=current_schema()
  ) then
    alter table batches add column told_to int; alter table courses add column told_to int;
    update batches set told_to=instructor_id; update courses set told_to=instructor_id;
  end if;
end $f$;

-- Kinds of questions. single: one right option (correct). multi: several right options (key is [0,2]). number: key is { value, within }.
alter table questions add column if not exists kind text not null default 'single';
alter table questions add column if not exists key jsonb;
alter table questions alter column correct drop not null;
alter table questions drop constraint if exists questions_options_check;
alter table questions drop constraint if exists questions_correct_check;
alter table questions drop constraint if exists questions_answer_fits;
alter table questions add constraint questions_answer_fits check (coalesce(case kind
  when 'single' then jsonb_array_length(options) between 2 and 6
    and correct between 0 and jsonb_array_length(options) - 1
  when 'multi' then jsonb_array_length(options) between 3 and 6 and jsonb_typeof(key) = 'array'
  when 'number' then jsonb_array_length(options) = 0 and jsonb_typeof(key->'value') = 'number' end, false));
-- the teacher chooses the time, up to a whole day
alter table assessments drop constraint if exists assessments_duration_min_check;
alter table assessments add constraint assessments_duration_min_check check (duration_min between 1 and 1440);
alter table answers drop constraint if exists answers_chosen_check;
-- the answer to a multi ([0,2]) or number (3.5) question
alter table answers add column if not exists reply jsonb;
-- how long this question was on the screen
alter table answers add column if not exists seconds int not null default 0;
alter table practice_answers alter column chosen drop not null;
alter table practice_answers add column if not exists reply jsonb;
-- One place decides what is right. Tests, practice and the sample data all ask it.
create
  or replace function is_right(
    kind text, correct int, key jsonb, chosen int, reply jsonb
  ) returns boolean language sql immutable as $f$
  select coalesce(case kind when 'single' then chosen = correct when 'multi' then reply @> key and reply <@ key
    when 'number' then abs(
      (reply #>> '{}')::float8 - (key->>'value')::float8
    ) <= coalesce((key->>'within')::float8, 0) + 1e-9 end,
      false) $f$;
-- The share of a question with several right options that was found, as long as nothing wrong was ticked.
create or replace function share_right(kind text, key jsonb, reply jsonb) returns float8 language sql immutable as $f$
  select coalesce(
    case
      when kind = 'multi'
        then case when reply <@ key then jsonb_array_length(reply)::float8 / jsonb_array_length(key) end
    end,
      0
  ) $f$;

-- marks for a part of the right options
alter table assessments add column if not exists partial boolean not null default false;
-- each student gets this many of the questions
alter table assessments add column if not exists draw int check (draw between 1 and 100);
-- said aloud in the room; needed to start
alter table assessments add column if not exists entry_code text;
-- one question at a time, no way back
alter table assessments add column if not exists one_way boolean not null default false;
alter table assessments add column if not exists calculator boolean not null default false;
-- one_way: which question is open now
alter table attempts add column if not exists place int not null default 0;

drop view if exists topic_scores; drop view if exists assessment_state;
-- Where each assessment is in its life, and whether students may see answers. question_count is what one student gets.
create view assessment_state as
select a.*,
  case when a.status = 'draft' then 'draft'
       when now() < a.opens_at then 'scheduled'
       when now() < a.closes_at then 'open'
       else 'closed' end as phase,
  (a.status = 'published' and now() >= a.closes_at and
    (a.released_at is not null or a.release_mode = 'on_close')) as released,
  (select least(a.draw, count(*))::int from assessment_questions x where x.assessment_id = a.id) as question_count,
  (select count(*)::int from assessment_questions x where x.assessment_id = a.id) as pool_count,
  (
    select coalesce(case when a.draw < count(*) then a.draw * max(marks) else sum(marks) end, 0)::int
    from assessment_questions x
    where x.assessment_id = a.id
  ) as total_marks
from assessments a;

-- Every topic percentage in the product comes from this one view. It counts the questions this student got.
-- Unanswered questions count as wrong. Negative marks do not lower topic mastery.
create view topic_scores as
select t.student_id, s.course_id, s.id as assessment_id, s.released, t.submitted_at,
  q.topic_id,
  sum(aq.marks)::int as marks,
  sum(case when an.is_correct then aq.marks else 0 end)::int as earned,
  count(*)::int as asked,
  count(*) filter (where an.is_correct)::int as correct
from attempts t
join assessment_state s on s.id = t.assessment_id
join answers an on an.attempt_id = t.id
join assessment_questions aq on aq.assessment_id = s.id and aq.question_id = an.question_id
join questions q on q.id = an.question_id
where t.submitted_at is not null and t.counts
group by t.student_id, s.course_id, s.id, s.released, t.submitted_at, q.topic_id;

-- Written work that looks the same. The app only finds it; a person decides.
alter table submissions add column if not exists file_text text not null default ''; -- what could be read in the file
create table if not exists work_matches (
  id serial primary key,
  a int not null references submissions(id) on delete cascade,
  b int not null references submissions(id) on delete cascade,
  pct int not null check (pct between 0 and 100),
  why text not null default 'text' check (why in ('text','file','link')),
  found_at timestamptz not null default now(),
  decision text check (decision in ('fine','copied')),
  note text,
  decided_by int references users(id) on delete set null,
  decided_at timestamptz,
  unique (a, b),
  check (a < b)
);
create index if not exists work_matches_b on work_matches (b);
-- what the main admin sets on the System page. Secrets are encrypted, see twostep.js
create table if not exists settings (
  id text primary key,
  value text not null,
  hint text not null default '',
  changed_by int references users(id) on delete set null,
  changed_at timestamptz not null default now()
);
-- A section belongs to a year of a department, so each year can have its own Alpha.
-- has it been given the usual ones? See years.js
alter table departments add column if not exists usual_sections boolean not null default false;
alter table sections drop constraint if exists sections_department_id_name_key;
do $f$ begin
  if not exists (
    select 1
    from pg_constraint
    where conname='sections_one_name' and connamespace=current_schema()::regnamespace
  ) then
    alter table sections add constraint sections_one_name unique (department_id, year, name);
  end if;
end $f$;
create or replace function year_name(y int) returns text language sql immutable as $f$
select y || case y when 1 then 'st' when 2 then 'nd' when 3 then 'rd' else 'th' end || ' year' $f$;
create or replace function section_name(sid int) returns text language sql stable as $f$
select name || ', ' || year_name(year)
from sections
where id = sid $f$;
-- Alpha, Beta, Gamma, Delta, Sigma, then all others by name.
create or replace function section_order(n text) returns text language sql immutable as $f$
select coalesce(
  array_position(array['alpha','beta','gamma','delta','sigma'], lower(n))::text, '9' || lower(n)
) $f$;
create table if not exists ended_sessions ( -- signed out before their time was over, so a copy of one is worth nothing
  id text primary key,
  until timestamptz not null
);
create table if not exists moves ( -- a student's change of section or a teacher's change of department, with the reason
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  from_place text not null,
  to_place text not null,
  reason text not null,
  by_id int references users(id) on delete set null,
  at timestamptz not null default now()
);
create table if not exists timetable ( -- one hour of a section's week
  id serial primary key,
  section_id int not null references sections(id) on delete cascade,
  day int not null check (day between 1 and 6), -- Monday to Saturday
  period int not null check (period between 1 and 7),
  course_id int not null references courses(id) on delete cascade,
  room text not null default '',
  unique (section_id, day, period)
);
create table if not exists feedback ( -- what a student thinks of a course; names are never shown with it
  id serial primary key,
  course_id int not null references courses(id) on delete cascade,
  student_id int not null references users(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text not null default '',
  unique (course_id, student_id)
);
create table if not exists reminders ( -- emails about a deadline that went out, so that none goes twice
  id serial primary key,
  kind text not null check (kind in ('assessment','work')),
  ref_id int not null,
  student_id int not null references users(id) on delete cascade,
  unique (kind, ref_id, student_id)
);
`;
