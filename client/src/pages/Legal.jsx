import { Link } from 'react-router-dom';
import { useLoad } from '../api.js';
import { Logo } from '../session.jsx';
import { Title } from '../ui.jsx';

const UPDATED = '24 December 2026';
const Contact = () => {
  const { data } = useLoad('/auth/config');
  return data?.contact ? <a href={`mailto:${data.contact}`}>{data.contact}</a> : <>your college admin</>;
};
const PAGES = {
  privacy: [
    'Privacy notice',
    () => (
      <>
        <p>
          Marksense is a demonstration project made for an internship assessment. The demo people, courses and results
          are fictional. If you sign in with your own account, this is what happens to your data.
        </p>
        <h2>What we collect and why</h2>
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Name and email, added by an admin, and a sign-in ID from Firebase</td>
              <td>To give you an account and recognise you</td>
            </tr>
            <tr>
              <td>Roll number and enrolled courses, added by an admin</td>
              <td>To show you the right courses</td>
            </tr>
            <tr>
              <td>Test answers, times and scores</td>
              <td>To mark tests, and to show your progress to you and your instructors</td>
            </tr>
            <tr>
              <td>
                During a test: leaving the page or full screen and for how long, copying, pasting and printing (not what
                you copied), and whether the paper was opened in a second browser
              </td>
              <td>
                To keep tests fair. Your instructor sees it and decides; nothing happens automatically. We do not use
                your camera, microphone or screen
              </td>
            </tr>
            <tr>
              <td>
                Answers of a class compared with each other, in tests and in written work, files and links included
              </td>
              <td>
                To notice papers with many identical mistakes, and work that was handed in twice. Only staff see this,
                and a person decides what it means
              </td>
            </tr>
            <tr>
              <td>Sign-ins: time, browser and system, right or wrong</td>
              <td>To show you where you are signed in and to stop guessing. Deleted after 90 days</td>
            </tr>
            <tr>
              <td>Attendance in your classes, and the written work you hand in with their marks and feedback</td>
              <td>For your record. Your instructors and admins see them, other students do not</td>
            </tr>
            <tr>
              <td>Your vote in a course poll</td>
              <td>To count it. Staff see totals only, never who chose what</td>
            </tr>
            <tr>
              <td>Your rating and comment on a course</td>
              <td>Staff see the average and the comments without names, once three students have answered</td>
            </tr>
            <tr>
              <td>Doubts and replies you post</td>
              <td>To answer them. Everyone in the course sees them with your name</td>
            </tr>
            <tr>
              <td>Practice answers, materials opened and how far you read them, private notes, study plans</td>
              <td>
                For recommendations, daily review, course progress, your streak and badges. Your instructors and admins
                see your progress and study days, never your private notes
              </td>
            </tr>
            <tr>
              <td>A log of important actions</td>
              <td>Security, and fair limits on AI use</td>
            </tr>
          </tbody>
        </table>
        <p>
          We do not collect your location, contacts or payment details. There is no advertising and no analytics
          tracking.
        </p>
        <h2>Who else handles it</h2>
        <ul>
          <li>
            <b>Google Firebase Authentication</b> keeps the password you choose. Our server passes it on to check it. A
            first password set by an admin is kept by our server, only in a scrambled form that nobody can read back.
          </li>
          <li>
            <b>Google Cloud Firestore</b> stores the data of this application, in Singapore. Only our server can open
            it.
          </li>
          <li>
            <b>Google Firebase Realtime Database</b> passes on the short notes that make pages update by themselves,
            such as “a result is out” and the name of the test. No marks, names or email addresses go through it.
          </li>
          <li>
            <b>Google reCAPTCHA</b>, where it is switched on, looks at how the sign-in page is used, to tell people from
            scripts. It runs on the sign-in pages only.
          </li>
          <li>
            <b>Brevo</b> delivers our emails: codes, password links and news from your courses. It receives your email
            address and the text of the email, never your marks.
          </li>
          <li>
            <b>The hosting providers</b>, Render and Google, run the application. They are outside India.
          </li>
          <li>
            <b>The AI provider</b> (Google Gemini, when it is switched on) receives course material, files an instructor
            gives it to write questions from, and the questions you ask about a material. On its free plan Google may
            use this text to improve its products, so instructors should not give it anything confidential. For a study
            plan it also receives the topic, your score in it and the questions you missed. It never receives your name,
            email or roll number.
          </li>
        </ul>
        <h2>Who can see it</h2>
        <p>
          You, the instructors of your courses and the admins. Other students cannot see your results. If you create a
          certificate, anyone with its code can see your name, the test, your score and the date.
        </p>
        <h2>How long we keep it</h2>
        <p>Until you ask for deletion, or until this demonstration ends and its database is deleted.</p>
        <h2>Your choices</h2>
        <p>
          Under India's Digital Personal Data Protection Act, 2023 you can see, correct and erase your data, and
          withdraw consent as easily as you gave it. Download or delete your data under{' '}
          <Link to="/account">Account and privacy</Link>. For questions or complaints, contact <Contact />. If we do not
          resolve a complaint, you may take it to the Data Protection Board of India.
        </p>
        <h2>Under 18</h2>
        <p>
          Please do not use an account of your own here if you are under 18. Use a demo account instead. The law asks
          for verifiable permission from a parent, and this demonstration has no way to collect it.
        </p>
      </>
    ),
  ],
  terms: [
    'Terms of use',
    () => (
      <>
        <p>By using Marksense you agree to these terms.</p>
        <h2>Using it fairly</h2>
        <ul>
          <li>Use your own account, and sit your tests yourself.</li>
          <li>Do not try to reach other people's data, or to overload or damage the service.</li>
          <li>
            Upload only material you wrote or are allowed to share. The person who uploads it is responsible for it.
          </li>
        </ul>
        <h2>AI content</h2>
        <p>
          AI can be wrong. Instructors must check every AI question before using it. Study plans and answers about
          materials are help for learning, not an official assessment.
        </p>
        <h2>Results</h2>
        <p>Scores here belong to a demonstration and are not official academic records.</p>
        <h2>Price and refunds</h2>
        <p>Marksense is free. Nothing is sold, no payment is taken, and so there is nothing to refund.</p>
        <h2>Availability</h2>
        <p>
          The service is offered as it is, without a promise that it is always available. The demo data may be reset at
          any time.
        </p>
        <h2>Copyright and law</h2>
        <p>
          Icons come from Lucide (ISC licence) and the typefaces are Host Grotesk and Azeret Mono (SIL Open Font
          License). If something here infringes your rights, tell <Contact /> and we will take it down. The laws of
          India apply.
        </p>
      </>
    ),
  ],
  cookies: [
    'Cookies',
    () => (
      <>
        <p>
          Marksense keeps one thing on your device to know that you are signed in: a cookie, or an entry in the
          browser’s storage where the website and the server have different addresses. Google reCAPTCHA, where it is
          switched on, sets a cookie of its own to stop automated sign-ins. There are no advertising, analytics or
          social media cookies, so there is nothing to accept or reject.
        </p>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Purpose</th>
              <th>Lasts</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>marksense_session</td>
              <td>Keeps you signed in. Scripts cannot read it.</td>
              <td>12 hours, or 30 days with “Remember me”</td>
            </tr>
          </tbody>
        </table>
        <h2>Kept in your browser</h2>
        <p>
          While you are signed in: your name and role, and a copy of the first page behind each menu entry (courses,
          dates, averages, your account details and, for admins, the list of people and the activity log), so that they
          open at once. It is deleted when you sign out. It is not used after a week, and the lists of people not after
          a day. Answers, papers and marks of students are never kept this way. On a shared computer, always sign out.
        </p>
        <p>
          Your choice of colours and text size, a random mark that tells a second browser apart during a test, and your
          answers to the sample test on the front page. Only the random mark is sent to us, when you open a test.
        </p>
        <h2>Services from others</h2>
        <p>
          Fonts and icons come from our own server. Your browser also contacts Google Firebase for live updates and, on
          the sign-in pages, Google reCAPTCHA. The page behind the link in a password email belongs to Google Firebase,
          which has its own cookie rules.
        </p>
      </>
    ),
  ],
};
function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Policies">
      <Link to="/privacy">Privacy</Link>
      <Link to="/terms">Terms and refunds</Link>
      <Link to="/cookies">Cookies</Link>
    </nav>
  );
}
export default function Legal({ page, framed }) {
  const [title, Body] = PAGES[page];
  const text = (
    <article className="legal">
      <Title sub={`Last updated ${UPDATED}`}>{title}</Title>
      <Body />
      <LegalLinks />
    </article>
  );
  return framed ? (
    text
  ) : (
    <div className="legal-page">
      <header>
        <Link to="/" aria-label="Marksense home">
          <Logo />
        </Link>
        <Link className="btn" to="/login">
          Sign in
        </Link>
      </header>
      <main>{text}</main>
    </div>
  );
}
