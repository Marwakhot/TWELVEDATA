// Boot: config, feed, routes, MCP, graceful shutdown.
import { existsSync } from 'node:fs';
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';

async function main() {
  if (existsSync('.env')) {
    try {
      process.loadEnvFile('.env');
    } catch {
      // ignore malformed .env; real env vars still apply
    }
  }

  let config;
  try {
    config = loadConfig(process.env);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`\n[config] ${e.message}\n`);
      process.exit(1);
    }
    throw e;
  }

  const { app, start } = await buildApp(config);
  const log = app.log;

  // Never crash on bad data: log and keep the process alive where it's safe.
  process.on('unhandledRejection', (reason) => {
    log.error({ err: reason instanceof Error ? reason.message : String(reason) }, 'unhandledRejection');
  });
  // After an uncaught exception the process state is unknown (half-updated stores, dangling
  // sockets). Log it, try a short graceful shutdown, then exit with an error so the host restarts
  // a clean process.
  process.on('uncaughtException', (err) => {
    log.fatal({ err: err.message, stack: err.stack }, 'uncaughtException: shutting down');
    void shutdown('uncaughtException', 1);
  });

  let shuttingDown = false;
  async function shutdown(signal: string, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), exitCode ? 3_000 : 10_000);
    force.unref();
    try {
      await app.close(); // closes upstream WS, browser clients, SSE, flushes the tick recorder
    } catch (e) {
      log.error({ err: e instanceof Error ? e.message : String(e) }, 'error during shutdown');
    }
    process.exit(exitCode);
  }
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await start();
  await app.listen({ port: config.PORT, host: config.HOST });
  log.info({ port: config.PORT, feed: config.FEED }, 'server ready');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
