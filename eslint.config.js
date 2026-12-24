import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

const unused = { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' };

export default [
  { ignores: ['client/dist/', '.data/'] },
  js.configs.recommended,
  { rules: { 'no-unused-vars': ['error', unused], 'no-empty': ['error', { allowEmptyCatch: true }] } },
  { files: ['server/**', 'tests/**', '*.js'], languageOptions: { globals: globals.node } },
  {
    files: ['client/**/*.{js,jsx}'],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { 'react-hooks': hooks },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
];
