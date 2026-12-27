const LOCAL_API_BASE_URL = "http://127.0.0.1:8000";

/**
 * Resolve the separately deployed Atlas API origin.
 * NEXT_PUBLIC_ATLAS_API_URL is deliberately an origin/base URL, not an API path.
 */
export function atlasApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_ATLAS_API_URL?.trim();

  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  if (process.env.NODE_ENV === "development") {
    return LOCAL_API_BASE_URL;
  }

  throw new Error("NEXT_PUBLIC_ATLAS_API_URL is not configured.");
}

export function atlasApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${atlasApiBaseUrl()}${normalizedPath}`;
}
