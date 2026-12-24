/**
 * A student in a beanbag, reading the topic report on a laptop. Drawn for the sign-in pages; it says nothing a
 * screen reader needs.
 */
export const ReadingCorner = () => (
  <svg className="auth-art" viewBox="60 40 620 480" aria-hidden="true">
    <path d="M60 402h84M560 402l120 44" stroke="#9cc79f" strokeWidth="2" fill="none" />
    {/* window */}
    <g fill="#eefbed" stroke="#032304" strokeWidth="7" strokeLinejoin="round">
      <path d="M478 92l150-26v292l-150-22z" />
      <path d="M553 79v268M478 172l150-10M478 254l150 6" fill="none" />
    </g>
    {/* lamp */}
    <path d="M168 176v276" stroke="#032304" strokeWidth="4" />
    <path d="M146 118h44l20 62h-84z" fill="#032304" />
    <ellipse cx="168" cy="455" rx="32" ry="7" fill="#032304" />
    <ellipse cx="372" cy="466" rx="196" ry="30" fill="#b9efbd" />
    {/* beanbag */}
    <path d="M286 470c-34-22-22-112 34-160 42-36 118-32 146 26 20 42 34 108 2 134-30 18-150 20-182 0z" fill="#35b64b" />
    <path d="M446 306c30 40 48 132 22 164-18 11-66 15-108 14 66-22 100-84 86-178z" fill="#249a3a" />
    {/* legs */}
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M392 430l-94-62-18 82" stroke="#6f7c71" strokeWidth="36" />
      <path d="M398 438l-128-52-34 66" stroke="#8b988c" strokeWidth="38" />
    </g>
    <path d="M262 446l36 8c6 12-4 20-14 20h-52c-6-12 10-18 30-28z" fill="#1d2a1f" />
    <path d="M216 438l38 16c4 12-6 20-16 20h-60c-6-14 18-20 38-36z" fill="#032304" />
    <path d="M178 474h62M232 474h56" stroke="#fff" strokeWidth="4" />
    {/* body, head */}
    <path d="M372 446c-14-44-10-108 10-136 20-22 58-18 68 10 16 44 10 96-2 126-22 12-56 10-76 0z" fill="#123c18" />
    <path d="M402 312l-4-34 26-6 6 38c-6 12-22 12-28 2z" fill="#f0c7a4" />
    <path d="M378 238c-2-30 14-46 36-46s36 18 34 44c-2 28-18 48-38 48-20-2-30-20-32-46z" fill="#f7d4b4" />
    <path
      d="M376 232c-10-28 10-54 40-52 32 0 46 24 40 52-2 16-8 26-14 32 0-18-2-30-10-40-18 2-38 0-56 8z"
      fill="#032304"
    />
    <path d="M437 246c8-6 14 0 12 8s-8 12-13 8z" fill="#f0c7a4" />
    <g fill="#fff" fillOpacity=".55" stroke="#032304" strokeWidth="3">
      <circle cx="388" cy="243" r="10" />
      <circle cx="414" cy="242" r="11" />
      <path d="M425 241l12-2" />
    </g>
    <circle cx="386" cy="244" r="2.4" fill="#032304" />
    <circle cx="411" cy="243" r="2.4" fill="#032304" />
    <path d="M388 268c6 5 13 5 18 0" stroke="#032304" strokeWidth="3" fill="none" strokeLinecap="round" />
    {/* laptop, arm */}
    <path d="M288 352l-26-78 78-6 24 78z" fill="#fff" stroke="#032304" strokeWidth="4" strokeLinejoin="round" />
    <circle cx="314" cy="310" r="6" fill="#35b64b" />
    <path d="M288 353l92-6" stroke="#032304" strokeWidth="7" strokeLinecap="round" />
    <path
      d="M430 334l-14 58-50-34"
      fill="none"
      stroke="#1f5a28"
      strokeWidth="27"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="360" cy="353" r="11" fill="#f7d4b4" />
    {/* the report that is on the screen */}
    <g transform="translate(486 176)">
      <path d="M10 66l-28 18 28 2z" fill="#fff" />
      <rect width="136" height="100" rx="10" fill="#fff" stroke="#032304" strokeWidth="3" />
      {[
        [22, 88],
        [42, 68],
        [62, 96],
        [82, 34],
      ].map(([y, w]) => (
        <g key={y}>
          <rect x="16" y={y - 4} width="104" height="8" rx="4" fill="#e6eae3" />
          <rect x="16" y={y - 4} width={w} height="8" rx="4" fill={w < 50 ? '#ad3a10' : '#1d5b27'} />
        </g>
      ))}
    </g>
    {/* plant, mug */}
    <g stroke="#1d5b27" strokeWidth="3" fill="none">
      <path d="M618 420c-2-50-2-80 2-120M619 372c-14-8-24-20-28-36M619 352c14-8 24-18 28-34" />
    </g>
    <g fill="#35b64b">
      <path d="M620 306c-14-12-14-30 0-46 14 16 14 34 0 46zM594 342c-18-2-28-16-26-36 18 4 28 18 26 36zM646 326c18-4 26-18 24-36-18 4-26 18-24 36zM603 388c-16 4-28-4-34-20 18-4 30 4 34 20zM634 382c14 6 28 0 36-14-16-8-30-2-36 14z" />
    </g>
    <path d="M598 412h42l-6 62h-30z" fill="#032304" />
    <path d="M512 432h36v30c0 8-6 12-12 12h-12c-8 0-12-6-12-12z" fill="#fff" stroke="#032304" strokeWidth="3" />
    <path
      d="M548 440c14-2 14 18 0 18M522 420c-6-8 6-12 0-20M536 420c-6-8 6-12 0-20"
      fill="none"
      stroke="#032304"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);
