import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { registerValidationRoutes } from "./validation/routes.js";
import type { ValidationService } from "./validation/service.js";

export interface AppOptions {
  logLevel?: string;
  /** Active les endpoints `/actions/*` des liens de l'e-mail de validation. */
  validation?: ValidationService;
  /** Destination des logs (stdout par défaut). */
  logStream?: { write(line: string): void };
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const logger: FastifyServerOptions["logger"] = options.logLevel
    ? {
        level: options.logLevel,
        ...(options.logStream ? { stream: options.logStream } : {}),
        // Sans la query string : elle porte le jeton des liens d'action.
        serializers: {
          req: (request) => ({
            method: request.method,
            url: request.url.split("?")[0] ?? "",
          }),
        },
      }
    : false;
  const app = Fastify({ logger });

  app.get("/healthz", async () => ({ status: "ok" }));

  if (options.validation) registerValidationRoutes(app, options.validation);

  return app;
}
