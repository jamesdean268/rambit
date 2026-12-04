## Summary

- Link to spec (`docs/specs/<slug>.md`) or issue:

## Failing Test First Evidence

- Initial failing test(s) written before implementation:
  - `tests/...`

## Verification & Checks

- [ ] `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1` passed locally
- [ ] Typecheck, lint, tests, and test-count guard passed
- [ ] Adversarial Reviewer verdict (`adversarial-reviewer`): `VERDICT: PASS` (attach comment/link)
- [ ] Local Docker smoke test (`/health` HTTP 200) or N/A (docs/harness-only change)
- [ ] `ARCHITECTURE.md` / `DECISIONS.md` updated if architecture or contracts changed
