import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    lib: {
      entry: ['src/core/EventBus.ts', 'src/core/GameLoop.ts'],
      formats: ['es'],
    },
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/tests/unit/**/*.test.ts'],
  },
});