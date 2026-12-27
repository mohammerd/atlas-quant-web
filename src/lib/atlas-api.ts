const LOCAL_API_BASE_URL = "http://127.0.0.1:8000";

/**
 * Resolve the API origin for server-side requests.
 * Browser requests use relative URLs and are proxied by next.config.ts so the
 * frontend and backend share one public origin.
 */
export function atlasApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return "";
  }

  const configured = process.env.ATLAS_API_URL?.trim();

  if (configured) {
    let normalized = configured;
    while (normalized.endsWith("/")) {
      normalized = normalized.slice(0, -1);
    }
    return normalized;
  }

  if (process.env.NODE_ENV === "development") {
    return LOCAL_API_BASE_URL;
  }

  throw new Error("ATLAS_API_URL is not configured.");
}

export function atlasApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const baseUrl = atlasApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}
