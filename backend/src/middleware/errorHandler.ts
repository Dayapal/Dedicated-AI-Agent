import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { AppError } from "../utils/AppError.js";
import { sendError } from "../utils/apiResponse.js";
import { logger } from "../utils/logger.js";

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }

  if (err instanceof multer.MulterError) {
    const code = err.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : "UPLOAD_ERROR";
    const message =
      err.code === "LIMIT_FILE_SIZE" ? "Resume PDF exceeds the 5 MB limit." : err.message;
    return sendError(res, 400, code, message);
  }

  if (err instanceof ZodError) {
    return sendError(res, 400, "VALIDATION_ERROR", "Validation failed.", err.issues);
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  ) {
    return sendError(
      res,
      409,
      "DUPLICATE_RECORD",
      "A record with this unique identifier already exists.",
    );
  }

  const message = err instanceof Error ? err.message : "Unexpected internal server error.";
  logger.error("Unhandled error", {
    path: req.originalUrl,
    method: req.method,
    message,
  });

  return sendError(res, 500, "INTERNAL_SERVER_ERROR", "An unexpected internal error occurred.");
}
