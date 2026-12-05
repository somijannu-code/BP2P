# Installed agent skills

Source: github.com/davila7/claude-code-templates (`cli-tool/components/skills/`), commit `e7d2e4b` (2026-12-05),
the same content `npx claude-code-templates@latest --skill <name>` installs. Fetched via git because the
installer's download host is not reachable from the agent sandbox. Reviewed before use: no network calls or
shell execution in bundled scripts. Licences are in each skill folder.

| Skill | Used for in this project |
|---|---|
| frontend-design | Visual direction for new screens (within the existing Bankscart brand tokens) |
| ui-ux-pro-max | Accessibility / interaction / layout rule checks; design-system search (`scripts/search.py`) |
| senior-frontend | Every UI change: reuse components and tokens, all states, keyboard + 375 px, browser verification |
| code-reviewer | Self-review of every diff before commit (verified findings, severity-ranked) |
| senior-backend | API / database / auth work: validation, parameterised SQL, transactions |
| vulnerability-scanner | Security pass on every change touching auth, money, KYC, input parsing or dependencies |
