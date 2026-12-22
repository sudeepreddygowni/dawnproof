# Daybreak → Slack: owner handoff

**Off by default. No live message or channel verification is implied.** Slack is a separate external write, not part of the read-only monitoring budget. The full Morning Report stays local. A failed notification must not make a completed report unavailable or restart the shift.

## One approved destination, one approved run

In an approved workspace, create a private channel such as `#dawnproof-morning`, review its membership and join it. The `continuous` CLI alone invokes notification after all five files are validated and written. Its terminal JSON includes `slack` separately from `run.status`. A saved `report` view, the connected dashboard and ordinary export never send. Do not put the secret into the default no-Slack launch command. Configure the three values below privately for an explicitly approved invocation only; use a distinct run ID for a labeled test. For manual follow-up, confirm channel history with the owner first, obtain fresh approval and share only a reviewed, redacted extract, not the private artifacts.

1. With workspace-owner approval, create or select a dedicated [Slack app](https://api.slack.com/apps). Turn on **Incoming Webhooks → Activate Incoming Webhooks**, choose **Add New Webhook to Workspace**, verify the workspace and audience, select the channel and authorize. For a private channel, join it first. Use a restricted channel whose members may see the summary. No bot token, channel override, history access or app-wide posting permissions are needed.
2. Store the resulting URL in the owner's secret manager. It is a write credential. Never paste it into source, shell arguments, issue threads, screenshots, logs, `.env` files or agent prompts. Revoke and replace a leaked hook; verify the audience again before approving the replacement. Only standard `https://hooks.slack.com/services/…` app webhooks are supported, not Workflow Builder, GovSlack, proxy endpoints or redirects.
3. Independently pin **the exact URL** for the approved channel. In a trusted, non-traced local process with the secret already injected, this offline command prints only the lowercase SHA-256 of its exact UTF-8 bytes (no added newline):

   ```sh
   node --input-type=module -e 'import {createHash} from "node:crypto"; console.log(createHash("sha256").update(process.env.DAWNPROOF_SLACK_WEBHOOK_URL).digest("hex"))'
   ```

   Keep the approved digest separate from the secret. Do not derive the expected pin from the runtime URL at send time. The pin detects substitution, not channel membership changes; confirm the installation in Slack.
4. Obtain specific human approval for **this run ID and this destination**, including permission to share the data below. Supply only to the trusted reporting process for that invocation:

   | Variable | Value |
   | --- | --- |
   | `DAWNPROOF_SLACK_APPROVED_RUN_ID` | Exact non-sensitive `run.id`, never a wildcard or reusable schedule |
   | `DAWNPROOF_SLACK_DESTINATION_SHA256` | Independently approved lowercase digest |
   | `DAWNPROOF_SLACK_WEBHOOK_URL` | Secret manager's unchanged URL |

   Remove all three after use. Never expose them to repair workers, builds or tests. A model, report or prior receipt cannot grant permission. Use the same authoritative state root on replay; do not reuse run IDs across namespaces.

## What goes out

Only after successful ledger validation and final export, `await deliverSlack(report, reportDirectory)` checks the private terminal continuous-monitor Morning v2 JSON against the supplied report. It sends one deterministic summary: approved ID, report fingerprint, finish time, provenance, observed health and check binding, scorecard, gaps and failures, up to three prioritized decisions (including carried incidents), repair and agent counts, Omega recovery and SonarQube metrics. Unconfirmed evidence is not a pass. No raw issue prose, session details, logs, patches, private paths or full files. Public Dawnproof `main` observations can link to a specific GitHub commit, a bound workflow attempt and the **current**, not historical, SonarQube dashboard. Synthetic or mixed inputs get no public links. Other references point into local `morning-report.json`.

The message uses at most eight section blocks. The top-level fallback includes all the same information for screen readers. Only generated public links use Slack markup; link and media unfurls are requested off. See Slack's [webhook setup and responses](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/), [50-block message limit](https://docs.slack.dev/reference/block-kit/blocks/), [3,000-character section limit](https://docs.slack.dev/reference/block-kit/blocks/section-block/) and [accessibility and recommended 4,000-character text limit](https://docs.slack.dev/reference/methods/chat.postMessage/).

## Receipts and recovery

`report-<id>.slack/` is a private **sibling** of `report-<id>/`, not a sixth report artifact. Exclusive directory creation reserves the run. `reservation.json` and `attempt.json` are flushed before dispatch; `result.json` is flushed afterwards. Each includes the run and handover IDs, report-file, payload and destination digests, state and UTC time. The result includes HTTP `status` and `responseAt` (null if no response). No response body, headers or exception text are saved. The attempt marks intent to dispatch, not proof of network activity.

| Returned state | Meaning / action |
| --- | --- |
| `disabled` | All three variables absent. No send. |
| `blocked` | Invalid configuration, unsafe or mismatched report, or reservation unavailable. Check locally; do not infer anything about an earlier invocation. |
| `delivered` | Slack returned HTTP 200 and plain `ok` (or a matching completed receipt exists). Not proof that anyone read it. |
| `rejected` | HTTP 4xx other than 408, including 429. Check app authorization, channel and payload; no automatic retry. |
| `ambiguous` | Includes timeout (10 seconds), 408, redirect, 5xx, unexpected acknowledgement, active or interrupted writer, torn records or identity mismatch. **Do not resend.** Reconcile the run ID and fingerprint with the channel owner and private ledger. |

There is no exactly-once guarantee. An existing sidecar, even empty, prevents another dispatch. Preserve it with the report during backup and restore, including incomplete claims. Never delete it to retry, change the destination to force another send, or restore a pre-attempt copy to an active sender. If reconciliation is impossible, use the retained local report and leave the claim quarantined. Any separate follow-up needs its own human decision.

Offline coverage: `npm run build && node --test dist/test/slack.test.js` uses injected observations and mocked transport, including a process killed during dispatch. It does not exercise a real webhook.
