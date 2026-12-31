const paths = {
  compare: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12h10m-5-5v10',
  layouts: 'M3 4h18v16H3zM14 4v16m0-8h7',
  bell: 'M18 8a6 6 0 1 0-12 0c0 6-2 7-3 9h18c-1-2-3-3-3-9M10 20a2.2 2.2 0 0 0 4 0',
  layers: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  edit: 'm15 5 4 4M4 16 17 3a2 2 0 0 1 3 3L7 19l-4 1z',
  star: 'm12 2 3.1 6.4 7 .95-5 4.96 1.15 7L12 18l-6.25 3.31 1.15-7-5-4.96 7-.95Z',
  config: 'M3 6h8m4 0h6M3 18h4m4 0h10M3 12h12m4 0h2M15 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v2',
  back: 'M20 12H4m7-7-7 7 7 7',
  up: 'm6 15 6-6 6 6',
  search: 'M20.5 20.5 16 16 M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  down: 'm6 9 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  candles: 'M7 3v4m0 9v5M4 7h6v9H4zM17 3v7m0 8v3m-3-11h6v8h-6z',
  heikin: 'M6 4v4m0 9v4M3 8h6v9H3zM17 2v3m0 9v4m-3-13h6v9h-6zM9 12h5',
  renko: 'M3 14h6v6H3zM9 8h6v6H9zM15 2h6v6h-6z',
  kagi: 'M3 20V7h6v8h6V3h6v6',
  range: 'M4 5h16M4 19h16M8 7v10M5 10l3-3 3 3M16 7v10m-3-3 3 3 3-3',
  pnf: 'M4 4l5 5m0-5L4 9m0 3 5 5m0-5-5 5m10-8a3 3 0 1 0 6 0 3 3 0 1 0-6 0m0 9a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  profile: 'M20 3v18M19 5h-7v3h7M19 8H4v4h15M19 12H8v4h11M19 16h-5v3h5',
  split: 'M3 4h18v16H3zM12 4v16M5 14l4-5m6 1 4 4',
  line: 'M3 18 9 8l5 5 7-10',
  area: 'M3 20V15l6-7 5 5 7-10v17z',
  studies: 'M3 20V4m0 16h18M6 15l5-7 4 4 6-8M8 18v-1m5 1v-4m5 4v-6',
  replay: 'M11 6 3 12l8 6zM21 6l-8 6 8 6z',
  play: 'M6 4v16l13-8z',
  pause: 'M7 4v16M17 4v16',
  next: 'M5 5v14l10-7zM19 5v14',
  prev: 'M19 5v14L9 12zM5 5v14',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  sidebar: 'M3 4h18v16H3zM15 4v16M18 8h.2M18 12h.2',
  cross: 'M12 2v7m0 6v7M2 12h7m6 0h7M12 12h.01',
  trend: 'M6 18 18 6M7 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  horizontal: 'M2 12h8m4 0h8M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  fib: 'M3 4h18M3 9h13M3 14h17M3 19h10M19 9h2m-5 10h4',
  box: 'M6 5h12M5 7v10m14-10v10M6 19h12M3 3h4v4H3zM17 3h4v4h-4zM3 17h4v4H3zM17 17h4v4h-4z',
  measure: 'm3 16 13-13 5 5-13 13zM6 13l2 2m1-5 3 3m0-6 2 2',
  magnet: 'M4 4v10a8 8 0 0 0 16 0V4h-5v10a3 3 0 0 1-6 0V4zM4 8h5m6 0h5',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden: 'M3 3l18 18M10 6q6-2 12 6l-3 3M6 7l-4 5q6 9 14 5',
  undo: 'M9 5 3 11l6 6m-6-6h11q7 0 7 8',
  redo: 'M15 5l6 6-6 6m6-6H10q-7 0-7 8',
  trash: 'M4 7h16m-14 0 1 14h10l1-14M9 7V3h6v4m-5 4v6m4-6v6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 17h.01',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  upload: 'M4 15v5h16v-5M12 16V4m-5 5 5-5 5 5',
  export: 'M4 15v5h16v-5M12 4v12m-5-5 5 5 5-5',
  refresh: 'M20 11a8 8 0 0 0-14-5L3 9M3 4v5h5m-4 4a8 8 0 0 0 14 5l3-3m0 5v-5h-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2'
};

export function icon(id, size = 19) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[id]}"/></svg>`;
}

const colors = {
  BTC: '#f79c1b', ETH: '#667bdd', SOL: '#090b10', XRP: '#e7eaf3', DOGE: '#c4a044',
  ADA: '#2462c4', AVAX: '#e9404a', LINK: '#305bdb', DOT: '#ed167f', LTC: '#4979b8', BCH: '#26af80',
  UNI: '#df338c', CSV: '#396dd7'
};

const marks = {
  BTC: '<text x="12" y="18.2" transform="rotate(14 12 12)" font-family="Arial, sans-serif" font-weight="bold" font-size="17">₿</text>',
  ETH: '<path d="M12 2 6.2 12l5.8 3.4 5.8-3.4Z"/><path opacity=".72" d="m6.2 13.4 5.8 8.3 5.8-8.3-5.8 3.4Z"/><path fill="#354891" opacity=".6" d="m12 2 5.8 10-5.8 3.4z"/>',
  SOL: '<path fill="#4ee9b2" d="M7 6h13l-3 3H4z"/><path fill="#62b5ed" d="M4 10.6h13l3 3H7z"/><path fill="#a974ff" d="M7 15h13l-3 3H4z"/>',
  XRP: '<path d="m5 6 4.5 4q2.5 2 5 0L19 6M5 18l4.5-4q2.5-2 5 0l4.5 4" fill="none" stroke="#1a1e27" stroke-width="2"/>',
  AVAX: '<path d="M4 18 12 4l2.4 4.5L9.3 18zm8 0 4-7 4 7z"/>',
  LINK: '<path d="m12 5 6 3.5v7L12 19l-6-3.5v-7Z" stroke="white" fill="none" stroke-width="2.6"/>',
  ADA: Array.from({length: 6}, (_, i) => `<g transform="rotate(${i*60} 12 12)"><circle cx="12" cy="8" r="1.4"/><circle cx="12" cy="4" r=".7"/><circle cx="15.7" cy="5.6" r=".9"/></g>`).join(''),
  DOT: Array.from({length: 6}, (_, i) => `<ellipse transform="rotate(${i*60} 12 12)" cx="12" cy="5.5" rx="3" ry="1.65"/>`).join('')
};
export function coinIcon(id, size = 21) {
  const glyph = { DOGE: 'Ð', LTC: 'Ł', BCH: '₿', CSV: 'C', UNI: 'U' }[id] || id.slice(2).match(/[A-Z0-9]/)?.[0] || '•';
  const mark = marks[id] || `<text x="12" y="17.5" font-family="Arial" font-size="16" font-weight="bold">${glyph}</text>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" text-anchor="middle" fill="white" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="${colors[id] || '#39558b'}"/>${mark}</svg>`;
}
