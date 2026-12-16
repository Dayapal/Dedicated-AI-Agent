import type { Request, Response } from "express";
import { sendError } from "../utils/apiResponse.js";

export function notFoundHandler(req: Request, res: Response): Response {
  return sendError(res, 404, "NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`);
}
