# Orbit engineering instructions

These repository-wide instructions apply to every coding agent and contributor working on Orbit (including ChatGPT, Codex, Claude and GitHub Copilot). Read them before editing, testing, building or releasing. More specific instructions may refine testing scope, but must not override the cost-control policy below without explicit approval from Future Wei.

## Local-first testing and build cost control

- Default to local-first, targeted validation of the changed behavior. Use the available local development environment, relevant unit tests, type checks and lightweight fixtures; do not automatically run the full regression suite for every small edit, prompt change, UI change, or individual commit.
- Batch related changes into coherent milestones. Do not package, rebuild, publish, deploy, or manually trigger GitHub Actions after every modification. Do not repeatedly rerun jobs or build the same revision just to obtain another green status.
- Use full CI for meaningful integration milestones, core architecture changes once the batch is ready, required merge checks, or formal release validation. Prefer a single consolidated run on the final revision. Use manual triggers only when needed and authorized; prefer cheap Linux validation where sufficient. Avoid macOS/Windows build matrices and installer generation during routine development.
- Generate a new Desktop installer, extension package, or other release artifact only when requested for hands-on testing or needed for an agreed release milestone. Build only the necessary platform/architecture; cross-platform packaging belongs to release validation. Do not deploy or publish unless the task calls for it.
- Prefer draft PRs and consolidated pushes during iteration. Preserve existing branch protections and mandatory security/release checks. Do not bypass required checks, modify billing/security settings, disable workflows, or use CI-skip directives for functional changes without authorization. If existing automatic triggers would incur unnecessary cost, raise that issue rather than silently changing them.
- When local execution is unavailable, report precisely which checks could not be run. Do not substitute a paid cloud build by default, or claim that code review, synthetic assertions, or CI success proves a real browser/user flow worked.
- Preserve stable/frozen pipelines and add focused regression coverage for changed behavior. Before a release, verify the integrated revision, relevant regression suites, and real end-to-end acceptance where applicable. Cost savings must not reduce final release quality.
- In handoffs, state the exact branch/commit, tests actually run and results, remaining checks, and whether any package or deployment was produced. Treat code written, tests passed, package built, and real product verified as distinct states.

**Default workflow:** edit → targeted local validation → batch changes → consolidated integration validation when appropriate → package/release only when needed.
