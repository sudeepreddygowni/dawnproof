import { finishGitHub } from "../../../../lib/identity.ts";

export async function GET(request: Request) {
  try {
    return await finishGitHub(request);
  } catch {
    // Never reflect OAuth parameters, provider errors or the callback URL.
    return new Response(null, {
      status: 303,
      headers: {
        Location: "/login?error=auth",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
}
