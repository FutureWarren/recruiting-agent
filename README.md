# Orbit

**Orbit is your personal AI cold email agent, built for students.** It researches
relevant alumni and professionals, finds work emails, and prepares personalized
Gmail drafts based on your real background. You review and approve before
sending, with the ability to watch, pause, or stop the browser task.

### [→ Download Orbit for Apple Silicon Mac](https://orbit-reaches.com/)

Built for ambitious students. The current public launch supports Apple Silicon
Macs running macOS 11 or later.

## Which file do I want?

Use the download page above whenever possible. If you are on the
[releases](https://github.com/FutureWarren/recruiting-agent/releases) page
instead, choose:

| You have | Download |
| --- | --- |
| **Mac**, Apple Silicon (M1 and later) | `Orbit-<version>-arm64.dmg` |

Everything else in a release — historical Windows/Intel installers, `.zip`,
`.blockmap`, and `latest*.yml` files — is not part of the current public
launch surface.

---

This repository hosts Orbit's public site and released desktop builds. The
application source lives in a private repository.

## Website build and deployment

The owner-approved Continuum design covers the homepage and ten public pages.
Only the website is deployed: no desktop app release, backend deployment,
pricing change, or change to the email handoff service is involved.

```sh
npm ci
npm run build
npm run preview
```

Open `http://127.0.0.1:8767/preview/continuum/` for the protected design preview.
It blocks external non-read requests, so reviewing the form cannot send emails.
The preview server listens on loopback only. Running a local build does not publish.

- `src/signature-model.js`: original Orbit layered ring and purple satellite.
- `src/continuum.js`: scroll-linked motion, company strip, visual email story,
  pause/reduced-motion controls and lifecycle cleanup.
- `scripts/build-production.mjs`: produces `dist/` from the approved preview,
  restores public routes/indexing and working email services, excludes QA files.
- `home.js`, `mobile.js`, `start/start.js`, `continue/continue.js`: unchanged
  platform detection, immediate phone email sheet, optional no-email copy link,
  explicit-submit delivery states, and desktop continuation.
- Pricing, legal prose, business form scripts and Admin remain unchanged;
  the public pages receive a shared dark visual skin.

`npm run test:unit` checks layout contracts, source parity, pricing, legal content,
all public links, asset hashes and publish exclusions. CI runs `npm test` in
Chromium and WebKit; all external browser-test requests are mocked or blocked.
No test sends real email, creates real telemetry, starts a campaign or installs
an app. Test screenshots are saved only as CI artifacts, never published.

GitHub Pages publishes **only `dist/`** after build, tests and the read-only
production pricing parity gate pass. `site-release.json` identifies the exact
source commit and content hashes. `npm run test:live` verifies those hashes with
GET requests only. To roll back this website-only rollout, revert its merge
commit and let the existing Pages workflow publish the prior site; no backend
or user-data rollback is needed. Legacy tests remain available for reference.

## Web-first staging workspace

The isolated web build packages the public website and the signed-in workspace into
one artifact. The production Pages workflow uses its existing desktop build.

```sh
npm ci
npm run build:web
npm run test:web
```

Serve `dist-web/` on the same origin as the matching Future development backend
with `ORBIT_WEB_STATIC_DIR` and `ORBIT_WEB_WORKSPACE_ENABLED=true`. Open `/app/`.
On the staging homepage, the upper-right **Try Orbit** button opens the workspace.
The public site continues to offer the desktop download. Staging free-tool results and pricing links also enter the workspace. The
web build rewrites existing free-tool services to same-origin API paths. Its
release manifest records the site commit and static file hashes.

- `app/workspace.js` owns the authenticated shell, hash routing, account lifecycle and navigation.
- `app/auth.js` exchanges real Google Identity Services credentials or a browser-bound LinkedIn PKCE flow. Configure a Google web client authorized for this origin, or configure the fixed LinkedIn callback via `ORBIT_WEB_APP_ORIGIN`. When LinkedIn signup is required, existing Google-linked users can still sign in with Google.
- `app/tasks.js` reads and writes durable tasks, saved goals and reviewed outreach. The account’s authorized LinkedIn tab supplies people results. Email discovery and the existing writing service operate on a selected result. Approval creates a Gmail draft in the displayed mailbox with the server’s stable request ID.
- `app/applications-page.js` handles role searches and direct Lever URLs. After an employer confirms submission, the application can start a linked referral task in Outreach.
- `app/account.js` uses the existing resume, billing, tracker and connected-account APIs. The tracker session bridge is required before entering the existing follow-up UI or starting Gmail consent. Only the Chrome extension ID configured on this backend can receive a pairing code.
- `test/web-first.browser.mjs` runs the UI against local HTTP fixtures in Chromium, including restored review inputs, a synthetic Gmail receipt, account sign-out and mobile layout. The default build and its existing tests cover the desktop fallback.

Open `/app/#auto-apply` for applications and `/app/#outreach` for networking.
The pages share an account and have separate forms and recent activity. The browser tests use fixtures. Real-account acceptance requires the corresponding staging services, a user-authorized Chrome tab and human review.
