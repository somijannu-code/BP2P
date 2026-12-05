# PHASE 56.2 — DEPENDENCY SECURITY

**Production Audit (`npm audit --omit=dev`):** `PASS` (`0` vulnerabilities)  
**Full Dev Audit (`npm audit`):** `15` vulnerabilities (`10` moderate, `4` high, `1` critical — **100% devDependencies**)

---

## 1. Complete Breakdown of All 15 Dev Vulnerabilities (`npm audit --json`)

| Package | Severity | Direct? | Installed Range | Vulnerable Path / Advisory | Fix / Risk & Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cross-spawn` | **critical** | No | `7.0.0 - 7.1.0` | Windows batch command/argument injection (transitive dev CLI tooling) | `fixAvailable: true` via dev lockfile update; **Windows-only**, zero Linux prod impact. |
| `eslint-config-next` | **high** | **Yes** | `10.2.1-canary.2 - 15.0.0-rc.1` | Pulls vulnerable `@next/eslint-plugin-next` + `eslint@8` + `glob` | Requires **semver-major** upgrade to `eslint-config-next@16.5.0` + `eslint@10` flat config. |
| `@next/eslint-plugin-next` | **high** | No | `14.0.5-canary.0 - 15.0.0-rc.1` | Via `eslint-config-next` -> `glob` | Resolved by upgrading `eslint-config-next@16.5.0`. |
| `glob` | **high** | No | `<=14.0.5` | CLI `-c/--cmd` shell injection & AbortSignal traversal | Resolved by `eslint-config-next@16.5.0` / `eslint@10`. |
| `tar` | **high** | No | `<=8.0.1` | `node-tar` symlink containment / UnpackSync (dev `redis-memory-server` / `node-gyp`) | `fixAvailable: true` in dev tooling update; not in `dependencies`. |
| `eslint` | **moderate** | **Yes** | `5.14.0 - 9.0.0-rc.0` | Via `file-entry-cache` | Semver-major `eslint@10.16.0` (breaking `.eslintrc.json` migration). |
| `file-entry-cache` | **moderate** | No | `4.0.0 - 7.0.2` | Via `flat-cache` (`eslint@8`) | Resolved with `eslint@10.16.0`. |
| `flat-cache` | **moderate** | No | `1.3.4 - 4.0.0` | Via `rimraf` (`eslint@8`) | Resolved with `eslint@10.16.0`. |
| `rimraf` | **moderate** | No | `2.3.0 - 3.0.2 \|\| 4.2.0 - 6.1.3` | Via `glob` (`eslint@8`) | Resolved with `eslint@10.16.0`. |
| `minimatch` | **moderate** | No | `7.0.0 - 11.0.7` | ReDoS via globparts / escape | Resolved with `eslint-config-next@16.5.0`. |
| `@typescript-eslint/eslint-plugin` | **moderate** | No | `6.16.0 - 8.72.2` | Via `@typescript-eslint/type-utils` & `utils` | Resolved with `eslint@10` / `@typescript-eslint@8.73+`. |
| `@typescript-eslint/parser` | **moderate** | No | `6.16.0 - 8.72.2` | Via `@typescript-eslint/typescript-estree` | Resolved with `@typescript-eslint@8.73+`. |
| `@typescript-eslint/type-utils` | **moderate** | No | `6.16.0 - 8.72.2` | Via `@typescript-eslint/typescript-estree` & `utils` | Resolved with `@typescript-eslint@8.73+`. |
| `@typescript-eslint/typescript-estree` | **moderate** | No | `6.16.0 - 8.72.2` | Via `minimatch` | Resolved with `@typescript-eslint@8.73+`. |
| `@typescript-eslint/utils` | **moderate** | No | `6.16.0 - 8.72.2` | Via `@typescript-eslint/typescript-estree` | Resolved with `@typescript-eslint@8.73+`. |

**Decision:** Per Stage 5 rules (`Do not blindly upgrade packages` / `Do not use npm audit fix --force` / `Preserve production dependency stability`), no breaking `eslint@10` flat-config migration was forced; `npm audit --omit=dev` remains **`0` vulnerabilities**.
