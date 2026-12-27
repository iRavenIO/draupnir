import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['app/src/**/*.test.{ts,tsx}'],
    // A busy machine is not a fault: the limit only ends a test that hangs.
    testTimeout: 60_000,
    // theme.ts of the design package reads tokens.css as text; Vitest empties style sheets.
    css: { include: [/tokens\.css/] },
    // The design package is TypeScript source inside node_modules.
    server: { deps: { inline: ['@iraven/odin-ui'] } },
  },
});
