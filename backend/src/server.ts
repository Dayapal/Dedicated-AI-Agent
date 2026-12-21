import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import {
  startBackgroundScheduler,
  stopBackgroundScheduler,
} from "./integrations/scheduler/schedulerService.js";
import { logger } from "./utils/logger.js";

async function bootstrap(): Promise<void> {
  await connectDatabase(env.MONGO_URI);
  await startBackgroundScheduler().catch((err: unknown) => {
    logger.warn("Background scheduler initialized in fallback mode", {
      error: err instanceof Error ? err.message : String(err),
    });
  });

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info("CareerPilot AI backend listening", {
      port: env.PORT,
      environment: env.NODE_ENV,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info("Received shutdown signal", { signal });
    await stopBackgroundScheduler().catch(() => undefined);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  logger.error("Failed to start CareerPilot AI backend", { message });
  process.exit(1);
});
