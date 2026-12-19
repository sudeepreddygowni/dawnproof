import Link from "next/link";
import { loginMode } from "../../lib/identity.ts";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const mode = loginMode();
  return (
    <main className="wrap landing">
      <section className="hero">
        <p className="over">dawnproof / Console</p>
        <h1>Sign in</h1>
        {error === "auth" && (
          <p role="alert">
            GitHub sign-in failed or expired. Please try again.
          </p>
        )}
        {mode === "synthetic" ? (
          <>
            <p className="lead">
              Synthetic local test accounts. No GitHub access or live data.
            </p>
            <div className="actions">
              <form method="post" action="/api/auth/synthetic?user=alice">
                <button type="submit" className="btn primary">
                  Sign in as Alice
                </button>
              </form>
              <form method="post" action="/api/auth/synthetic?user=bob">
                <button type="submit" className="btn">
                  Sign in as Bob
                </button>
              </form>
            </div>
          </>
        ) : mode === "github" ? (
          <>
            <p className="lead">
              Use GitHub to confirm your identity. Repository access is
              separate: select public repositories you own or administer when
              installing the GitHub App. Sign in again after changing access.
            </p>
            <a className="btn primary" href="/api/auth/start">
              Sign in with GitHub
            </a>
          </>
        ) : (
          <p className="lead">
            Sign-in is unavailable. An administrator must configure GitHub and
            the control database.
          </p>
        )}
      </section>
      <Link href="/">Back to dawnproof</Link>
    </main>
  );
}
