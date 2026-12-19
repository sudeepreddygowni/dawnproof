import { startGitHub } from "../../../../lib/identity.ts";

export async function GET(request: Request) {
  try {
    return await startGitHub(request);
  } catch {
    return new Response(
      "Sign-in unavailable. Check GitHub and storage configuration, then retry from /login.",
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "text/plain; charset=utf-8",
          "Referrer-Policy": "no-referrer",
        },
      },
    );
  }
}
