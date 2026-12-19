import Link from 'next/link';

export const metadata = { title: 'Run locally · dawnproof' };
export default function Setup() {
  return (
    <main className="wrap docs stack">
      <Link href="/" prefetch={false}>
        ← dawnproof
      </Link>
      <p className="over">Operator guide / Monitoring only</p>
      <h1>Run Dawnproof locally</h1>
      <p>
        Use a trusted checkout, Node 26 and npm on a private development machine. This walkthrough
        runs real Omega workflows with simulated GitHub and SonarQube responses. It cannot repair
        code, publish changes or access a live repository.
      </p>
      <h2>1. Build the runner</h2>
      <p>
        In a clean checkout with the locked dependencies installed, run these commands from the
        root. The web application has a separate lockfile.
      </p>
      <pre>
        npm run build{'\n'}cd apps/web{'\n'}npm run synthetic
      </pre>
      <p>
        Open the loopback address printed by Next on port 3123. Do not expose this test server or
        configure hosted credentials. Local accounts share an ephemeral test database until
        shutdown.
      </p>
      <h2>2. Connect the example repository</h2>
      <p>
        Choose Connect your repository, sign in as Alice, open Connections and confirm the preset
        acme/widgets target. Copy the workspace ID from Settings. Generate a pairing code in
        Connections. It expires after five minutes.
      </p>
      <h2>3. Pair on this machine</h2>
      <p>
        In another Bash terminal at the repository root, replace WORKSPACE_ID below. Paste the code
        at the hidden prompt, not on the command line. Leave the process running.
      </p>
      <pre>{`read -rs -p 'Pairing code: ' code
printf '%s' "$code" | node dist/src/runner.js http://127.0.0.1:3123 WORKSPACE_ID synthetic
unset code`}</pre>
      <h2>4. Monitor and review</h2>
      <p>
        Refresh Connections. When the runner is online, open Night shifts and confirm a bounded
        start or schedule. The synthetic runner does one due poll. Inspect the failed workflow in
        Incidents, then download JSON or Markdown in Morning Reports. Acknowledging a finding never
        verifies a repair.
      </p>
      <p>
        Cancel queued work or request a graceful stop before revoking the runner. An expired lease
        after execution starts means interrupted, not success. Review evidence before scheduling a
        new window.
      </p>
      <p>
        Production requires a separately approved GitHub App, database, trusted HTTPS origin and
        runner operator. Live connectivity is off by default. No autonomous repair or inference is
        available.
      </p>
      <h2>Bring your own runner · hosted workspace</h2>
      <p>
        Only after pairing approval, use a trusted Node 26 checkout on a host you control. Build it
        as above. In Connections, expand Edit &amp; test connection. Verify the target JSON against
        the approved repository, workflow and project. Copy your workspace ID from Settings.
      </p>
      <p>
        For a pairing-only check, keep monitoring disabled. Use Bash and the trusted production
        origin below. Enter the pairing code only at the hidden prompt. No GitHub token or database
        access is needed on the runner.
      </p>
      <pre>{`unset DAWNPROOF_ALLOW_MONITORING DAWNPROOF_WINDOW
read -r -p 'Workspace ID: ' workspace
read -r -p 'Reviewed target JSON: ' target
read -rs -p 'Pairing code: ' code
printf '%s' "$code" | DAWNPROOF_ALLOW_PAIRING=1 node dist/src/runner.js https://dawnproof.vercel.app "$workspace" "$target"
unset code`}</pre>
      <p>
        A pairing-only runner reports a heartbeat with monitoring disabled. Rotate its credential
        before an approved execution. Never paste a shell command from a repository or provider
        response.
      </p>
      <Link href="/#/overview" prefetch={false}>
        Explore demo →
      </Link>
    </main>
  );
}
