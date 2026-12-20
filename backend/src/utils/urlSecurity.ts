import dns from "node:dns/promises";
import net from "node:net";
import { AppError } from "./AppError.js";

const SCRAPING_PROHIBITED_HOSTS = [
  "linkedin.com",
  "naukri.com",
  "instahyre.com",
  "workindia.in",
  "indeed.com",
  "glassdoor.com",
];

const MAX_REMOTE_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized === "::1" || normalized === "::" || normalized.startsWith("::ffff:127.")) {
    return true;
  }
  if (normalized.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(normalized.slice("::ffff:".length));
  }
  if (
    normalized.startsWith("fe80:") ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd")
  ) {
    return true;
  }

  const ipv4Match = normalized.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) {
    return net.isIPv6(normalized) ? false : true;
  }

  const octets = ipv4Match.slice(1).map(Number);
  const [a = 0, b = 0] = octets;

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast & reserved

  return false;
}

export function isScrapingProhibitedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (
      SCRAPING_PROHIBITED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))
    ) {
      return true;
    }
    if (
      (host === "google.com" || host.endsWith(".google.com")) &&
      parsed.pathname.startsWith("/search")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function validateSafePublicHttpUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = (host) => dns.lookup(host, { all: true }),
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, "INVALID_URL", "Provided URL is not a valid HTTP/HTTPS URL.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(400, "UNSAFE_URL_SCHEME", "Only http:// and https:// URLs are permitted.");
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      400,
      "UNSAFE_URL_CREDENTIALS",
      "URLs containing credentials are not allowed.",
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new AppError(400, "SSRF_BLOCKED", "Local and internal network URLs are blocked.");
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new AppError(400, "SSRF_BLOCKED", "Private, loopback, and link-local IPs are blocked.");
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await lookupFn(hostname);
  } catch {
    throw new AppError(502, "DNS_RESOLUTION_FAILED", `Unable to resolve host "${hostname}".`);
  }

  if (resolved.length === 0 || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new AppError(
      400,
      "SSRF_BLOCKED",
      `Target host "${hostname}" resolved to a blocked private/internal IP address.`,
    );
  }

  return parsed;
}

export interface SafeFetchOptions {
  fetchImpl?: typeof fetch;
  lookupFn?: DnsLookupFn;
  timeoutMs?: number;
  maxBytes?: number;
  acceptHeader?: string;
}

export interface SafeFetchResult {
  status: number;
  finalUrl: string;
  contentType: string;
  bodyText: string;
}

export async function safeFetchPublicText(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_REMOTE_RESPONSE_BYTES;
  let currentUrl = (await validateSafePublicHttpUrl(rawUrl, options.lookupFn)).toString();

  for (let hop = 0; hop <= 3; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: options.acceptHeader ?? "application/json, text/html, application/ld+json;q=0.9",
          "User-Agent": "CareerPilot-AI/1.0 (+personal-job-assistant)",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || hop === 3) {
          throw new AppError(502, "TOO_MANY_REDIRECTS", "Remote URL exceeded allowed redirects.");
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (await validateSafePublicHttpUrl(nextUrl, options.lookupFn)).toString();
        continue;
      }

      const contentLength = Number(response.headers.get("content-length") ?? "0");
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new AppError(413, "REMOTE_RESPONSE_TOO_LARGE", "Remote response exceeds 2 MB limit.");
      }

      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > maxBytes) {
        throw new AppError(413, "REMOTE_RESPONSE_TOO_LARGE", "Remote response exceeds 2 MB limit.");
      }

      return {
        status: response.status,
        finalUrl: currentUrl,
        contentType: response.headers.get("content-type") ?? "",
        bodyText: new TextDecoder("utf-8").decode(buffer),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new AppError(504, "REMOTE_FETCH_TIMEOUT", "Remote request timed out.");
      }
      throw new AppError(502, "REMOTE_FETCH_FAILED", "Failed to fetch target public URL.");
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError(502, "REMOTE_FETCH_FAILED", "Unable to retrieve remote URL.");
}
