import { defineMiddleware } from "astro:middleware";
import { SECURITY_HEADERS } from "@lib/security-headers";

export const onRequest = defineMiddleware(async ({ request, url }, next) => {
  const response = await next();
  const newResponse = new Response(response.body, response);

  // Security headers for everything rendered on request. Prerendered pages get
  // the same list from a Vercel route — see securityHeaders() in astro.config.
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    newResponse.headers.set(name, value);
  }

  // Additional headers for admin panel
  if (url.pathname.startsWith("/wishlist/~")) {
    newResponse.headers.set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'", // unsafe-inline needed for Astro hydration
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https:",
        "connect-src 'self'",
        "font-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    );

    // Disable caching for admin pages
    newResponse.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    newResponse.headers.set("CDN-Cache-Control", "no-store");
    newResponse.headers.set("Pragma", "no-cache");
    newResponse.headers.set("Expires", "0");
  }

  return newResponse;
});
