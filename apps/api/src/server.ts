import { buildApp } from './app.js';
import { loadEnvFile } from './config.js';

loadEnvFile();
const { app, ctx } = await buildApp();

try {
  await app.listen({ port: ctx.config.port, host: ctx.config.host });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(
      `\n✖ A porta ${ctx.config.port} já está em uso — provavelmente a API já está rodando em outro terminal.\n` +
        `  Feche o outro terminal (Ctrl+C) ou use outra porta: $env:PORT = '3334'\n`,
    );
  } else {
    app.log.error(err);
  }
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await app.close();
    process.exit(0);
  });
}
