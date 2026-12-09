// See https://eslint.org/docs/latest/use/configure/configuration-files
import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['coverage/', 'dist/', 'lib/', 'node_modules/']
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      globals: globals.node
    }
  },
  {
    files: ['__tests__/**/*.ts'],
    ...vitest.configs.recommended,
    rules: {
      ...vitest.configs.recommended.rules,
      // vitest's expect(value, message) takes an optional custom failure message
      'vitest/valid-expect': ['error', {maxArgs: 2}]
    }
  },
  // Formatting is prettier's job (npm run format-check): turn off conflicting rules
  prettierConfig
);
