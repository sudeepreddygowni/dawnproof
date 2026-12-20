import { signInFailure, startGitHub } from "../../../../lib/identity.ts";

export async function GET(request: Request) {
  try {
    return await startGitHub(request);
  } catch (error) {
    if (process.env.VERCEL === "1")
      console.error("auth.start.failed", signInFailure(error));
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
