// #details/auto-apply was retired in 388e969. Keep compatibility assertions
// against the actual intake module and its stored draft format, without
// claiming a legacy wizard is reachable through the current product.
export async function legacyApplyFixture(context, origin) {
  const address = origin + '/legacy-apply-test.html';
  await context.route(address + '*', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <link rel="stylesheet" href="/app/workspace.css"><link rel="stylesheet" href="/app/first-run.css">
      <p id="notice" role="status"></p><main id="content"></main>
      <script type="module">
        import { applyFirstRun } from '/app/apply-first-run.js';
        import { api, session } from '/app/api.js';
        const [{account}, profile] = await Promise.all([api('/api/me'), api('/api/workspace/profile')]);
        const encoded = session().split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
        const owner = JSON.parse(atob(encoded)).sub;
        document.querySelector('main').append(applyFirstRun({
          ...profile, account, owner, supportsApplicationEmail: 'applicationEmail' in profile,
          signal: new AbortController().signal
        }));
      </script>`
  }));
  return async page => {
    await page.goto(address + '#details/auto-apply');
    await page.locator('.first-run-form').waitFor();
  };
}

export function legacyDraft(page) {
  return page.evaluate(async () => {
    const { readComposer } = await import('/app/composer-draft.js');
    return readComposer('orbit.web.auto-apply-editor.student');
  });
}
