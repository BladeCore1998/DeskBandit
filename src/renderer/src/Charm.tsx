// The same small illustrations appear on the desktop and on the interaction sheets.
// All outlines share a 48-unit grid so they stay legible at Windows display scales.
const star = 'M0-10 3-4 10-3 5 2 6 9 0 6-6 9-5 2-10-3-3-4Z'
const paw = <g fill="#fff1d4" stroke="none">
  <path d="M-7 5Q-6 1-2-2Q0-4 2-2Q6 1 7 5Q7 9 3 8Q0 6-3 8Q-7 9-7 5"/>
  <ellipse cx="-8" cy="-2" rx="2.4" ry="3"/><ellipse cx="-3" cy="-7" rx="2.4" ry="3.2"/>
  <ellipse cx="3" cy="-7" rx="2.4" ry="3.2"/><ellipse cx="8" cy="-2" rx="2.4" ry="3"/>
</g>

const eye = <g>
  <path d="M3 23Q24 0 45 23Q24 48 3 23Z" fill="#ffe8c8"/>
  <circle cx="24" cy="23" r="8" fill="#71b7ad"/>
</g>

const drawings = {
  chat: <g transform="rotate(-6 24 24)">
    <path fill="#ff8a7a" d="M6 21C6 7 24 4 35 10C48 17 45 35 30 37L18 38L9 42L11 34Q5 30 6 21Z"/>
    <path fill="#fff5e8" d="M4 20C4 7 20 3 33 8C45 13 44 29 31 33Q26 35 17 34L8 39L10 31Q4 28 4 20Z"/>
    <path fill="#ff756c" strokeWidth="2" d="M23 28Q9 19 16 14Q20 11 23 16Q28 10 32 15Q36 20 23 28Z"/>
    <path d="M17 17l1-1" stroke="#fff3dd" strokeWidth="2.6"/>
  </g>,
  book: <g transform="rotate(-10 24 24)">
    <path fill="#58aaa3" d="M7 11Q7 5 13 5H37Q40 5 40 9V39Q40 42 37 42H13Q7 42 7 36Z"/>
    <path fill="#fff0c8" d="M38 33H13C7 33 7 41 13 41H38Z"/>
    <path d="M16 37h20" stroke="#dba96c" strokeWidth="1.6"/>
    <path d="M13 6V32" stroke="#34766b" strokeWidth="2"/>
    <path d="M18 8h17" stroke="#b6f4dc" strokeWidth="2"/>
    <path d="M26 35v10l4-3 4 3V35Z" fill="#f98a75" strokeWidth="2"/>
    <g transform="translate(26 20) scale(.81)">{paw}</g>
  </g>,
  album: <g transform="rotate(6 24 24)">
    <rect x="6" y="15" width="36" height="26" rx="5" fill="#8061a1"/>
    <path d="M8 22h32" stroke="#4a3046"/>
    <path fill="#ffdea3" d="M5 14 37 3Q40 2 41 6L42 10L7 22Z"/>
    <path d="m10 12 8 6 6-2-8-6m8-2 8 6 6-2-8-6" fill="#533447" stroke="none"/>
    <path d="M21 26v11l10-5.5Z" fill="#fff8db" stroke="#fff8db" strokeWidth="1.7"/>
    <circle cx="10.5" cy="17" r="1" fill="#fff" strokeWidth="1.5"/>
  </g>,
  feed: <g transform="rotate(8 24 24)">
    <path d="M9 23V10Q9 6 14 6L18 7Q21 3 24 6Q28 3 32 6Q39 4 38 11V23Z" fill="#ffc550"/>
    <path d="M14 9q-3 2 0 5t0 5m6-10q-3 2 0 5t0 5m6-10q-3 2 0 5t0 5m6-10q-3 2 0 5t0 5" stroke="#ae5520" strokeWidth="1.8"/>
    <path fill="#f8693e" d="M5 15 11 17 16 15 21 17 27 15 32 17 37 15 43 17 40 27 43 42 37 40 32 42 26 40 20 42 14 40 6 42 8 28Z"/>
    <path d="m9 19 4 2h20l6-2m-28 17h27" stroke="#ffa337" strokeWidth="2.5"/>
    <path fill="#ffdf69" stroke="#873816" strokeWidth="1.8" d={star} transform="translate(24 28) scale(.89)"/>
  </g>,
  dance: <g transform="rotate(-9 24 24)">
    <path fill="#8d6aaa" d="M8 20V14Q8 10 12 10H25V15H13V20Z"/>
    <rect x="4" y="17" width="39" height="23" rx="5" fill="#ff9bab"/>
    <path d="M8 20h16" stroke="#ffe3d0"/>
    <circle cx="15" cy="29" r="7.1" fill="#745384"/><circle cx="15" cy="29" r="2.5" fill="#ffd277" stroke="none"/>
    <path d="M27 28h10m-10 5h6"/>
    <path fill="#ab8ae6" strokeWidth="2.1" d="M31 15V6l12-2v5l-8 1v8c0 6-10 7-10 1q0-5 6-4Z"/>
  </g>,
  sleep: <g>
    <path fill="#ffbd45" d="M29 5A19 19 0 1 0 43 30Q31 36 23 25Q17 14 29 5Z"/>
    <path d="M11 17q-4 8 1 15" stroke="#ffed9a" strokeWidth="3"/>
    <path d="M16 27q3 3 6 0"/>
    <path fill="#fff284" strokeWidth="2.9" d={star} transform="translate(36 14) rotate(14) scale(.78)"/>
    <path d="M30 21v5m-2.5-2.5h5" stroke="#7b506d" strokeWidth="2"/>
  </g>,
  wake: <g>
    <path strokeWidth="3.6" stroke="#ab5428" d="M24 3v4m0 34v4M3 24h4m34 0h4M9 9l3 3m24 24 3 3M9 39l3-3m24-24 3-3"/>
    <circle cx="24" cy="24" r="13.5" fill="#ffcb4d"/>
    <path d="M15 21q1-5 7-7" stroke="#fff1ab"/>
    <path d="M18 23v1m12-1v1m-9 4q3 4 6 0" strokeWidth="2.2"/>
  </g>,
  settings: <g transform="rotate(12 24 24)">
    <path d="M19 4h10l1 6 4 2 6-2 5 9-5 4v3l5 4-5 8-6-2-4 2-1 6H19l-1-6-4-2-6 2-5-8 5-4v-3l-5-4 5-9 6 2 4-2Z" fill="#87b9d8"/>
    <path d="M22 7h4m-17 8-2 3m30-4 2 3" stroke="#d6f4ff"/>
    <circle cx="24" cy="24" r="9.5" fill="#fff1ca"/>
    <circle cx="24" cy="24" r="4" fill="#ffb344" strokeWidth="2"/>
  </g>,
  show: eye,
  hide: <g>
    {eye}
    <path d="M8 40 40 7" stroke="#522f20" strokeWidth="6"/>
    <path d="M8 40 40 7" stroke="#ffad83" strokeWidth="2.4"/>
  </g>,
  home: <g>
    <path d="M10 19v19q0 3 3 3h22q3 0 3-3V19Z" fill="#ffdc92"/>
    <path d="M4 21 24 4l20 17-5 5-15-13L9 26Z" fill="#ff9266"/>
    <path d="M19 41V30a5 5 0 0 1 10 0v11Z" fill="#91634e"/>
  </g>,
  folder: <g>
    <path fill="#ee9544" d="M5 12q0-4 4-4h9l5 5h15q5 0 5 5v19H5Z"/>
    <path d="M9 17h29v16H9Z" fill="#fff4d5" strokeWidth="2"/>
    <path fill="#ffce62" d="M4 22h40l-2 14q0 4-4 4H10q-4 0-4-4Z"/>
    <path d="M9 26h17" stroke="#fff5b8"/>
  </g>,
  exit: <g>
    <circle cx="24" cy="24" r="19" fill="#ff9b88"/>
    <path d="M17 16a11 11 0 1 0 14 0M24 11v12" stroke="#733b33" strokeWidth="4"/>
  </g>
}

export type CharmName = keyof typeof drawings

export function Charm({ name }: { name: CharmName }) {
  return <svg className="charm" viewBox="0 0 48 48" fill="none" stroke="#462a23" strokeWidth="2.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {drawings[name]}
  </svg>
}
