const DARK_VARS = `
    color-scheme: dark;
    --sn-canvas: var(--background, #14161a);
    --sn-raised: var(--card, #1a1d24);
    --sn-sunken: #20242d;
    --sn-overlay: rgba(28, 32, 40, .94);
    --sn-glass-head: rgba(20, 22, 26, .86);
    --sn-label: var(--foreground, #f2f4f8);
    --sn-label2: var(--secondary-foreground, #c7cdd8);
    --sn-label3: var(--muted-foreground, #969fb0);
    --sn-accent: var(--primary, #589be6);
    --sn-accent-hover: #6faae9;
    --sn-accent-active: #4789d4;
    --sn-on-primary: var(--primary-foreground, #0b1220);
    --sn-accent-tint: rgba(88, 155, 230, .13);
    --sn-accent-line: rgba(88, 155, 230, .42);
    --sn-line: rgba(255, 255, 255, .085);
    --sn-line-control: rgba(255, 255, 255, .14);
    --sn-line-control-hover: rgba(255, 255, 255, .24);
    --sn-focus: rgba(88, 155, 230, .5);
    --sn-pill-bg: rgba(255, 255, 255, .075);
    --sn-pill-hover: rgba(255, 255, 255, .125);
    --sn-pill-active: rgba(255, 255, 255, .18);
    --sn-row-hover: rgba(255, 255, 255, .04);
    --sn-fill-hover-solid: #21252f;
    --sn-detail-bg: #16181f;
    --sn-seg-track: rgba(255, 255, 255, .065);
    --sn-seg-thumb: #2b303d;
    --sn-seg-shadow: inset 0 1px 0 rgba(255, 255, 255, .10), 0 1px 3px rgba(0, 0, 0, .45);
    --sn-card-shadow: inset 0 0 0 1px rgba(255, 255, 255, .085);
    --sn-kpi-bg: linear-gradient(155deg, rgba(88, 155, 230, .065), #1a1d24 68%);
    --sn-menu-shadow: 0 14px 36px rgba(0, 0, 0, .52), inset 0 0 0 1px rgba(255, 255, 255, .10);
    --sn-e1: 0 10px 28px rgba(0, 0, 0, .48), inset 0 0 0 1px rgba(255, 255, 255, .09);
    --sn-tip-bg: rgba(32, 36, 45, .94);
    --sn-tip-fg: #f2f4f8;
    --sn-tip-shadow: 0 10px 26px rgba(0, 0, 0, .52), inset 0 0 0 1px rgba(255, 255, 255, .11);
    --sn-knob: #f3f4f6;
    --sn-knob-on: #ffffff;
    --sn-success: #4ade80;
    --sn-success-bg: rgba(74, 222, 128, .13);
    --sn-warning: #fbbf24;
    --sn-warning-bg: rgba(251, 191, 36, .12);
    --sn-danger: #f87171;
    --sn-danger-bg: rgba(248, 113, 113, .13);
    --sn-danger-ink: #fca5a5;
    --sn-viz-1: #589be6;
    --sn-viz-2: #85b6ee;
    --sn-viz-3: #6c768a;
    --sn-viz-4: #434a59;
    --sn-viz-5: #e29d4b;
    --sn-hm-0: rgba(255, 255, 255, .055);
    --sn-hm-1: rgba(88, 155, 230, .24);
    --sn-hm-2: rgba(88, 155, 230, .44);
    --sn-hm-3: rgba(88, 155, 230, .64);
    --sn-hm-4: #589be6;
    --sn-hl-0: rgba(255, 255, 255, .06);
    --sn-hl-ok: #4ea86d;
    --sn-hl-drop: #d49e44;
    --sn-hl-err: #e06b63;
    --sn-hl-warn: #d49e44;
    --sn-tier-bg: #262c38;
    --sn-tier-fg: #f8fafc;
    --sn-tier-star: #f5cf7a;
    --sn-sk-base: rgba(255, 255, 255, .064);
    --sn-sk-shine: rgba(255, 255, 255, .095);
`;

export function renderFoundationTokensCss(): string {
  return `
  :root {
    --sn-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
    --sn-mono: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
    --sn-ease-out: cubic-bezier(0, 0, .58, 1);
    --sn-ease-out-strong: cubic-bezier(.22, 1, .36, 1);
    --sn-ease-open: cubic-bezier(.32, .72, 0, 1);
    --sn-ease-in-out: cubic-bezier(.42, 0, .58, 1);
    --sn-ease-overshoot: cubic-bezier(.34, 1.56, .64, 1);
    --sn-press: .97;
    --sn-press-icon: .91;
    --sn-r-xs: 4px;
    --sn-r-sm: 6px;
    --sn-r-md: 9px;
    --sn-r-lg: 12px;
    --sn-r-full: 9999px;
    --sn-ic-duo: .72;
    --keel-b-gem-b: #3186ff;
    --keel-b-gem-g: #08b962;
    --keel-b-gem-r: #f94543;
    --keel-b-gem-y: #fabc12;
    --keel-b-claude: #d97757;
    --keel-b-deepseek: #4d6bfe;
    --keel-b-qwen: #082dff;
    --keel-b-llama: #0082fb;
    --keel-b-mis-1: #ffd800;
    --keel-b-mis-2: #ffaf00;
    --keel-b-mis-3: #ff8205;
    --keel-b-mis-4: #fa500f;
    --keel-b-mis-5: #e10500;
    --keel-b-glm: #3859ff;
    --keel-b-kimi: #1783ff;
    --keel-rt-white: #ffffff;
    --keel-rt-go: #00add8;
    --keel-rt-py-b: #3776ab;
    --keel-rt-py-y: #ffd43b;
    --keel-rt-java-o: #e76f00;
    --keel-rt-java-b: #5382a1;
    --keel-rt-node: #5fa04e;
    --keel-rt-ts: #3178c6;
    --keel-rt-vite-b: #646cff;
    --keel-rt-vite-y: #ffca28;
    --keel-rt-bun-bg: #fbf0df;
    --keel-rt-bun-bd: #b68a57;
    --keel-rt-bun-eye: #2d241e;
    --keel-rt-bun-lip: #e26d5a;
    --keel-rt-swift: #f05138;
    --keel-rt-cpp: #00599c;
    --keel-rt-ruby: #cc342d;
    --keel-rt-php: #777bb4;
    --keel-rt-docker: #2496ed;
    --keel-rt-pg: #336791;
    --keel-rt-redis: #dc382d;
    --keel-rt-redis-d: #a41e11;
    --keel-rt-mysql: #00758f;
    --keel-rt-nginx: #009639;
    --keel-rt-browser: #4285f4;
  }

  :root, [data-theme="light"] {
    color-scheme: light;
    --sn-canvas: var(--background, #ffffff);
    --sn-raised: var(--card, #ffffff);
    --sn-sunken: #f6f7f9;
    --sn-overlay: rgba(255, 255, 255, .94);
    --sn-glass-head: rgba(255, 255, 255, .74);
    --sn-label: var(--foreground, #111827);
    --sn-label2: var(--secondary-foreground, #3f4652);
    --sn-label3: var(--muted-foreground, #717784);
    --sn-accent: var(--primary, #2f75c3);
    --sn-accent-hover: #2564ab;
    --sn-accent-active: #1d5291;
    --sn-on-primary: var(--primary-foreground, #ffffff);
    --sn-accent-tint: rgba(47, 117, 195, .075);
    --sn-accent-line: rgba(47, 117, 195, .34);
    --sn-line: rgba(15, 23, 42, .078);
    --sn-line-control: rgba(15, 23, 42, .125);
    --sn-line-control-hover: rgba(15, 23, 42, .22);
    --sn-focus: rgba(47, 117, 195, .38);
    --sn-pill-bg: rgba(15, 23, 42, .052);
    --sn-pill-hover: rgba(15, 23, 42, .09);
    --sn-pill-active: rgba(15, 23, 42, .13);
    --sn-row-hover: rgba(15, 23, 42, .03);
    --sn-fill-hover-solid: #f7f8fa;
    --sn-detail-bg: #f9fafb;
    --sn-seg-track: rgba(15, 23, 42, .052);
    --sn-seg-thumb: #ffffff;
    --sn-seg-shadow: 0 1px 2px rgba(15, 23, 42, .08), 0 0 0 .5px rgba(15, 23, 42, .055);
    --sn-card-shadow: inset 0 0 0 1px rgba(15, 23, 42, .078);
    --sn-kpi-bg: linear-gradient(155deg, rgba(47, 117, 195, .038), #ffffff 68%);
    --sn-menu-shadow: 0 12px 32px rgba(15, 23, 42, .12), 0 2px 6px rgba(15, 23, 42, .05), 0 0 0 1px rgba(15, 23, 42, .07);
    --sn-e1: 0 8px 24px rgba(15, 23, 42, .10), 0 0 0 1px rgba(15, 23, 42, .07);
    --sn-tip-bg: rgba(255, 255, 255, .94);
    --sn-tip-fg: #111827;
    --sn-tip-shadow: 0 8px 24px rgba(15, 23, 42, .11), 0 1px 3px rgba(15, 23, 42, .06), inset 0 0 0 1px rgba(15, 23, 42, .085);
    --sn-knob: #ffffff;
    --sn-knob-on: #ffffff;
    --sn-success: #248a3d;
    --sn-success-bg: rgba(36, 138, 61, .09);
    --sn-warning: #b25000;
    --sn-warning-bg: rgba(178, 80, 0, .08);
    --sn-danger: #d93829;
    --sn-danger-bg: rgba(217, 56, 41, .08);
    --sn-danger-ink: #b91c1c;
    --sn-viz-1: #3b78d8;
    --sn-viz-2: #6ea0e8;
    --sn-viz-3: #96a4b8;
    --sn-viz-4: #cbd5e1;
    --sn-viz-5: #c98236;
    --sn-hm-0: #f1f3f7;
    --sn-hm-1: #d9e7fa;
    --sn-hm-2: #9ec2f0;
    --sn-hm-3: #3f77c5;
    --sn-hm-4: #23579e;
    --sn-hl-0: #eef0f4;
    --sn-hl-ok: #5aa86e;
    --sn-hl-drop: #dfae52;
    --sn-hl-err: #dc6359;
    --sn-hl-warn: #dfae52;
    --sn-tier-bg: #1e2128;
    --sn-tier-fg: #f8fafc;
    --sn-tier-star: #f3c86b;
    --sn-sk-base: rgba(15, 23, 42, .056);
    --sn-sk-shine: rgba(255, 255, 255, .78);
  }

  [data-theme="dark"] {${DARK_VARS}}
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme]) {${DARK_VARS}}
  }

  [hidden] { display: none !important; }
  html, body {
    background: var(--sn-canvas);
    color: var(--sn-label);
    font: 400 13px/20px var(--sn-sans);
    -webkit-font-smoothing: antialiased;
  }
  .sn-ic { flex: none; display: block; }
  .sn-ic .sn-ic-d { opacity: var(--sn-ic-duo, .72); }
  .sn-ic[width="14"], .sn-ic[width="13"], .sn-ic[width="12"], .sn-ic[width="11"] { stroke-width: 1.72; }
  .keel-brand-ic { width: 15px; height: 15px; flex: none; display: block; color: var(--sn-label); }
  .keel-brand-ic.is-lg { width: 18px; height: 18px; }
  .keel-brand-ic.is-sm { width: 14px; height: 14px; }
  .keel-rt-ic { width: 18px; height: 18px; flex: none; display: block; color: var(--sn-label); }
`;
}
