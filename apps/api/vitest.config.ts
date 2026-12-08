import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    // Muitos testes fazem scrypt real (N=2^15) e os arquivos rodam em paralelo: 5 s (padrão) estoura sob carga (BUG-QA-J1).
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
