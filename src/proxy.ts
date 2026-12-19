import { NextResponse, type NextRequest } from "next/server";
import { checkSameOrigin } from "@/lib/server/csrf";

/**
 * CSRF guard for the API: state-changing requests (POST / PATCH / PUT / DELETE) must come from the app's own
 * origin. Rules and reasoning: src/lib/server/csrf.ts.
 */
export function proxy(request: NextRequest) {
  const verdict = checkSameOrigin(request.method, request.headers);
  if (verdict.ok) return NextResponse.next();
  console.warn(`[aniq] blocked ${request.method} ${request.nextUrl.pathname}: ${verdict.reason}`);
  return NextResponse.json(
    { error: { code: "forbidden_origin", message: "Запрос с другого сайта отклонён" } },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export const config = {
  matcher: "/api/:path*",
};
