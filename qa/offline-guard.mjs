// A Playwright page that reaches nothing outside this machine: every WebSocket is closed and every request to a host other than
// localhost or 127.0.0.1 is aborted. Stubs a script routes after this take precedence (Playwright runs the newest route first).
export async function offlinePage(page) {
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    return hostname === 'localhost' || hostname === '127.0.0.1' ? route.continue() : route.abort();
  });
  return page;
}
