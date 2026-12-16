import mongoose from "mongoose";
import { logger } from "../utils/logger.js";

export async function connectDatabase(mongoUri: string): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }

  mongoose.set("strictQuery", true);

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });

  logger.info("Connected to MongoDB", {
    dbName: mongoose.connection.name,
  });
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("Disconnected from MongoDB");
  }
}

export function getDatabaseHealth(): {
  status: "connected" | "disconnected";
  name: string | null;
} {
  const isConnected = mongoose.connection.readyState === 1;
  return {
    status: isConnected ? "connected" : "disconnected",
    name: isConnected ? mongoose.connection.name : null,
  };
}
