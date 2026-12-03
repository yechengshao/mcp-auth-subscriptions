import { createHash } from 'node:crypto';

/** Shared typography for the Access HTML pages: one hosted font, loaded from a single allowed origin. */
export const pageFontOrigin = 'https://fonts.cdnfonts.com';
export const pageFontStylesheet = `${pageFontOrigin}/css/scribouille`;
const pageFontRule = "body{font-family:'Scribouille',sans-serif}";
const pageFontRuleHash = `'sha256-${createHash('sha256').update(pageFontRule).digest('base64')}'`;

/** The `<link>` and `<style>` every Access page includes in its document. */
export const pageFontHead =
  `<link rel="stylesheet" href="${pageFontStylesheet}"><style>${pageFontRule}</style>`;

/** CSP sources that let a page use the shared stylesheet, its font files and its one inline rule. */
export const pageFontCsp = `style-src ${pageFontRuleHash} ${pageFontOrigin}; font-src ${pageFontOrigin}`;
