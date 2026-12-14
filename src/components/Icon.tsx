// Thin-stroke icons (24×24, currentColor) for the sidebar and quick actions.
const PATHS = {
  plug: <path d="M8 3v5m8-5v5M5 8h14M7 8v3a5 5 0 0 0 10 0V8m-5 8v2a3 3 0 0 1-3 3H7" />,
  access: <><circle cx="12" cy="4" r="1.7" /><path d="M4 9l8 1 8-1m-8 1v5m0 0-4 6m4-6 4 6" /></>,
  home: <path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9" />,
  plus: <path d="M12 5v14M5 12h14" />,
  robot: (
    <>
      <rect x="4" y="7" width="16" height="13" rx="4" />
      <path d="M12 7V3m-1.5 0h3M2 12v3m20-3v3M9 12v1m6-1v1m-5 3h4" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8" />
    </>
  ),
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  clip: <path d="M20 11.6l-7.9 7.9a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.65 1.65 0 0 1-2.4-2.4l7.7-7.7" />,
  stop: <rect x="7.5" y="7.5" width="9" height="9" rx="2" fill="currentColor" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5" />
    </>
  ),
  graph: (
    <>
      <circle cx="6" cy="7" r="2.2" />
      <circle cx="18" cy="6" r="2.2" />
      <circle cx="12" cy="17.5" r="2.2" />
      <path d="M7.8 8.2l3 7.3M16.3 7.6l-3 8M8.2 7h7.6" />
    </>
  ),
  book: (
    <>
      <path d="M5 4.5h10a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z" />
      <path d="M5 17a3 3 0 0 1 3-3h10" />
    </>
  ),
  pencil: <path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19zM14.5 6.5l3 3" />,
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="0.8" />
    </>
  ),
  tomato: (
    <>
      <path d="M12 8C7 5.8 3 8.4 3 13c0 4.8 3.8 8 9 8s9-3.2 9-8c0-4.6-4-7.2-9-5Z" />
      <path d="M12 8c-.3-2.3.5-4 2.1-5.2M7.6 6l4.4 2 4.4-2M8.8 10.5 12 8l3.2 2.5" />
    </>
  ),
  cards: (
    <>
      <rect x="3.5" y="7" width="13" height="12" rx="2" />
      <path d="M7.5 7V5.5a2 2 0 0 1 2-2H18a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2h-1.5" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  code: <path d="M8.5 7L4 12l4.5 5M15.5 7l4.5 5-4.5 5M13.5 5l-3 14" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.3 3.8 8.5S14.6 18.1 12 20.5C9.4 18.1 8.2 15.2 8.2 12S9.4 5.9 12 3.5z" />
    </>
  ),
  gear: (
    <>
      <path d="m10 3-.5 2.3-1.6.9-2.2-.7-2 3.4 1.7 1.6v2.9l-1.7 1.6 2 3.5 2.2-.7 1.6.9L10 21h4l.5-2.3 1.6-.9 2.2.7 2-3.5-1.7-1.6v-2.9l1.7-1.6-2-3.4-2.2.7-1.6-.9L14 3Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </>
  ),
  sparkle: <path d="M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8zM18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />,
  flame: <path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.6 3.9-8.3.4 1.9 1.4 3.1 2.6 3.6.1-2.8 1.3-5.3 3.4-7.1-.1 2.9 1.1 4.6 2.2 6.2 1 1.5 1.9 3 1.9 5.4 0 3.8-3.2 6.4-7.5 6.4zM12 21c-1.6 0-2.8-1.2-2.8-2.8 0-1.7 1.4-2.6 2.2-4 .9 1.5 3.4 2.4 3.4 4.2 0 1.5-1.2 2.6-2.8 2.6z" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />,
  spark: <path d="M4 18l5-6 4 3 7-9M15 6h5v5" />,
  cap: <path d="M3 9l9-4 9 4-9 4-9-4zM7 11.3V15c0 1.5 2.2 3 5 3s5-1.5 5-3v-3.7M21 9v5" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
    </>
  ),
  storm: (
    <>
      <path d="M6.5 15a4.5 4.5 0 0 1-.9-8.9A6 6 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 15z" />
      <path d="M8 18l-1 2.5M12.5 18l-1 2.5M17 18l-1 2.5" />
    </>
  ),
  waterfall: <path d="M4 4v4a4 4 0 0 0 4 4h0a4 4 0 0 1 4 4v4M12 4v2a4 4 0 0 0 4 4h4M20 12v8M4 12v4a4 4 0 0 0 4 4" />,
  noise: <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4" />,
  coffee: (
    <>
      <path d="M5 10h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-5z" />
      <path d="M16 11h2a2.5 2.5 0 0 1 0 5h-2M3.5 21h15M8.5 4c0 1 .8 1 .8 2M12.5 4c0 1 .8 1 .8 2" />
    </>
  ),
  waves: <path d="M2.5 9c2.4-2.4 4.8-2.4 7.2 0s4.8 2.4 7.2 0 4.3-2.2 6.6-.6M2.5 15c2.4-2.4 4.8-2.4 7.2 0s4.8 2.4 7.2 0 4.3-2.2 6.6-.6" />,
  train: (
    <>
      <rect x="6" y="3" width="12" height="14" rx="3" />
      <path d="M6 11h12M9.5 6.5h5M9.5 20.5L7 23M14.5 20.5L17 23M5 23h14" />
      <circle cx="9.5" cy="14" r="0.4" fill="currentColor" />
      <circle cx="14.5" cy="14" r="0.4" fill="currentColor" />
    </>
  ),
  brownNoise: <path d="M4 11v2M8 9.5v5M12 8v8M16 10v4M20 11v2" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  volume: <path d="M4 10v4h3l4 3.5v-11L7 10H4zM15 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />,
  half: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
    </>
  ),
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {PATHS[name]}
    </svg>
  );
}
