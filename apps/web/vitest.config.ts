import { defineConfig } from 'vitest/config';

// Só lógica pura (src/lib): ambiente node, sem DOM.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
