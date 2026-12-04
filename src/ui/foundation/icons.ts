// Solar Icons（480 Design，CC BY 4.0）精简双色线性图标库（24px 网格、1.5px 线宽、12-14px 光学补偿）
export const SOLAR_ICONS: Readonly<Record<string, string>> = Object.freeze({
  refresh: '<path d="M3.7 13v-1.7C3.7 6.7 7.4 3 12 3c3 0 5.7 1.6 7.2 4M2 11.3 3.7 13l1.7-1.7"/><path d="M20.3 11v1.7A8.4 8.4 0 014.7 17M22 12.7 20.3 11l-1.7 1.7" class="sn-ic-d"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2q1.3 0 1.8.2.7.3 1 1l.2.9q0 .8.8 1.4.7.3 1.5 0l.9-.3q.8-.2 1.4.3t1 1.5q.8 1.1.8 1.6.1.7-.4 1.5-.1.3-.7.5-.6.5-.7 1.4t.7 1.4q.6.3.7.5.5.7.4 1.5 0 .5-.7 1.6l-1 1.5a2 2 0 01-1.5.3q-.4 0-.9-.3-.7-.3-1.5 0-.8.5-.8 1.4 0 .5-.2.9a2 2 0 01-1 1q-.5.3-1.8.2t-1.8-.2a2 2 0 01-1-1l-.2-.9q0-.9-.8-1.4-.7-.3-1.5 0l-.9.3q-.8.1-1.4-.3t-1-1.5l-.8-1.6q-.1-.7.4-1.5.1-.2.7-.5.7-.5.7-1.4t-.7-1.4q-.6-.2-.7-.5a2 2 0 01-.4-1.5q0-.5.7-1.6l1-1.5a2 2 0 011.5-.3q.4 0 .9.3.7.3 1.5 0Q9 5 9 4q0-.5.2-.9a2 2 0 011-1z" class="sn-ic-d"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  cpu: '<path d="M10 17h4q2 .1 2.6-.4.5-.6.4-2.6v-4q.1-2-.4-2.6Q16 7 14 7h-4q-2-.1-2.6.4Q7 8 7 10v4q-.1 2 .4 2.6.6.5 2.6.4" class="sn-ic-d"/><path d="M12 20c-3.8 0-5.7 0-6.8-1.2C4 17.7 4 15.8 4 12s0-5.7 1.2-6.8C6.3 4 8.2 4 12 4s5.7 0 6.8 1.2C20 6.3 20 8.2 20 12s0 5.7-1.2 6.8C17.7 20 15.8 20 12 20"/><path d="M4 12H2M22 12h-2M4 9H2M22 9h-2M4 15H2M22 15h-2M12 20v2M12 2v2M9 20v2M9 2v2M15 20v2M15 2v2" class="sn-ic-d"/>',
  plug: '<path d="M12 15.1v5q-.2 2-2 1.9c-4.6-1-8-5-8-10A10 10 0 0112 2a10 10 0 014.4 19.2" class="sn-ic-d"/><path d="M9 11.8q.1-.7.8-.8h4.4q.7.1.8.8v.2a3 3 0 11-6 0z"/><path d="M13.5 11V9M10.5 11V9"/>',
  monitor: '<path d="M8 17h8c2.8 0 4.2 0 5.1-.9s.9-2.3.9-5.1v-1c0-3.8 0-5.7-1.2-6.8C19.7 2 17.8 2 14 2h-4C6.2 2 4.3 2 3.2 3.2 2 4.3 2 6.2 2 10v1c0 2.8 0 4.2.9 5.1s2.3.9 5.1.9"/><path d="M16 22h-4m0 0H8m4 0v-5M22 13H2" class="sn-ic-d"/>',
  layers: '<path d="M16.2 10.8 19 9.7q3-1 3-1.7t-3-1.7l-2.8-1.1c-2-.8-3-1.2-4.2-1.2s-2.2.4-4.2 1.2L5 6.3Q2 7.3 2 8t3 1.7l2.8 1.1c2 .8 3 1.2 4.2 1.2s2.2-.4 4.2-1.2"/><path d="m18.2 14 .8-.3q3-1 3-1.7t-3-1.7l-.8-.3m0 4-2 .8c-2 .8-3 1.2-4.2 1.2s-2.2-.4-4.2-1.2l-2-.8m12.4 0 .8.3q3 1 3 1.7t-3 1.7l-2.8 1.1c-2 .8-3 1.2-4.2 1.2s-2.2-.4-4.2-1.2L5 17.7q-3-1-3-1.7t3-1.7l.8-.3" class="sn-ic-d"/>',
  blocks: '<path d="M6.2 11.4q-2.5.2-3.2-.6-.6-.7-.5-3-.1-2.6.5-3.2T6.2 4q2.5-.1 3.1.6.8.6.6 3.1.2 2.4-.6 3.1-.7.8-3.1.6" class="sn-ic-d"/><path d="M16.3 21.5q-2.4.1-3.1-.5c-.6-.6-.6-1.4-.6-3.2q-.2-2.4.6-3.1.7-.7 3-.6 2.6-.2 3.2.6.8.7.6 3.1.1 2.5-.6 3.2-.6.6-3.1.5" class="sn-ic-d"/><path d="M6.2 21.5q-2.5.1-3.2-.5c-.5-.6-.5-1.4-.5-3.2q-.1-2.4.5-3.1t3.2-.6q2.5-.2 3.1.6.8.7.6 3.1.2 2.5-.6 3.2-.7.6-3.1.5" class="sn-ic-d"/><path d="M15 3.8Q16.6 2 17.6 2t2.6 1.8C21.4 5.1 22 5.7 22 6.4s-.6 1.4-1.8 2.6-1.9 1.9-2.6 1.9-1.4-.6-2.6-1.9-2-1.8-2-2.6q0-.8 1.9-2.6Z"/>',
  compass: '<circle cx="12" cy="12" r="10" class="sn-ic-d"/><path d="m13 14.6 1-.5.1-.1.5-1c.9-2.3 1.3-3.4.9-4.1l-.4-.4q-.8-.6-4.1 1-.7.1-1 .4l-.1.1-.5 1q-1.4 3.3-.9 4l.4.4q.8.5 4.1-1"/>',
  activity: '<path d="M3 12h3.5l2.2-6 3.6 12 2.4-6H21"/>',
  shield: '<path d="M21 12v-1.6q.1-4.7-.4-5.3c-.4-.6-1.9-1-4.9-2.1l-.5-.2C13.6 2.3 12.8 2 12 2s-1.6.3-3.2.8l-.5.2q-4.4 1.4-5 2-.4.8-.3 5.4V12c0 5.6 4.2 8.4 6.9 9.5.7.3 1 .5 2.1.5 1 0 1.4-.2 2.1-.5 2.7-1.1 6.9-3.9 6.9-9.5" class="sn-ic-d"/><path d="m3 11 9-3 9 3"/><path d="M12 2v19.5"/>',
  archive: '<path d="M10.5 13.5h3.9l.5-.6.1-.9v-.9l-.6-.5-.9-.1H9.6l-.5.6-.1.9v.9l.6.5z"/><path d="M20.5 7v6c0 3.8 0 5.7-1.2 6.8-1.1 1.2-3 1.2-6.8 1.2h-1c-3.8 0-5.7 0-6.8-1.2-1.2-1.1-1.2-3-1.2-6.8V7" class="sn-ic-d"/><path d="M4 7h16q1.4 0 1.7-.3.4-.4.3-1.7 0-1.4-.3-1.7-.4-.4-1.7-.3H4q-1.4 0-1.7.3-.4.4-.3 1.7 0 1.4.3 1.7.4.4 1.7.3"/>',
  folder: '<path d="M18 10h-5" class="sn-ic-d"/><path d="m11 4-.6-.6L10 3a4 4 0 00-2.3-1H5.3A4 4 0 002 5.4V14c0 3.8 0 5.7 1.2 6.8C4.3 22 6.2 22 10 22h4c3.8 0 5.7 0 6.8-1.2 1.2-1.1 1.2-3 1.2-6.8v-2.2q.2-3.7-.8-4.8l-.2-.2q-1-1-4.8-.8h-.4q-1.5 0-2.2-.2l-.9-.3z"/>',
  search: '<circle cx="11.5" cy="11.5" r="8.5"/><path d="m18.5 18.5 3.5 3.5" class="sn-ic-d"/>',
  bolt: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12L13 2Z"/>',
  chart: '<path d="M3 20h18" class="sn-ic-d"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  receipt: '<path d="M6 3h12a1 1 0 011 1v17l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21V4a1 1 0 011-1Z" class="sn-ic-d"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c.8-3.2 3.6-5 7.5-5s6.7 1.8 7.5 5" class="sn-ic-d"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3" class="sn-ic-d"/><path d="M8 2.5v3M16 2.5v3M3 9.5h18"/>',
  warning: '<path d="M10.3 4.3 2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 4.3a2 2 0 00-3.4 0Z" class="sn-ic-d"/><path d="M12 9v4.5"/><circle cx="12" cy="17" r=".8" fill="currentColor" stroke="none"/>',
  chevronRight: '<path d="m9 5 6 7-6 7"/>',
  chevronLeft: '<path d="m15 5-6 7 6 7"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronsLeft: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5" class="sn-ic-d"/>',
  chevronsRight: '<path d="m13 17 5-5-5-5"/><path d="m6 17 5-5-5-5" class="sn-ic-d"/>',
  sortArrow: '<path d="M12 5v14"/><path d="m7 10 5-5 5 5"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  clock: '<circle cx="12" cy="12" r="9" class="sn-ic-d"/><path d="M12 7.5V12l3 1.8"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.2"/><path d="M6 15H5a2 2 0 01-2-2V5a2 2 0 012-2h8a2 2 0 012 2v1" class="sn-ic-d"/>',
  externalLink: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 13v5a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h5" class="sn-ic-d"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  globe: '<circle cx="12" cy="12" r="9.5" class="sn-ic-d"/><path d="M2.5 12h19M12 2.5a13.5 13.5 0 010 19M12 2.5a13.5 13.5 0 000 19"/>',
  terminal: '<path d="m5 8 4 4-4 4"/><path d="M12 16h7" class="sn-ic-d"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>'
});

export function renderIcon(name: string, size = 15, extraClass = ''): string {
  const cls = extraClass ? `sn-ic ${extraClass}` : 'sn-ic';
  return `<svg class="${cls}" data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SOLAR_ICONS[name] || ''}</svg>`;
}

const LOADER_BODIES: Record<'matrix' | 'arc' | 'dots', string> = {
  matrix: '<i></i>'.repeat(9),
  arc: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle class="sn-ld-tr" cx="12" cy="12" r="9"/><circle class="sn-ld-hd" cx="12" cy="12" r="9"/></svg>',
  dots: '<i></i><i></i><i></i>'
};

const LOADER_CLASSES: Record<'matrix' | 'arc' | 'dots', string> = {
  matrix: 'sn-ld sn-ld-matrix',
  arc: 'sn-ld sn-ld-arc',
  dots: 'sn-ld sn-ld-dots'
};

export function renderLoader(kind: 'matrix' | 'arc' | 'dots' = 'arc', size: 'xs' | 'sm' | '' = 'xs'): string {
  const variant: 'matrix' | 'arc' | 'dots' = Object.hasOwn(LOADER_BODIES, kind) ? kind : 'arc';
  const szCls = size === 'sm' ? 'sn-sm' : (size === 'xs' ? 'sn-xs' : '');
  return `<span class="${LOADER_CLASSES[variant]}${szCls ? ' ' + szCls : ''}" aria-hidden="true">${LOADER_BODIES[variant]}</span>`;
}
