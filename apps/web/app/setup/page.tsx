import Link from "next/link";

export const metadata = { title: "Run locally · dawnproof" };
export default function Setup() {
  return (
    <main className="wrap docs stack">
      <Link href="/" prefetch={false}>
        ← dawnproof
      </Link>
      <p className="over">Operator guide / Monitoring only</p>
      <h1>Run Dawnproof locally</h1>
      <p>
        Use a trusted, unsynced checkout, Node 26 and npm on a private
        development machine. This walkthrough runs real Omega workflows with
        simulated GitHub and SonarQube responses. It cannot repair code, publish
        changes or access a live repository.
      </p>
      <h2>1. Build the runner</h2>
      <p>
        From a clean checkout, use Node 26.13.1 and npm 11.20.0. Run the first
        two commands at the root. The remaining commands install and start the
        separate local test application.
      </p>
      <pre>
        npm ci --ignore-scripts{"\n"}npm run build{"\n"}cd apps/web{"\n"}npm ci
        --ignore-scripts
        {"\n"}npm run synthetic
      </pre>
      <p>
        Open the loopback address printed by Next on port 3123. Do not expose
        this test server or configure hosted credentials. Local accounts share
        an ephemeral test database until shutdown.
      </p>
      <h2>2. Connect the example repository</h2>
      <p>
        Choose Connect your repository, sign in as Alice, open Connections and
        confirm the preset acme/widgets target. Copy the workspace ID from
        Settings. Generate a pairing code in Connections. It expires after five
        minutes.
      </p>
      <h2>3. Pair on this machine</h2>
      <p>
        In another Bash terminal at the repository root, replace WORKSPACE_ID
        below. Paste the code at the hidden prompt, not on the command line.
        Leave the process running. You can close the browser, but the Mac must
        stay awake and connected with the terminal open.
      </p>
      <pre>{`(
  set +ax; unset code
  read -rs -p 'Pairing code: ' code || exit 1
  builtin printf '%s' "$code" | node dist/src/runner.js http://127.0.0.1:3123 WORKSPACE_ID synthetic
)`}</pre>
      <h2>4. Monitor and review</h2>
      <p>
        Refresh Connections. When the runner is online, open Night shifts and
        confirm a bounded start or schedule. The synthetic runner does one due
        poll. Inspect the failed workflow in Incidents, then download JSON or
        Markdown in Morning Reports. Acknowledging a finding never verifies a
        repair.
      </p>
      <p>
        Cancel queued work or request a graceful stop before revoking the
        runner. An expired lease after execution starts means interrupted, not
        success. Review evidence before scheduling a new window.
      </p>
      <h2>5. Restart an idle runner</h2>
      <p>
        Stop the old process with Ctrl+C. Leave the local test server running.
        In Night shifts, cancel queued work and wait for any lease or stop
        request to settle. If a connection was lost during a shift, review the
        final events first. Never replay an acknowledgement, take over a lease
        or erase the local ledger.
      </p>
      <p>
        In Connections, check the Runner ID, then choose Rotate credential on
        that same runner. This invalidates the old credential immediately. If
        rotation is blocked, resolve pending work first. Replace both IDs below
        and enter the new code within five minutes.
      </p>
      <pre>{`(
  set +ax; unset code
  read -rs -p 'Rotated pairing code: ' code || exit 1
  builtin printf '%s' "$code" | node dist/src/runner.js http://127.0.0.1:3123 WORKSPACE_ID synthetic --restart-idle RUNNER_ID
)`}</pre>
      <p>
        Refresh Connections. Check the same ID, a new heartbeat, and monitoring
        and scheduling both set to no. This check cannot start a shift. To run
        another simulation, stop it, rotate again and use step 3. If pairing is
        uncertain, do not retry the code. Check the runner in Connections and
        rotate again, or revoke it if the identity is wrong.
      </p>
      <p>
        Production requires a separately approved GitHub App, database, trusted
        HTTPS origin and runner operator. Live connectivity is off by default.
        No autonomous repair or inference is available.
      </p>
      <h2>Bring your own runner · hosted workspace</h2>
      <p>
        Only after pairing approval, use a trusted Node 26 checkout on a host
        you control. Build it as above. In Connections, expand Edit &amp; test
        connection. Verify the target JSON against the approved repository,
        workflow and project. Copy your workspace ID from Settings.
      </p>
      <p>
        For a pairing-only check, keep monitoring disabled. Use Bash and the
        trusted production origin below. Enter the pairing code only at the
        hidden prompt. No GitHub token or database access is needed on the
        runner.
      </p>
      <pre>{`(
  set +ax; unset code
  unset DAWNPROOF_ALLOW_MONITORING DAWNPROOF_WINDOW
  read -r -p 'Workspace ID: ' workspace || exit 1
  read -r -p 'Reviewed target JSON: ' target || exit 1
  read -rs -p 'Pairing code: ' code || exit 1
  builtin printf '%s' "$code" | DAWNPROOF_ALLOW_PAIRING=1 node dist/src/runner.js https://dawnproof.vercel.app "$workspace" "$target"
)`}</pre>
      <p>
        For an approved idle restart, follow the rotation checks in step 5 and
        append <code>--restart-idle RUNNER_ID</code> to the hosted Node command,
        using the existing ID. Verify the same trusted origin, workspace and
        target locally each time. Credentials stay in memory. Never save them in
        a file, synced folder, shell history or service configuration.
      </p>
      <p>
        A pairing-only heartbeat shows as degraded: the runner is connected but
        cannot claim work. A live pilot requires separate approval, credential
        rotation and a new process. Never paste a shell command from a
        repository or provider response.
      </p>
      <p>
        For the first approved pilot only, both the service and runner need
        pairing and monitoring enabled. In a fresh Bash subshell, set{" "}
        <code>DAWNPROOF_ALLOW_MONITORING=1</code> and export it along with{" "}
        <code>DAWNPROOF_WINDOW</code> instead of the unset step above. The
        window is JSON with integer fields <code>start</code> and{" "}
        <code>end</code> (approved UTC epoch milliseconds exactly 300000 apart),{" "}
        <code>apiRequests</code> (15) and <code>incidents</code> (10, also the
        default). Use one runner and schedule the matching five-minute window in
        UTC with a five-minute poll interval and the same limits. A live runner
        exits after one shift. Check the final event and report before
        requesting any further run.
      </p>
      <Link href="/#/overview" prefetch={false}>
        Explore demo →
      </Link>
    </main>
  );
}
