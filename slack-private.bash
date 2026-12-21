#!/bin/bash
# Owner terminal only. Start via env -i, never via an agent or a recorded terminal.
set +x +v
set -eu -o pipefail
umask 077
ulimit -c 0
[[ -t 0 && -t 1 && -t 2 ]] || exit 2
case "${1-}" in
  pin) [[ $# == 1 ]] || exit 2 ;;
  slack-check|slack-test) [[ $# == 3 && $2 =~ ^[a-f0-9]{64}$ && $3 =~ ^[a-f0-9]{64}$ ]] || exit 2 ;;
  *) exit 2 ;;
esac
unset DAWNPROOF_SLACK_WEBHOOK_URL DAWNPROOF_SLACK_DESTINATION_SHA256 DAWNPROOF_SLACK_APPROVED_RUN_ID
# Disable echo before displaying either prompt, even with instant autofill.
original=$(/bin/stty -g)
trap '/bin/stty "$original"' EXIT
trap 'exit 2' INT TERM HUP
/bin/stty -echo
IFS= read -r -s -p 'Webhook (hidden): ' DAWNPROOF_SLACK_WEBHOOK_URL
printf '\n' >&2
[[ -n $DAWNPROOF_SLACK_WEBHOOK_URL ]] || exit 2
if [[ $1 == pin ]]; then
  # Bash builtin: no credential in argv. The private digest is not the URL.
  builtin printf '%s' "$DAWNPROOF_SLACK_WEBHOOK_URL" | /usr/bin/shasum -a 256
  exit
fi
IFS= read -r -s -p 'Previously approved SHA-256 (hidden): ' DAWNPROOF_SLACK_DESTINATION_SHA256
printf '\n' >&2
/bin/stty "$original"
trap - EXIT INT TERM HUP
if [[ $1 == slack-test ]]; then
  IFS= read -r -p 'One test to the verified private #dawnproof-morning-report. Type SEND ONE TEST to approve: ' consent
  [[ $consent == 'SEND ONE TEST' ]] || exit 2
  export DAWNPROOF_SLACK_APPROVED_RUN_ID=final-dawn-slack-test
fi
export DAWNPROOF_SLACK_WEBHOOK_URL DAWNPROOF_SLACK_DESTINATION_SHA256
exec ../node-26.13.1 install-runtime.mjs verified "$2" "$3" "$1"
