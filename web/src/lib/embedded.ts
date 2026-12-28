/** True when this page is inside another page's frame. Only this site's own pages may frame it (the server's `frame-ancestors 'self'`), so it means the start page is
 *  showing the app in its example window: the example run is shown as it is, and the way out (a sign-in link) goes to the whole window. */
export const EMBEDDED = (() => {
  try { return window.parent !== window; } catch { return true; }
})();
