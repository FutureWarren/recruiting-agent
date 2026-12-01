# Orbit Desktop presentation

These sources come from Orbit Desktop 0.1.122 in `Future/app/src/renderer/src`, pinned to commit `4c7af91c80a04e59e61331a350ddd43e04bde31a`. The staging website builds from its own checked-in copy.

- `components/Orb.tsx`, `components/onboarding/{motion,heroStages,icons}` and `state/{theme,design}` retain their Desktop implementations.
- `components/onboarding/HeroLoop.tsx` uses an example-domain email address and labels its last stage “Draft ready” to reflect the Web approval flow.
- `components/onboarding/onboarding.css` and `shared.css` contain the Desktop selectors for Welcome, its demo, appearance tokens and shared primitives. The comments in `shared.css` identify the source files in Desktop cascade order.
- `native-appearance.ts` applies the saved appearance before paint. `native-ui.tsx` mounts the two React components into the Web workspace. Account access, browser permissions and result data belong to the workspace application.
