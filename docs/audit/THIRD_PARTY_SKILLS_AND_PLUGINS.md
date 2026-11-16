# Third-Party Agent Skills & Plugins Audit

**Audit Date:** November 2026  
**Scope:** `.agents/skills/`, `.agents/plugins/`, Antigravity Customizations  
**Classification:** Agentic Tooling, Security, Licensing & Governance Assessment

---

## 1. Overview of Evaluated Repositories

During Phase 1, six official and community repositories were audited to equip the Antigravity development environment with specialized engineering, UI/UX, and review skills without compromising security, license hygiene, or configuration sanity.

| Repository | Source URL | Pinned Commit / Version | License | Installation Status |
|:---|:---|:---:|:---:|:---:|
| **UI/UX Pro Max** | `nextlevelbuilder/ui-ux-pro-max-skill` | CLI v2.15.0 | MIT | **INSTALLED** (Project Scope) |
| **Unslop UI** | `heydamir/unslop` | `620163e` | CC-BY-4.0 | **INSTALLED** (Project Scope) |
| **Addy Osmani Skills** | `addyosmani/agent-skills` | `39b723c` (v0.6.16) | MIT | **INSTALLED** (13 Selected Skills) |
| **Wshobson Agents** | `wshobson/agents` | `9c61ab2` | MIT | **AUDITED** (Reference Library) |
| **Agentic Awesome Skills** | `sickn33/agentic-awesome-skills` | `8f1eb06` (v20.9.0) | MIT / CC-BY-SA | **AUDITED** (Reference Library) |
| **Everything Antigravity** | `iamaanahmad/everything-antigravity` | `515e2f1` | *Unlicensed* | **AUDITED** (Reference Library) |
| **CodeRabbit Plugin** | `coderabbitai/antigravity-plugin` | `83e4be0` | MIT | **INSTALLED** (Plugin Scope) |

---

## 2. Installed Skills & Tooling Inventory

### 2.1 UI/UX Pro Max
- **CLI Utility:** `ui-ux-pro-max-cli` (v2.15.0).
- **Installed Skills (in `.agents/skills/`):**
  - `ui-ux-pro-max/`: Comprehensive design intelligence and component generation.
  - `design/`: Layout and responsive UI architecting.
  - `banner-design/`: Marketing banners, hero graphics, and promotional cards.
  - `ui-styling/`: Tailwind CSS and component-level aesthetic polishing.
  - `brand/`: Color palette, typography, and visual brand identity guidelines.
  - `slides/`: Presentation slide design and deck creation.
  - `design-system/`: Design system tokens, accessibility, and component libraries.
- **Verification:** Verified discovery via Antigravity skill indexer.

### 2.2 Unslop UI
- **Origin:** Damir Kotorić (`heydamir/unslop`).
- **Installed Location:** `.agents/skills/unslop/SKILL.md`.
- **Purpose:** Eliminates generic AI "slop" design tropes (excessive rounded corners, low-contrast pastel cards, gratuitous floating badges, meaningless empty gradients).
- **Attribution & Licensing:** Retained original `LICENSE` (CC-BY-4.0) and `CITATION.cff`. Optional heavy browser dependencies (Playwright / FFmpeg) were excluded to maintain a clean workspace.

### 2.3 Addy Osmani Engineering Skills
- **Origin:** Addy Osmani (`addyosmani/agent-skills`).
- **Installed Skills (13 Approved Engineering Disciplines):**
  1. `using-agent-skills`: Standard operating protocol for agentic skill invocation.
  2. `spec-driven-development`: Authoring specifications before code writing.
  3. `planning-and-task-breakdown`: Risk-ranked architectural task decomposition.
  4. `incremental-implementation`: Small, verified, atomic commits.
  5. `test-driven-development`: Red-Green-Refactor testing discipline.
  6. `source-driven-development`: Grounding decisions in code facts, not assumptions.
  7. `doubt-driven-development`: Actively searching for edge cases and failure modes.
  8. `api-and-interface-design`: RESTful, RPC, and data boundary ergonomics.
  9. `frontend-ui-engineering`: Enterprise React and performance engineering.
  10. `security-and-hardening`: OWASP defenses, input sanitization, and least privilege.
  11. `code-review-and-quality`: Defect identification and idiomatic style enforcement.
  12. `debugging-and-error-recovery`: Root-cause diagnosis without speculative guessing.
  13. `observability-and-instrumentation`: Telemetry, structured logs, and metrics.
- **Supporting References:** Preserved in `.agents/references/` for deep architectural guidance.

---

## 3. Audited Reference Repositories (Not Installed in Bulk)

### 3.1 Wshobson Agents (`wshobson/agents`)
- **Evaluation:** Contains over 80+ specialized subagent personas across DevOps, Cloud, AI, and Languages.
- **Decision:** Kept as an external reference repository. Installing the entire catalogue would inject redundant and overlapping instructions into the agent context window, causing prompt bloating and instruction degradation. Specialist agents will be selectively consulted when specific tasks arise.

### 3.2 Agentic Awesome Skills (`sickn33/agentic-awesome-skills`)
- **Evaluation:** A curated index of skills spanning documentation, web scraping, and containerization.
- **Decision:** Retained as a reference index. Our 13 Addy Osmani skills cover the core software engineering lifecycle with superior depth and tighter Antigravity integration.

### 3.3 Everything Antigravity (`iamaanahmad/everything-antigravity`)
- **Evaluation:** Provides configuration templates, prompt fragments, and workflow examples for Antigravity.
- **Licensing Flag:** The repository lacks an explicit `LICENSE` file. In an enterprise fintech project, importing unlicensed code poses intellectual property and legal contamination risks.
- **Decision:** Used solely as an architectural reference. Zero code or text was imported into the codebase.

---

## 4. CodeRabbit Plugin Integration & Audit

### 4.1 Plugin Installation
The official CodeRabbit Antigravity plugin repository (`coderabbitai/antigravity-plugin`, commit `83e4be0`) was audited and installed at project scope in:
`/Users/apple/Downloads/lendenclub-p2p-platform/.agents/plugins/coderabbit/`

The plugin registers:
- `coderabbit-config` skill: Configuration validator and `.coderabbit.yaml` generator.
- `code-review` skill: Executes CLI reviews and interprets findings.
- `autofix` subagent: Plans PR review-thread remediations without automatic force-merging.

### 4.2 Host Environment Audit & Prerequisites
During Phase 1 environment inspection, the following binary checks were performed:
- `which coderabbit`: **Not found** on host system (`/usr/local/bin`, `/usr/bin`, `PATH`).
- `which gh`: **Not found** on host system (`/usr/local/bin`, `/usr/bin`, `PATH`).

### 4.3 Official Installation & Setup Guide for CodeRabbit
To activate full automated reviews:
1. **Install CodeRabbit CLI:**
   ```bash
   curl -fsSL https://coderabbit.ai/install.sh | sh
   ```
2. **Authenticate CodeRabbit CLI:**
   ```bash
   coderabbit auth login
   ```
3. **Install GitHub CLI (`gh`):**
   ```bash
   brew install gh
   gh auth login
   ```
4. **Project Configuration (`.coderabbit.yaml`):**
   A minimal, secure configuration must be created in the repository root:
   ```yaml
   # .coderabbit.yaml
   version: "2"
   language: "en-US"
   reviews:
     profile: "assertive"
     request_changes_workflow: false
     high_level_summary: true
     poem: false
     review_status: true
     collapse_walkthrough: false
     auto_review:
       enabled: true
       drafts: false
   ```

### 4.4 Data Protection & Secret Boundaries
- **No Secret Transmission:** The plugin configuration and review scripts are strictly configured to inspect sanitized code diffs.
- **Zero Customer Data Leakage:** Under no circumstances will database dumps, real PII, or API secrets be committed to Git or fed into automated review prompts.
