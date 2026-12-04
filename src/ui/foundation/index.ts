import { renderFoundationComponentsCss } from './css-components.ts';
import { renderFoundationTokensCss } from './css-tokens.ts';

export { detectModelBrand, GITHUB_BRAND_SVG, MODEL_BRAND_DEFS_SVG, MODEL_BRAND_SVGS } from './brands.ts';
export { renderIcon, renderLoader, SOLAR_ICONS } from './icons.ts';
export { RUNTIME_LOGO_SVGS } from './runtime-logos.ts';
export { classifyPageTargetMeta, humanizePageTarget, renderHostThemeSyncScript } from './theme-sync.ts';
export type { PageTargetMeta } from './theme-sync.ts';

export function renderFoundationCss(): string {
  return `
@layer reset, satin;
@layer reset {
  * { box-sizing: border-box; margin: 0; padding: 0; }
}
@layer satin {
${renderFoundationTokensCss()}
${renderFoundationComponentsCss()}
}
`;
}
