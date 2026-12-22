# Owner-only Slack setup · Final Dawn

**No credential belongs in chat, Tirion, a shared terminal, recording, command line, file in the checkout, shell profile or `.env`.** Use your own unrecorded local Terminal on the trusted Mac. Keep terminal logging, screen sharing, clipboard history and cross-device clipboard transfer off for this procedure. Prefer password-manager direct entry. No bot token is needed. This procedure does not initialize a shift or configure future sends.

## 1 · Confirm the destination

In the Dawnproof workspace, verify the lock icon, membership and lack of unapproved external sharing for `#dawnproof-morning-report`. Join the private channel. In the existing [Slack app](https://api.slack.com/apps), select **Incoming Webhooks → Activate Incoming Webhooks → Add New Webhook to Workspace**. Check the workspace and channel before **Allow**. If already installed, verify that row instead of adding a duplicate. Retain only webhook permission. Store the exact app webhook privately in your password manager. Incoming webhooks choose the channel at installation; the engine cannot read its name or verify privacy. Do not use a proxy, workflow URL or redirect. See [Slack’s webhook guide](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/).

## 2 · Verify the local release, no credential yet

Use **only** this directory, not an older staged copy. Run the following in a fresh local Terminal. Stop on any error or mismatch. The identifiers below are public software digests, **not** the private destination pin.

```sh
cd "$HOME/Library/Application Support/Dawnproof/runtime-338d712b4a00e95558ff0a5b24b0a189ceabc62e"
SOURCE=380d40f9d11853a959a1bef8ddf295bdd5573c7963214e26cda5c7d790993fcb
SEAL=93c629605e3ebaa6c61fb752937c7aac658ed1abd8919fe9f4e3b91eed779a2e
/usr/bin/shasum -a 256 ../node-26.13.1 install-runtime.mjs slack-private.bash
```

Expected in order:

```text
266dec4dce3a6cdcf5cdc38722a00cf5ae6a12cc51068d2a227655bbb75751ec  ../node-26.13.1
2ef404f0322c90e98ce52fbed8f6662955a8c381a98b481debd31a692cb6273e  install-runtime.mjs
469541ee5ed4ff123263b6cac596608ddb9b3413f5ad5a5a99dfcb025e692e3c  slack-private.bash
```

```sh
/usr/bin/env -i PATH=/usr/bin:/bin ../node-26.13.1 install-runtime.mjs seal "$SOURCE"
```

Require revision `338d712b4a00e95558ff0a5b24b0a189ceabc62e` and the `SEAL` above. Older runtime directories are superseded; do not use them. Do not accept a newly computed replacement.

## 3 · Pin once, then check offline

In the same private Terminal run:

```sh
/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash --noprofile --norc slack-private.bash pin
```

Wait for `Webhook (hidden):` before entering the single-line value from the verified Slack installation. Press Return. Save **only the first 64 hex characters** of the local digest in a separate, trusted password-manager entry labeled with the workspace and channel. Do not include the trailing spaces or dash. Do not share the digest or recalculate it from a replacement URL when sending. A changed credential needs new destination verification and approval.

```sh
/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash --noprofile --norc slack-private.bash slack-check "$SOURCE" "$SEAL"
```

Wait for each hidden prompt. Enter the webhook, then the independently saved digest. Require `{"pinMatches":true,"sent":false}`. This checks the supported shape and exact pin offline; it does **not** contact Slack or verify the audience. Stop here pending approval. Communicate only privacy verified / pin matched or a non-sensitive failure category. Do not paste terminal transcripts or screenshots.

## 4 · Only after explicit approval of one test

This command sends only a configuration test. Step 5 is separate and can send a real report. Ensure the private parent is safe for a persistent receipt. With the same verified release and destination, run it yourself, outside Tirion. Enter the two hidden values as above. Type `SEND ONE TEST` at the consent prompt only to authorize this exact message. Anything else cancels before dispatch.

```sh
/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash --noprofile --norc slack-private.bash slack-test "$SOURCE" "$SEAL"
```

> Dawnproof · Configuration test only. No shift has been reported. Please confirm receipt in the approved channel.

The helper scopes `DAWNPROOF_SLACK_WEBHOOK_URL` and `DAWNPROOF_SLACK_DESTINATION_SHA256` to its short-lived process and sets `DAWNPROOF_SLACK_APPROVED_RUN_ID=final-dawn-slack-test` only for the approved test. It does not persist the URL. Avoid untrusted local processes that can inspect process environments. Close the private terminal after use. The owner-only `configuration-test.slack/` sibling of the runtime holds one cross-version reservation, attempt and result, with timestamps and fingerprints, never the webhook. Preserve it, even if empty or incomplete.

## 5 · Official window with one final report (separate approval)

Only after state initialization and explicit window approval. From the same directory, in a persistent, unrecorded Terminal on AC power with the lid open:

```sh
/usr/bin/env -i PATH=/usr/bin:/bin /bin/bash --noprofile --norc slack-private.bash run "$SOURCE" "$SEAL" final-dawn-YYYYMMDD START END
```

`START`/`END` are IST timestamps like `2026-12-21T23:00:00+05:30`, eight hours apart, in the future. Enter the two hidden values, then type `DELIVER FINAL REPORT`. The engine rejects an incomplete, unpinned or mismatched Slack configuration before claiming the window. `caffeinate -is` prevents idle and AC sleep only; it does not survive lid close, shutdown or battery loss. The URL and pin are in the launch process environment for the duration of the shift, not saved as configuration. Use a trusted private session. If privacy, receipt or pin is uncertain, choose the [local-only command](runtime.md) before launch instead.

`delivered` means Slack acknowledged the request, not that the right channel received it. Confirm the text, app, destination and timestamp in Slack; report only the outcome and UTC time. For `blocked`, `rejected`, `ambiguous`, interruption or missing confirmation, **do not retry or delete receipts**. Reconcile privately. No automatic retries, no exactly-once guarantee. The final report needs separate approval for the real run ID, not the test ID. A private Slack message is not a public submission link.
