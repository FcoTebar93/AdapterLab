import { baseConfig } from '@adapterlab/config/eslint.base.js';

export default [
  ...baseConfig,
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'services/**',
      '.venv/**',
    ],
  },
];
