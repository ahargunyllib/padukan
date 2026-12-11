/**
 * The paths the Worker answers before Static Assets. Any other path that is
 * not a file gets the web app's index.html, so an endpoint missing here shows
 * the app's "Page not found" instead of running.
 */
export const workerPaths = [
  "/health",
  "/auth/*",
  "/api/*",
  "/connections/*/authorize",
  "/connections/*/install",
  "/connections/*/callback",
  "/mcp",
];
