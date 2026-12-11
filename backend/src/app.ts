import Fastify, { type FastifyInstance } from "fastify";

export interface AppOptions {
  logLevel?: string;
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logLevel ? { level: options.logLevel } : false });

  app.get("/healthz", async () => ({ status: "ok" }));

  return app;
}
