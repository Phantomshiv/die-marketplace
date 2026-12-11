import "dotenv/config";
import { buildApp } from "./app.js";
import { ConfigError, loadConfig } from "./config.js";
import { runOnce, startPolling, type Poller } from "./pipeline/pipeline.js";
import { createServices } from "./services.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const services = createServices(config);
  const app = buildApp({
    logLevel: config.LOG_LEVEL,
    validation: services.validation,
  });
  // Fastify refuse l'ajout d'un hook une fois le serveur à l'écoute.
  const watcher: { poller?: Poller } = {};
  app.addHook("onClose", async () => watcher.poller?.stop());
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.close());
  }
  await app.listen({ port: config.PORT, host: "0.0.0.0" });

  if (!config.DRIVE_WATCHER_ENABLED) return;
  const logger = {
    info: (message: string) => app.log.info(message),
    error: (message: string) => app.log.error(message),
  };
  const deps = await services.createPipelineDeps(logger);
  watcher.poller = startPolling(
    () => runOnce(deps, { settleMs: config.DRIVE_SETTLE_SECONDS * 1000 }),
    config.DRIVE_POLL_INTERVAL_SECONDS * 1000,
    (error) =>
      logger.error(`Scrutation de l'Inbox en échec : ${error.message}`),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof ConfigError ? error.message : error);
  process.exit(1);
});
