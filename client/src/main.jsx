import { Fragment, StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Activity as Pulse, BookOpen, Building2, CalendarDays, ChartColumn, FileChartColumn, House, Menu, PencilLine, Presentation, RotateCcw, ScrollText, Trash2, Users } from 'lucide-react';
import '@fontsource-variable/host-grotesk/index.css';
import '@fontsource-variable/azeret-mono/index.css';
import './styles.css';
import './public.css';
import './app.css';
import { stranger, forget, api, post } from './api.js';
import { Logo, UserCtx } from './session.jsx';
import { Avatar, ToastHost, Waking } from './ui.jsx';
import { OfflineBar, Oops, Safety, exists } from './pages/Oops.jsx';
import { LiveUpdates } from './live.jsx';
import Topbar from './topbar.jsx';
import { SmoothScroll, toTop } from './scroll.jsx';
import Calendar from './pages/Calendar.jsx';
import Account from './pages/Account.jsx';
import Legal, { LegalLinks } from './pages/Legal.jsx';
import Landing from './pages/Landing.jsx';
import Login, { FirstPassword, ForgotPassword, SetPassword } from './pages/Login.jsx';
import Verify from './pages/Certificate.jsx';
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
import { AdminHome, People, AdminCourses } from './pages/Admin.jsx';
import { Bin, Profile, System } from './pages/AdminTools.jsx';
import { Attendance, ClassesPage } from './pages/Classes.jsx';
import { AssignmentPage } from './pages/Assignments.jsx';
import { NewForYou } from './popup.jsx';

const HOME = (l) => ['/', l, House], COURSES = ['/courses', 'Courses', BookOpen], CLASSES = ['/classes', 'Classes', Presentation], WORK = ['/assessments', 'Assessments', PencilLine], CALENDAR = ['/calendar', 'Calendar', CalendarDays], REPORTS = ['/reports', 'Reports', FileChartColumn];
const NAV = {
  student: [['Learn', [HOME('Today'), COURSES, CLASSES, CALENDAR]], ['Work', [WORK, ['/review', 'Review', RotateCcw]]], ['You', [['/progress', 'Progress', ChartColumn]]]],
  instructor: [['Teach', [HOME('Desk'), COURSES, CLASSES, WORK, CALENDAR]], ['Follow up', [REPORTS]]],
  admin: [['College', [HOME('Overview'), ['/departments', 'Departments', Building2], ['/people', 'People', Users], ['/manage-courses', 'Courses', BookOpen]]], ['Teaching', [CLASSES, WORK, REPORTS]], ['Administration', [['/activity', 'Activity', ScrollText], ['/bin', 'Recycle bin', Trash2], ['/system', 'System', Pulse]]]],
};
/** A department admin gets the own department instead of the list, and nothing that concerns the whole server. */
const navFor = (u) => (u.role !== 'admin' || u.main ? NAV[u.role] : NAV.admin.map(([g, links]) => [g === 'College' ? 'Department' : g, links.filter(([to]) => to !== '/system').map(([to, l, I]) => (to === '/departments' ? [`/departments/${u.department.id}`, 'Sections', I] : [to, l, I]))]));
const roleOf = (u) => (u.role === 'admin' ? (u.main ? 'Main admin' : `Head of ${u.department.code}`) : u.role === 'student' ? [u.department?.code, u.section].filter(Boolean).join(' ') || 'Student' : u.department?.name ?? 'Instructor');
/** Every address without a page of its own: the sign-in page for visitors, 403 for another role, 404 for a wrong address. */
function Elsewhere({ login }) {
  const known = exists(useLocation().pathname);
  return login ? (known ? login : <Oops full />) : <Oops kind={known ? 403 : 404} />;
}
function Shell({ user, onLogout, theme, setTheme, children }) {
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => { toTop(); setMenu(false); }, [pathname]);
  useEffect(() => { if (!menu) return; const key = (e) => { if (e.key === 'Escape') setMenu(false); }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [menu]);
  // The live line stays open when a test begins, but nothing pops up over the paper.
  const exam = /^\/exam\//.test(pathname);
  if (exam) return <><LiveUpdates quiet />{children}</>;
  return <><LiveUpdates />{user.role === 'student' && <NewForYou />}<div className="app"><a className="skip" href="#main">Skip to content</a>
    {menu && <button className="side-back" aria-label="Close menu" onClick={() => setMenu(false)} />}
    <aside className={`side no-print ${menu ? 'open' : ''}`} id="side" data-lenis-prevent><Link to="/" aria-label="Marksense home"><Logo /></Link>
      <nav aria-label="Main">{navFor(user).map(([group, links]) => <Fragment key={group}><b>{group}</b>{links.map(([to, l, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive || (to === '/assessments' && pathname.startsWith('/assignments')) ? 'active' : undefined)}><Icon size={18} aria-hidden="true" />{l}</NavLink>)}</Fragment>)}</nav><Link className="side-me" to="/account"><Avatar name={user.name} /><span><b>{user.name}</b><small>{roleOf(user)}</small></span></Link></aside>
    <div className="frame"><header className="bar no-print"><button className="menu-btn" aria-label="Menu" aria-expanded={menu} aria-controls="side" onClick={() => setMenu(!menu)}><Menu size={21} /></button><Topbar user={user} theme={theme} setTheme={setTheme} onLogout={onLogout} /></header>
      <main id="main"><OfflineBar /><Safety at={pathname}>{children}</Safety><footer className="app-foot no-print"><LegalLinks /></footer></main></div></div></>;
}

document.documentElement.style.fontSize = localStorage.getItem('text-size') || '';
function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState(null);
  const [off, setOff] = useState(false); // an admin switched this account off
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  // The public pages have one look; the choice of dark colours applies after signing in.
  useEffect(() => { document.documentElement.dataset.theme = user ? theme : 'light'; }, [user, theme]);
  const chooseTheme = (t) => { localStorage.setItem('theme', t); setTheme(t); };
  // The first request may meet a server that is still waking up, so try for a while before giving up.
  const load = async () => {
    if (stranger()) return setUser(null);
    setError(null); setUser(undefined);
    for (let i = 0; ; i++) {
      try { return setUser(await api('/auth/me')); }
      catch (e) {
        if (e.status === 401) { forget(); setOff(e.need === 'inactive'); return setUser(null); }
        if (i === 30) return setError(e);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  useEffect(() => {
    load();
    const ended = (e) => { forget(); setOff(e.detail === 'inactive'); setUser(null); };
    // An admin changed this person's name, role or section, or the name of the department: the menus follow.
    const changed = (e) => { if (['you', 'college'].includes(e.detail.kind)) api('/auth/me').then(setUser, () => {}); };
    window.addEventListener('live', changed);
    window.addEventListener('session-ended', ended);
    return () => { window.removeEventListener('session-ended', ended); window.removeEventListener('live', changed); };
  }, []);
  useEffect(() => { if (!error) return; const t = setTimeout(load, 8000); return () => clearTimeout(t); }, [error]);
  if (error) return <BrowserRouter><Oops kind="offline" full><button className="btn primary" onClick={load}>Try again now</button></Oops></BrowserRouter>;
  if (user === undefined) return <p className="loading page" role="status">Opening Marksense… <Waking /></p>;
  if (off) return <BrowserRouter><Oops kind="inactive" full><button className="btn primary" onClick={() => { window.history.replaceState(null, '', '/login'); setOff(false); }}>Sign in with another account</button></Oops></BrowserRouter>;
  if (!user) return <BrowserRouter><Routes><Route path="/" element={<Landing />} />{['privacy', 'terms', 'cookies'].map((p) => <Route key={p} path={`/${p}`} element={<Legal page={p} />} />)}<Route path="/verify" element={<Verify />} /><Route path="/verify/:code" element={<Verify />} /><Route path="/forgot-password" element={<ForgotPassword />} /><Route path="/set-password" element={<SetPassword />} /><Route path="*" element={<Elsewhere login={<Login onLogin={setUser} />} />} /></Routes></BrowserRouter>;
  const logout = async () => { await post('/auth/logout').catch(() => {}); forget(); setUser(null); window.history.replaceState(null, '', '/'); };
  if (user.must_change_password) return <BrowserRouter><FirstPassword user={user} onLogout={logout} onDone={async () => setUser(await api('/auth/me'))} /></BrowserRouter>;
  const s = user.role === 'student', a = user.role === 'admin';
  return <UserCtx.Provider value={user}><BrowserRouter><Shell user={user} onLogout={logout} theme={theme} setTheme={chooseTheme}><Routes>
    <Route path="/" element={s ? <StudentHome /> : a ? <AdminHome /> : <TeachHome />} />
    <Route path="/courses" element={<CourseList />} />
    <Route path="/courses/:id" element={<CoursePage />} />
    <Route path="/classes" element={<ClassesPage />} /><Route path="/assessments" element={<AssessmentsPage />} /><Route path="/assignments" element={<Navigate to="/assessments?kind=written" replace />} /><Route path="/tests" element={<Navigate to="/assessments" replace />} /><Route path="/assignments/:id" element={<AssignmentPage />} />
    <Route path="/materials/:id" element={<MaterialPage />} />
    {s && <><Route path="/progress" element={<Progress />} /><Route path="/exam/:id" element={<Exam />} /><Route path="/results/:id" element={<Result />} /><Route path="/practice/:topicId" element={<Practice />} /><Route path="/review" element={<Review />} /></>}
    {!s && <><Route path="/assessments/new" element={<AssessmentsPage make="new" />} /><Route path="/assessments/:id/edit" element={<AssessmentsPage make="edit" />} /><Route path="/assessments/:id" element={<TestReport />} /><Route path="/assessments/:id/live" element={<Live />} />
      <Route path="/courses/:courseId/students/:sid" element={<StudentRecord />} /><Route path="/papers/:id" element={<Result staff />} /><Route path="/reports" element={<Reports />} /><Route path="/classes/:id" element={<Attendance />} /></>}
    {a && <><Route path="/people" element={<People />} />{user.main && <Route path="/departments" element={<Departments />} />}<Route path="/departments/:id" element={<DepartmentPage />} /><Route path="/manage-courses" element={<AdminCourses />} /><Route path="/activity" element={<Activity />} /><Route path="/people/:id" element={<Profile />} /><Route path="/bin" element={<Bin />} />{user.main && <Route path="/system" element={<System />} />}</>}
    <Route path="/notifications" element={<Notifications />} /><Route path="/calendar" element={<Calendar />} /><Route path="/doubts/:id" element={<DoubtPage />} /><Route path="/verify" element={<Verify framed />} /><Route path="/verify/:code" element={<Verify framed />} /><Route path="/account" element={<Account />} />
    {['privacy', 'terms', 'cookies'].map((p) => <Route key={p} path={`/${p}`} element={<Legal page={p} framed />} />)}
    {['/login', '/forgot-password'].map((p) => <Route key={p} path={p} element={<Navigate to="/" replace />} />)}
    <Route path="/set-password" element={<SetPassword />} />
    <Route path="*" element={<Elsewhere />} />
  </Routes></Shell></BrowserRouter></UserCtx.Provider>;
}
createRoot(document.getElementById('root')).render(<StrictMode><SmoothScroll /><ToastHost><Safety full><App /></Safety></ToastHost></StrictMode>);
