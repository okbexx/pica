const paths = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  moon: '<path d="M20.5 14.2A9 9 0 0 1 9.8 3.5a9 9 0 1 0 10.7 10.7Z"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  up: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  outside: '<path d="M5 19 19 5M6 5h13v13"/>',
  github:
    '<path fill="currentColor" stroke="none" d="M12 .7 a 11.6 11.6 0 0 0 -3.66 22.6 c .58 .11 .8 -.25 .8 -.56 v -2.18 c -3.24 .7 -3.92 -1.37 -3.92 -1.37 -.53 -1.34 -1.29 -1.7 -1.29 -1.7 -1.05 -.72 .08 -.71 .08 -.71 1.17 .08 1.78 1.2 1.78 1.2 1.04 1.78 2.72 1.27 3.38 .97 .11 -.75 .41 -1.27 .74 -1.55 -2.58 -.29 -5.29 -1.29 -5.29 -5.75 0 -1.27 .45 -2.31 1.2 -3.12 -.12 -.3 -.52 -1.48 .12 -3.08 0 0 .98 -.31 3.19 1.19 a 11 11 0 0 1 5.81 0 c 2.21 -1.5 3.18 -1.19 3.18 -1.19 .64 1.6 .24 2.78 .12 3.08 .75 .81 1.2 1.85 1.2 3.12 0 4.47 -2.72 5.45 -5.3 5.74 .42 .36 .78 1.07 .78 2.16 v 3.19 c 0 .31 .21 .68 .8 .56 A 11.6 11.6 0 0 0 12 .7 Z"/>',
  play: '<path d="M6 4.8Q6 3 7.9 4L20 11q1.7 1 0 2L7.9 20Q6 21 6 19.2Z" fill="currentColor" stroke="none"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pick: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m1-10 11 4-5.2 1.8L14 21Z"/>',
  diff: '<path d="M3 7h7m-3.5-3.5v7M14 17h7M16 3 8 21"/>',
  command: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m6 0h5"/>',
  folder:
    '<path d="M3 18V6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/>',
  thread:
    '<path d="M21 11.5a8.7 8.7 0 0 1-9 8.5 9 9 0 0 1-4.3-1L3 20l1.4-4A8 8 0 0 1 3 11.5a9 8.5 0 1 1 18 0Z"/>',
  branch:
    '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M6 7v10m12-10c0 8-12 3-12 10"/>',
  pulse: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  rewind:
    '<path fill="currentColor" stroke="none" d="M12 11V5q0-1.8-1.6-.7l-9 6.9q-.9.8 0 1.6l9 6.9Q12 20.8 12 19v-6l8.4 6.7Q22 20.8 22 19V5q0-1.8-1.6-.7Z"/>',
  live: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18"/>',
  scan: '<path d="M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4M2 12h20"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  book: '<path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
  mac: '<rect x="3.5" y="4" width="17" height="13" rx="2"/><path d="M1 20h22"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18.5h2"/>',
  server:
    '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.2M7 17.5h.2"/>',
  search: '<circle cx="10" cy="10" r="6.7"/><path d="m15 15 6 6"/>',
  menu: '<path d="M3 8h18M3 16h18"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
};

export function icon(name, size = 18) {
  if (!paths[name]) throw Error(`图标不存在 ${name}`);
  return `<svg aria-hidden="true" class="icon i-${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}
