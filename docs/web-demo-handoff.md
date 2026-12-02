# Orbit Web demo handoff

The December 2 baseline includes the Orbit landing page, shared sign-in, separate first-run flows for Auto Apply and Outreach, and the fictional walkthroughs. The tag `demo/web-workspace-20261202` points to website commit `816d8fda9b7ef0feed12b0925e0eb864c966488f`. The static demo uses the markup, styles and sample screens from that build. Real-account acceptance for employer submissions and Gmail drafts is still pending.

## Where to start

- Open the [demo homepage](https://preview.orbit-reaches.com/) and select **Try Orbit** to see the shared workspace entry. **Explore sample tasks** opens both walkthroughs without an account.
- [Auto Apply](https://preview.orbit-reaches.com/app/#preview/jobs) covers a sample posting, application review, employer receipt and referral email. [Outreach](https://preview.orbit-reaches.com/app/#preview/goal) covers a search goal, profile evidence and draft review. The [interactive tracker](https://preview.orbit-reaches.com/app/workflow/) ties both paths to a role.
- **Log in to the test workspace** opens the existing [account-enabled staging service](https://web-first-preview-staging.up.railway.app/app/). Google sign-in and the Chrome extension use that origin. Actions inside the public walkthroughs operate on fictional data.
- The [Railway mirror](https://orbit-web-demo-staging.up.railway.app/) serves the same frozen build. Both hosts use HTTPS. The production homepage at `orbit-reaches.com` continues to distribute the desktop app.

## Editing the product

Use this branch as a starting point for a new design branch. The shared sign-in and sample screens live in `app/welcome.js`. Routing and authenticated first use start in `app/workspace.js`. See `test/first-run-auto-apply.browser.mjs` and `test/outreach-first-run.browser.mjs` for the expected onboarding behavior. The homepage is built from `preview/continuum/`; the public download build and web workspace build have separate entry points.

Use `npm ci`, `npm run build:web` and `npm run test:web` when changing the web app. The frozen-demo packager below accepts the approved artifact only. Publish subsequent design iterations to their own preview so this baseline can still be compared or restored.

## Reproduce the frozen demo

Download `orbit-web-workspace-baseline.zip` from the [GitHub prerelease](https://github.com/FutureWarren/recruiting-agent/releases/tag/demo/web-workspace-20261202). Its SHA-256 is `c046c01803ab33fb5c5ad10a417828cb321b099c27352d828d74c52952cf8575`. Extract it, then pass the directory containing `site-release.json` to the packager. It checks the source manifest and every listed asset before writing the demo. The output has its own manifest identifying original and adapted files.

```sh
npm ci
node scripts/package-frozen-demo.mjs /path/to/extracted/baseline /tmp/orbit-demo/public
SITE_TEST_ROOT=/tmp/orbit-demo/public node --test test/frozen-demo.browser.mjs
```

Install Chromium with `npx playwright install chromium` if the Playwright browser is missing. For a quick local review, run `python3 -m http.server 8080 --directory /tmp/orbit-demo/public` and open `http://localhost:8080/`.

The independent Railway service `orbit-web-demo` serves the packaged files with Caddy. Its build context contains `public/` and the `Dockerfile`, `Caddyfile` and `railway.json` from `scripts/frozen-demo/`. It has no database or API credentials. Google login, LinkedIn and Gmail integration live in the account-enabled staging service. The public site's GitHub Pages workflow deploys from `main`.
