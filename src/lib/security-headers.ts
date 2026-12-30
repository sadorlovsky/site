/**
 * The headers every response carries. One list with two readers, because no
 * single place sees every page: src/middleware.ts covers what is rendered on
 * request, and astro.config.mjs writes the same list into Vercel's routes for
 * prerendered pages, which are served as files and never reach the middleware.
 */
export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};
