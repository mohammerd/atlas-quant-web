import { NextResponse, type NextRequest } from "next/server";
import { getNeonAuth } from "@/lib/auth/server";

const auth = getNeonAuth();

function authNotConfigured(_request: NextRequest) {
  void _request;
  // CI browser tests run without Neon credentials. Keep the bypass explicitly
  // scoped to the local Playwright server; deployed environments remain fail-closed.
  if (process.env.ATLAS_E2E_TEST_MODE === "1") {
    return NextResponse.next();
  }

  return NextResponse.json(
    { status: "not_ready", dependency: "authentication" },
    { status: 503 }
  );
}

export default auth?.middleware({
  loginUrl: "/auth/sign-in",
  publicRoutes: [
    "/auth/sign-in",
    "/auth/sign-up",
    "/auth/verify-email",
    "/auth/forgot-password",
    "/auth/reset-password"
  ]
}) ?? authNotConfigured;

export const config = {
  // FastAPI verifies its own bearer tokens and authorization. Do not redirect
  // API requests to the sign-in page before the same-origin rewrite runs.
  matcher: ["/((?!api/v1|_next/static|_next/image|favicon.ico).*)"]
};
