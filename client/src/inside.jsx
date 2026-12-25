import { Fragment, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  Activity as Pulse,
  BookOpen,
  Building2,
  CalendarDays,
  ChartColumn,
  FileChartColumn,
  House,
  Menu,
  PencilLine,
  Presentation,
  Star,
  Table2,
  RotateCcw,
  ScanSearch,
  ScrollText,
  Trash2,
  Users,
} from 'lucide-react';
import './app.css';
import { UserCtx, Logo } from './session.jsx';
import { Avatar } from './ui.jsx';
import { ahead } from './api.js';
import { Elsewhere, OfflineBar, Safety, Starting } from './pages/Oops.jsx';
import { LiveUpdates } from './live.jsx';
import Topbar from './topbar.jsx';
import { toTop } from './scroll.jsx';
import Legal from './pages/Legal.jsx';
import { SetPassword } from './pages/Login.jsx';
import Verify from './pages/Certificate.jsx';
import Calendar from './pages/Calendar.jsx';
import Account from './pages/Account.jsx';
import Live from './pages/Live.jsx';
import { DoubtPage } from './pages/Doubts.jsx';
import { StudentHome, Progress } from './pages/Student.jsx';
import Exam from './pages/Exam.jsx';
import Result from './pages/Result.jsx';
import Practice, { Review } from './pages/Practice.jsx';
import { CourseList, CoursePage, MaterialPage } from './pages/Courses.jsx';
import { TeachHome, StudentRecord } from './pages/Teach.jsx';
import AssessmentsPage from './pages/Assessments.jsx';
import TestReport from './pages/TestReport.jsx';
import Notifications from './pages/Notifications.jsx';
import Activity from './pages/Activity.jsx';
import Reports from './pages/Reports.jsx';
import { DepartmentPage, Departments } from './pages/Departments.jsx';
import SectionPage from './pages/Section.jsx';
import { AdminHome, People, AdminCourses } from './pages/Admin.jsx';
import { Bin, Profile, System } from './pages/AdminTools.jsx';
import { Attendance, ClassesPage } from './pages/Classes.jsx';
import { AssignmentPage } from './pages/Assignments.jsx';
import Checks from './pages/Checks.jsx';
import { Feedback, ReportCard, Timetable } from './pages/Campus.jsx';
import { NewForYou } from './popup.jsx';

// Everything after signing in. It is loaded separately, so that the front page and the sign-in page stay small.
const HOME = (l) => ['/', l, House],
  COURSES = ['/courses', 'Courses', BookOpen],
  CLASSES = ['/classes', 'Classes', Presentation],
  WORK = ['/assessments', 'Assessments', PencilLine],
  CALENDAR = ['/calendar', 'Calendar', CalendarDays],
  REPORTS = ['/reports', 'Reports', FileChartColumn],
  CHECKS = ['/checks', 'To check', ScanSearch],
  WEEK = ['/timetable', 'Timetable', Table2],
  SAID = ['/feedback', 'Feedback', Star];
const NAV = {
  student: [
    ['Learn', [HOME('Today'), COURSES, CLASSES, WEEK, CALENDAR]],
    ['Work', [WORK, ['/review', 'Review', RotateCcw]]],
    ['You', [['/progress', 'Progress', ChartColumn], SAID]],
  ],
  instructor: [
    ['Teach', [HOME('Desk'), COURSES, CLASSES, WEEK, WORK, CALENDAR]],
    ['Follow up', [CHECKS, REPORTS, SAID]],
  ],
  admin: [
    [
      'College',
      [
        HOME('Overview'),
        ['/departments', 'Departments', Building2],
        ['/people', 'People', Users],
        ['/manage-courses', 'Courses', BookOpen],
      ],
    ],
    ['Teaching', [CLASSES, WEEK, WORK, CHECKS, REPORTS, SAID]],
    [
      'Administration',
      [
        ['/activity', 'Activity', ScrollText],
        ['/bin', 'Recycle bin', Trash2],
        ['/system', 'System', Pulse],
      ],
    ],
  ],
};
/** A department admin gets the own department instead of the list, and nothing that concerns the whole server. */
const navFor = (u) =>
  u.role !== 'admin' || u.main
    ? NAV[u.role]
    : NAV.admin.map(([g, links]) => [
        g === 'College' ? 'Department' : g,
        links
          .filter(([to]) => to !== '/system')
          .map(([to, l, I]) =>
            to === '/departments' ? [`/departments/${u.department.id}`, 'Sections', I] : [to, l, I],
          ),
      ]);
const roleOf = (u) =>
  u.role === 'admin'
    ? u.main
      ? 'Main admin'
      : `Head of ${u.department.code}`
    : u.role === 'student'
      ? [u.department?.code, u.section].filter(Boolean).join(' ') || 'Student'
      : (u.department?.name ?? 'Instructor');
/** What the pages in the menu ask for first. It is fetched quietly after signing in. */
const FIRST = {
  student: () => [
    '/me/dashboard',
    '/today',
    '/me/tests',
    '/assignments',
    '/courses?search=',
    '/classes',
    '/me/calendar',
    '/me/growth',
  ],
  instructor: () => [
    '/teach/dashboard',
    '/today',
    '/assessments',
    '/assignments',
    '/courses?search=',
    '/courses?brief=yes',
    '/courses',
    '/classes',
    '/me/calendar',
    '/checks',
    '/reports/tests?course=&search=&from=&to=',
  ],
  admin: (u) => [
    '/admin/overview?department=',
    '/admin/departments',
    ...(u.main ? ['/admin/system'] : [`/admin/departments/${u.department.id}`]),
    ...['instructor', 'student', 'admin'].map((r) => `/admin/users?status=&search=&department=&section=&role=${r}`),
    '/courses?search=&archived=&department=',
    '/courses?brief=yes',
    '/courses',
    '/assessments',
    '/assignments',
    '/classes',
    '/checks',
    '/reports/tests?course=&search=&from=&to=',
    '/reports/watch',
    '/admin/activity?role=&area=&day=&search=',
    '/admin/bin',
  ],
};
function Shell({ user, onLogout, theme, setTheme, children }) {
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    toTop();
    setMenu(false);
  }, [pathname]);
  useEffect(() => {
    if (!menu) return;
    const key = (e) => {
      if (e.key === 'Escape') setMenu(false);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [menu]);
  const at = useRef(pathname);
  at.current = pathname;
  useEffect(() => {
    let left = false;
    const t = setTimeout(
      () =>
        ahead(
          [...FIRST[user.role](user), '/auth/config', '/me/account', '/me/security', '/me/notifications'],
          () => left || at.current.startsWith('/exam/'),
        ),
      1200,
    );
    return () => {
      left = true;
      clearTimeout(t);
    };
  }, [user.id, user.role]);
  // The live line stays open when a test begins, but nothing pops up over the paper.
  const exam = /^\/exam\//.test(pathname);
  if (exam)
    return (
      <>
        <LiveUpdates quiet />
        {children}
      </>
    );
  return (
    <>
      <LiveUpdates />
      {user.role === 'student' && <NewForYou />}
      <div className="app">
        <a className="skip" href="#main">
          Skip to content
        </a>
        {menu && <button className="side-back" aria-label="Close menu" onClick={() => setMenu(false)} />}
        <aside className={`side no-print ${menu ? 'open' : ''}`} id="side" data-lenis-prevent>
          <Link to="/" aria-label="Marksense home">
            <Logo />
          </Link>
          <nav aria-label="Main">
            {navFor(user).map(([group, links]) => (
              <Fragment key={group}>
                <b>{group}</b>
                {links.map(([to, l, Icon]) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    className={({ isActive }) =>
                      isActive || (to === '/assessments' && pathname.startsWith('/assignments')) ? 'active' : undefined
                    }
                  >
                    <Icon size={18} aria-hidden="true" />
                    {l}
                  </NavLink>
                ))}
              </Fragment>
            ))}
          </nav>
          <Link className="side-me" to="/account">
            <Avatar name={user.name} />
            <span>
              <b>{user.name}</b>
              <small>{roleOf(user)}</small>
            </span>
          </Link>
        </aside>
        <div className="frame">
          <header className="bar no-print">
            <button
              className="menu-btn"
              aria-label="Menu"
              aria-expanded={menu}
              aria-controls="side"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={21} />
            </button>
            <Topbar user={user} theme={theme} setTheme={setTheme} onLogout={onLogout} />
          </header>
          <main id="main">
            <OfflineBar />
            {/^\/(assessments|assignments)/.test(pathname) && <Starting />}
            <Safety at={pathname}>{children}</Safety>
          </main>
        </div>
      </div>
    </>
  );
}

export default function Inside({ user, onLogout, theme, setTheme }) {
  const s = user.role === 'student',
    a = user.role === 'admin';
  return (
    <UserCtx.Provider value={user}>
      <BrowserRouter>
        <Shell user={user} onLogout={onLogout} theme={theme} setTheme={setTheme}>
          <Routes>
            <Route path="/" element={s ? <StudentHome /> : a ? <AdminHome /> : <TeachHome />} />
            <Route path="/courses" element={<CourseList />} />
            <Route path="/courses/:id" element={<CoursePage />} />
            <Route path="/classes" element={<ClassesPage />} />
            <Route path="/assessments" element={<AssessmentsPage />} />
            <Route path="/assignments" element={<Navigate to="/assessments?kind=written" replace />} />
            <Route path="/tests" element={<Navigate to="/assessments" replace />} />
            <Route path="/assignments/:id" element={<AssignmentPage />} />
            <Route path="/materials/:id" element={<MaterialPage />} />
            {s && (
              <>
                <Route path="/progress" element={<Progress />} />
                <Route path="/exam/:id" element={<Exam />} />
                <Route path="/results/:id" element={<Result />} />
                <Route path="/practice/:topicId" element={<Practice />} />
                <Route path="/review" element={<Review />} />
              </>
            )}
            {!s && (
              <>
                <Route path="/assessments/new" element={<AssessmentsPage make="new" />} />
                <Route path="/assessments/:id/edit" element={<AssessmentsPage make="edit" />} />
                <Route path="/assessments/:id" element={<TestReport />} />
                <Route path="/assessments/:id/live" element={<Live />} />
                <Route path="/courses/:courseId/students/:sid" element={<StudentRecord />} />
                <Route path="/papers/:id" element={<Result staff />} />
                <Route path="/reports" element={<Reports />} />
                <Route path="/checks" element={<Checks />} />
                <Route path="/classes/:id" element={<Attendance />} />
              </>
            )}
            {a && (
              <>
                <Route path="/people" element={<People />} />
                {user.main && <Route path="/departments" element={<Departments />} />}
                <Route path="/departments/:id" element={<DepartmentPage />} />
                <Route path="/departments/:id/sections/:sid" element={<SectionPage />} />
                <Route path="/manage-courses" element={<AdminCourses />} />
                <Route path="/activity" element={<Activity />} />
                <Route path="/people/:id" element={<Profile />} />
                <Route path="/bin" element={<Bin />} />
                {user.main && <Route path="/system" element={<System />} />}
              </>
            )}
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/timetable" element={<Timetable />} />
            <Route path="/feedback" element={<Feedback />} />
            <Route path="/report-card/:id" element={<ReportCard />} />
            <Route path="/doubts/:id" element={<DoubtPage />} />
            <Route path="/verify" element={<Verify framed />} />
            <Route path="/verify/:code" element={<Verify framed />} />
            <Route path="/account" element={<Account />} />
            {['privacy', 'terms', 'cookies'].map((p) => (
              <Route key={p} path={`/${p}`} element={<Legal page={p} framed />} />
            ))}
            {['/login', '/forgot-password'].map((p) => (
              <Route key={p} path={p} element={<Navigate to="/" replace />} />
            ))}
            <Route path="/set-password" element={<SetPassword />} />
            <Route path="*" element={<Elsewhere />} />
          </Routes>
        </Shell>
      </BrowserRouter>
    </UserCtx.Provider>
  );
}
