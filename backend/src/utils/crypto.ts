import crypto from "node:crypto";
import { AppError } from "./AppError.js";

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

function getAesKey(hexKey: string): Buffer {
  if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
    throw new AppError(
      500,
      "INVALID_ENCRYPTION_KEY",
      "ENCRYPTION_KEY must be a 64-character hex string.",
    );
  }
  return Buffer.from(hexKey, "hex");
}

export function encryptStringAesGcm(plaintext: string, hexKey: string): EncryptedPayload {
  const key = getAesKey(hexKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

export function decryptStringAesGcm(payload: EncryptedPayload, hexKey: string): string {
  const key = getAesKey(hexKey);
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.ciphertext, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function signStateHmac(state: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(state).digest("hex");
}

export function verifyStateHmac(state: string, signature: string, secret: string): boolean {
  const expected = signStateHmac(state, secret);
  if (expected.length !== signature.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, "utf8"), Buffer.from(signature, "utf8"));
}
