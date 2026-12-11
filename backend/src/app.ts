import Fastify, { type FastifyInstance } from "fastify";
import { registerValidationRoutes } from "./validation/routes.js";
import type { ValidationService } from "./validation/service.js";

export interface AppOptions {
  logLevel?: string;
  /** Active les endpoints `/actions/*` des liens de l'e-mail de validation. */
  validation?: ValidationService;
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logLevel ? { level: options.logLevel } : false });

  app.get("/healthz", async () => ({ status: "ok" }));

  if (options.validation) registerValidationRoutes(app, options.validation);

  return app;
}
