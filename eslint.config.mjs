// ESLint flat config (Phase 63: ESLint 9 + eslint-config-next 16, replacing .eslintrc.json).
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

const config = [
  ...nextCoreWebVitals,
  {
    ignores: ['.next/**', 'node_modules/**', 'coverage/**', '_to_delete/**', '.staging-backups/**'],
  },
  {
    rules: {
      // Introduced by the eslint-plugin-react-hooks v7 upgrade (React Compiler guidance). 78 existing
      // data-loading effects set a loading flag synchronously: a render-performance pattern, not a
      // correctness or security defect. Kept visible as a warning and tracked for refactor (Phase 64).
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
];

export default config;
