#!/usr/bin/env python3
import hashlib
import html
import json
import re
from collections import Counter
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
P1 = ROOT / 'runs/operation-daybreak/phase-01'
OUT = ROOT / 'runs/operation-daybreak/final-dawn-morning-report-redesigned.html'


def require(condition, message):
    if not condition:
        raise ValueError(message)

audit = json.loads((P1 / 'audit.json').read_text())
manifest = json.loads((P1 / 'manifest.json').read_text())
owner = json.loads((P1 / 'owner-attestation.json').read_text())
orig_html = (P1 / 'morning-report.html').read_text()
sha_sums = [line.strip().split(None, 1) for line in (P1 / 'SHA256SUMS').read_text().splitlines() if line.strip()]
rows = [json.loads(line) for line in (P1 / 'public-timeline.jsonl').read_text().splitlines() if line.strip()]

def esc(v):
    return html.escape(str(v), quote=True)

def parse_ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))

def to_ist(s):
    dt = parse_ts(s).astimezone(timezone(timedelta(hours=5, minutes=30)))
    return dt.strftime('%H:%M:%S')

def to_ist_hm(s):
    dt = parse_ts(s).astimezone(timezone(timedelta(hours=5, minutes=30)))
    return dt.strftime('%H:%M')

# Extract exact per-poll CI collection timestamps from the sealed HTML report
poll_ci_collected = {}
for m in re.finditer(r'<li><strong>Poll (\d+) · [^<]+</strong>(.*?)</li>', orig_html, re.S):
    num = int(m.group(1))
    cm = re.search(r'collected (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)', m.group(2))
    poll_ci_collected[num] = cm.group(1) if cm else None
require(sum(1 for v in poll_ci_collected.values() if v) == 31, 'Expected 31 CI collected timestamps')

# Parse polls, heartbeats, events
polls = sorted([r for r in rows if r['type'] == 'poll'], key=lambda r: r['index'])
beats = [r for r in rows if r['type'] == 'heartbeat']
type_counts = Counter(r['type'] for r in rows)

require(len(polls) == 32, 'Expected 32 polls')
require(len(beats) == 483, 'Expected 483 heartbeats')
require(len(rows) == 1995, 'Expected 1995 timeline rows')

# Compute poll durations in ms
for p in polls:
    p['_num'] = p['index'] + 1
    p['_durMs'] = round((parse_ts(p['completed']) - parse_ts(p['at'])).total_seconds() * 1000)
    p['_ciCollected'] = poll_ci_collected.get(p['_num'])
    p['_ist'] = to_ist(p['at'])
    p['_istHm'] = to_ist_hm(p['at'])

# Extract exact sequence around Poll 20 failure (seq 1244..1263)
fail_seq = [r for r in rows if r.get('sequence') is not None and 1244 <= r['sequence'] <= 1263]
fail_seq.sort(key=lambda r: r['sequence'])

# Extract exact workflow run ID for every poll from omega.workflow in order
wf_events = sorted([r for r in rows if r['type'] == 'omega.workflow'], key=lambda r: r['sequence'])
require(len(wf_events) == 32, 'Expected 32 Omega workflow events')
for i, wf in enumerate(wf_events):
    polls[i]['_workflow'] = wf['id']

# Verify Poll 20 (index 20) workflow ID matches audit.json
require(polls[20]['_workflow'] == audit['collectionFailure']['workflow'], 'Poll 20 workflow mismatch')

# Heartbeat gap stats
gaps = [round((parse_ts(beats[i]['at']) - parse_ts(beats[i - 1]['at'])).total_seconds() * 1000) for i in range(1, len(beats))]
min_gap, max_gap = min(gaps), max(gaps)
avg_gap = sum(gaps) / len(gaps)

# Sonar details from sealed report
sonar_collected_match = re.search(r'<dt>Collected</dt><dd>([^<]+)</dd>', orig_html)
sonar_age_match = re.search(r'<dt>Analysis age at collection</dt><dd>([^<]+)</dd>', orig_html)
sonar_collected = sonar_collected_match.group(1) if sonar_collected_match else '—'
sonar_age = sonar_age_match.group(1) if sonar_age_match else '—'

gate_conditions = re.findall(r'<li>(new_[^:]+): ([^·]+) · ([^ ]+) \(([^)]+)\)</li>', orig_html)
require(len(gate_conditions) == 5, 'Expected 5 SonarQube gate conditions')

measures = re.findall(r'<tr><th scope="row">([^<]+)</th><td>([^<]+)</td><td>([^<]+)</td><td>([^<]+)</td></tr>', orig_html)
require(len(measures) == 14, 'Expected 14 SonarQube measures')

# Verify sha256 of sealed files hasn't drifted
for exp_sha, fname in sha_sums:
    data = (P1 / fname).read_bytes()
    actual = hashlib.sha256(data).hexdigest()
    require(actual == exp_sha, f'Hash mismatch on {fname}')

# ---- Build inline SVG charts ----

# Chart 1: 32-poll latency & status bar chart (with owner-testimony unattended band)
w1, h1 = 960, 276
pad_l, pad_r, pad_t, pad_b = 48, 20, 42, 46
cw1 = w1 - pad_l - pad_r
ch1 = h1 - pad_t - pad_b
y_max = 12000  # 12s clean top tick
bar_step = cw1 / len(polls)
bar_w = bar_step - 5

chart1_bars = []
# Unattended window (owner testimony: ~23:30 IST = index 2 onwards through 07:00 IST)
unatt_x = pad_l + 2 * bar_step - 2.5
chart1_bars.append(
    f'<rect x="{unatt_x:.1f}" y="{pad_t}" width="{cw1 - (unatt_x - pad_l):.1f}" height="{ch1}" '
    f'fill="var(--tint)" opacity="0.55"/>'
    f'<line x1="{unatt_x:.1f}" y1="{pad_t - 18}" x2="{unatt_x:.1f}" y2="{pad_t}" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2 2"/>'
    f'<text x="{unatt_x + 6:.1f}" y="{pad_t - 10}" class="svg-note">Owner-reported unattended interval (~23:30–07:00 IST · testimony only)</text>'
)
# Horizontal grid lines
for sec in [0, 3, 6, 9, 12]:
    y = pad_t + ch1 - (sec * 1000 / y_max) * ch1
    chart1_bars.append(
        f'<line x1="{pad_l}" y1="{y:.1f}" x2="{w1 - pad_r}" y2="{y:.1f}" stroke="var(--line)" stroke-width="1"/>'
        f'<text x="{pad_l - 8}" y="{y + 4:.1f}" text-anchor="end" class="svg-axis">{sec}s</text>'
    )
for p in polls:
    i = p['index']
    x = pad_l + i * bar_step + 2.5
    failed = p['ci'] != 'passed'
    bar_h = max(6 if failed else 3, (p['_durMs'] / y_max) * ch1)
    y = pad_t + ch1 - bar_h
    fill = 'var(--bad)' if failed else 'var(--good)'
    title = (
        f"Poll {p['_num']} (index {i}) · {p['_ist']} IST ({p['at']})\n"
        f"Duration: {p['_durMs']} ms · CI: {p['ci']} · Sonar: {p['sonar']}\n"
        f"Route: {p['action']}"
    )
    if failed:
        # Highlight vertical column behind failed poll
        chart1_bars.append(
            f'<rect x="{x - 2:.1f}" y="{pad_t}" width="{bar_w + 4:.1f}" height="{ch1}" '
            f'fill="var(--bad)" opacity="0.10"/>'
            f'<line x1="{x + bar_w / 2:.1f}" y1="{pad_t + 34}" x2="{x + bar_w / 2:.1f}" y2="{y - 6:.1f}" '
            f'stroke="var(--bad)" stroke-dasharray="3 3" stroke-width="1"/>'
            f'<text x="{x + bar_w / 2:.1f}" y="{pad_t + 16}" text-anchor="middle" class="svg-bad">Poll 21</text>'
            f'<text x="{x + bar_w / 2:.1f}" y="{pad_t + 29}" text-anchor="middle" class="svg-bad-sub">95 ms · net fail</text>'
        )
    chart1_bars.append(
        f'<rect class="poll-bar" data-poll="{p["_num"]}" x="{x:.1f}" y="{y:.1f}" '
        f'width="{bar_w:.1f}" height="{bar_h:.1f}" fill="{fill}" tabindex="0" role="button" '
        f'aria-label="Inspect Poll {p["_num"]}: {p["ci"]}, {p["_durMs"]} milliseconds">'
        f'<title>{esc(title)}</title></rect>'
    )
    if i in (0, 4, 8, 12, 16, 20, 24, 28, 31):
        cls = 'svg-bad-sub' if i == 20 else 'svg-axis'
        chart1_bars.append(
            f'<text x="{x + bar_w / 2:.1f}" y="{h1 - 20}" text-anchor="middle" class="{cls}">{p["_istHm"]}</text>'
            f'<text x="{x + bar_w / 2:.1f}" y="{h1 - 6}" text-anchor="middle" class="svg-sub">#{p["_num"]}</text>'
        )
chart1_svg = (
    f'<svg viewBox="0 0 {w1} {h1}" class="chart" role="img" '
    f'aria-label="Bar chart of duration and outcome for all 32 scheduled overnight polls. Poll 21 at 04:00 IST failed at 95 milliseconds due to a network failure; all other 31 polls passed.">'
    + ''.join(chart1_bars) + '</svg>'
)

# Chart 2: Cumulative API Request Budget Curve across 483 heartbeats
w2, h2 = 520, 220
p2l, p2r, p2t, p2b = 44, 16, 20, 34
cw2 = w2 - p2l - p2r
ch2 = h2 - p2t - p2b
t0 = parse_ts(beats[0]['at']).timestamp()
t1 = parse_ts(beats[-1]['at']).timestamp()
max_req = audit['network']['budget']  # 480
pts = []
for b in beats:
    tx = p2l + ((parse_ts(b['at']).timestamp() - t0) / (t1 - t0)) * cw2
    used = max_req - b['remainingRequests']
    ty = p2t + ch2 - (used / max_req) * ch2
    pts.append((tx, ty, used, b))
poly = ' '.join(f'{x:.1f},{y:.1f}' for x, y, _, _ in pts)
area = f'{p2l},{p2t + ch2} {poly} {w2 - p2r},{p2t + ch2}'
fail_t = parse_ts(audit['collectionFailure']['at']).timestamp()
fx = p2l + ((fail_t - t0) / (t1 - t0)) * cw2
# Find closest beat after failure
fail_beat = next(b for b in beats if parse_ts(b['at']).timestamp() >= fail_t)
fy = p2t + ch2 - ((max_req - fail_beat['remainingRequests']) / max_req) * ch2
chart2_grid = ''.join(
    f'<line x1="{p2l}" y1="{p2t + ch2 - (v / max_req) * ch2:.1f}" x2="{w2 - p2r}" y2="{p2t + ch2 - (v / max_req) * ch2:.1f}" stroke="var(--line)" stroke-width="1"/>'
    f'<text x="{p2l - 6}" y="{p2t + ch2 - (v / max_req) * ch2 + 4:.1f}" text-anchor="end" class="svg-axis">{v}</text>'
    for v in [0, 120, 240, 360, 480]
)
chart2_svg = (
    f'<svg viewBox="0 0 {w2} {h2}" class="chart" role="img" '
    f'aria-label="Cumulative API request reservations across 483 heartbeats, rising from 0 to 404 of the 480 request budget with 76 unused.">'
    f'{chart2_grid}'
    f'<line x1="{p2l}" y1="{p2t}" x2="{w2 - p2r}" y2="{p2t}" stroke="var(--warn)" stroke-dasharray="4 3" stroke-width="1"/>'
    f'<text x="{p2l + 6}" y="{p2t + 12}" class="svg-warn">Budget ceiling · 480</text>'
    f'<polygon points="{area}" fill="var(--accent)" opacity="0.14"/>'
    f'<polyline points="{poly}" fill="none" stroke="var(--accent)" stroke-width="2"/>'
    f'<line x1="{fx:.1f}" y1="{p2t}" x2="{fx:.1f}" y2="{p2t + ch2}" stroke="var(--bad)" stroke-dasharray="3 3" stroke-width="1"/>'
    f'<line x1="{fx:.1f}" y1="{fy:.1f}" x2="{fx - 12:.1f}" y2="{fy - 22:.1f}" stroke="var(--bad)" stroke-width="1"/>'
    f'<circle cx="{fx:.1f}" cy="{fy:.1f}" r="4" fill="var(--bad)" stroke="var(--panel)" stroke-width="1.5"/>'
    f'<text x="{fx - 14:.1f}" y="{fy - 25:.1f}" text-anchor="end" class="svg-bad-sub">04:00 · 1 req failed</text>'
    f'<circle cx="{pts[-1][0]:.1f}" cy="{pts[-1][1]:.1f}" r="4" fill="var(--accent)" stroke="var(--panel)" stroke-width="1.5"/>'
    f'<text x="{p2l}" y="{h2 - 10}" class="svg-axis">22:58 IST</text>'
    f'<text x="{p2l + cw2 / 2:.1f}" y="{h2 - 10}" text-anchor="middle" class="svg-axis">03:00 IST</text>'
    f'<text x="{w2 - p2r}" y="{h2 - 10}" text-anchor="end" class="svg-axis">07:00 IST</text>'
    f'</svg>'
)

# Chart 3: Heartbeat gap sparkline (482 intervals)
w3, h3 = 520, 220
p3l, p3r, p3t, p3b = 44, 16, 20, 34
cw3 = w3 - p3l - p3r
ch3 = h3 - p3t - p3b
g_max = 75000
g_pts = []
for i, g in enumerate(gaps):
    gx = p3l + (i / (len(gaps) - 1)) * cw3
    gy = p3t + ch3 - (g / g_max) * ch3
    g_pts.append(f'{gx:.1f},{gy:.1f}')
y_70 = p3t + ch3 - (70000 / g_max) * ch3
y_60 = p3t + ch3 - (60000 / g_max) * ch3
chart3_grid = ''.join(
    f'<line x1="{p3l}" y1="{p3t + ch3 - (v / g_max) * ch3:.1f}" x2="{w3 - p3r}" y2="{p3t + ch3 - (v / g_max) * ch3:.1f}" stroke="var(--line)" stroke-width="1"/>'
    f'<text x="{p3l - 6}" y="{p3t + ch3 - (v / g_max) * ch3 + 4:.1f}" text-anchor="end" class="svg-axis">{v // 1000}s</text>'
    for v in [0, 25000, 50000, 75000]
)
chart3_svg = (
    f'<svg viewBox="0 0 {w3} {h3}" class="chart" role="img" '
    f'aria-label="Heartbeat interval stability across 482 gaps: minimum 47.855 seconds, average 59.976 seconds, maximum 60.007 seconds, zero interruptions.">'
    f'{chart3_grid}'
    f'<line x1="{p3l}" y1="{y_70:.1f}" x2="{w3 - p3r}" y2="{y_70:.1f}" stroke="var(--bad)" stroke-dasharray="4 3" stroke-width="1"/>'
    f'<text x="{w3 - p3r - 4}" y="{y_70 - 4:.1f}" text-anchor="end" class="svg-bad-sub">70s gap threshold</text>'
    f'<line x1="{p3l}" y1="{y_60:.1f}" x2="{w3 - p3r}" y2="{y_60:.1f}" stroke="var(--good)" stroke-dasharray="2 4" stroke-width="1" opacity="0.6"/>'
    f'<polyline points="{" ".join(g_pts)}" fill="none" stroke="var(--info)" stroke-width="1.6"/>'
    f'<text x="{p3l}" y="{h3 - 10}" class="svg-axis">Beat 1→2</text>'
    f'<text x="{p3l + cw3 / 2:.1f}" y="{h3 - 10}" text-anchor="middle" class="svg-axis">max {max_gap/1000:.3f}s · avg {avg_gap/1000:.3f}s · min {min_gap/1000:.3f}s</text>'
    f'<text x="{w3 - p3r}" y="{h3 - 10}" text-anchor="end" class="svg-axis">482→483</text>'
    f'</svg>'
)

# Chart 4: Horizontal event distribution bars (all 1,995 JSONL rows)
event_groups = [
    ('heartbeat', type_counts['heartbeat'], 'var(--info)', '60s cadence + terminal pulse'),
    ('api.reserved', type_counts['api.reserved'], 'var(--accent)', 'Pre-dispatch GET reservations'),
    ('api.response', type_counts['api.response'], 'var(--good)', 'HTTP responses received'),
    ('omega.checkpoint', type_counts['omega.checkpoint'], 'var(--accent)', '11 sync checkpoints × 32 polls'),
    ('poll lifecycle (×8)', sum(type_counts[k] for k in ['poll', 'poll.scheduled', 'omega.workflow', 'discovery.committed', 'verification.recorded', 'patrol.watchtower', 'patrol.diagnostician', 'poll.completed']), 'var(--quiet)', '32 each across 8 record types'),
    ('collection receipts (×3)', sum(type_counts[k] for k in ['head.checked', 'github.collected', 'sonar.collected']), 'var(--good)', '31 each (Poll 21 unconfirmed)'),
    ('api.network_failure / head.unavailable', type_counts['api.network_failure'] + type_counts['head.unavailable'], 'var(--bad)', '1 each · Poll 21 (seq 1248–1249)'),
    ('run.started / run.window', type_counts['run.started'] + type_counts['run.window'], 'var(--quiet)', 'Shift start and window stop'),
]
require(sum(c for _, c, _, _ in event_groups) == len(rows), 'Event group count mismatch')

event_bars_html = '\n'.join(
    f'<div class="hbar-row">'
    f'<div class="hbar-meta"><span class="mono">{esc(label)}</span><span class="muted">{esc(note)}</span></div>'
    f'<div class="hbar-track"><span class="hbar-fill" style="width:{max(0.8, count / 483 * 100):.2f}%;background:{color}"></span></div>'
    f'<div class="hbar-val mono">{count}</div>'
    f'</div>'
    for label, count, color, note in event_groups
)

# Scorecard metrics (all 27 original metrics preserved verbatim)
scorecard_items = [
    ('Polls completed / scheduled', '32 / 32', 'good'),
    ('Planned slots', '32', ''),
    ('Collection failures', '1', 'bad'),
    ('Missed slots', '0', 'good'),
    ('Repositories observed', '1', ''),
    ('Open decisions', '0', ''),
    ('New incidents', '0', ''),
    ('Carried unresolved', '0', ''),
    ('Repeated observations', '0', ''),
    ('Watchtower checkpoints', '32', 'accent'),
    ('Diagnostician checkpoints', '32', 'accent'),
    ('Policy assessments', '32', 'accent'),
    ('Diagnosis reservations', '0', ''),
    ('Repair starts', '0', ''),
    ('Local passes', '0', ''),
    ('Hosted passes', '0', ''),
    ('Native checkpoints', '352', 'accent'),
    ('Native resumes', '0', ''),
    ('Duplicates suppressed', '0', ''),
    ('Resolved with evidence', '0', ''),
    ('No longer observed', '0', ''),
    ('API reservations', '404', ''),
    ('Confirmed transport attempts', '404', ''),
    ('Responses', '403', 'good'),
    ('Actual network requests', '404', ''),
    ('API failures', '1', 'bad'),
    ('Unconfirmed reservations', '0', 'good'),
]

# Failure sequence table rows (seq 1244..1263)
fail_rows_html = '\n'.join(
    f'<tr class="{"fail-row" if r["type"] in ("api.network_failure", "head.unavailable") else ""}">'
    f'<td class="mono">{r["sequence"]}</td>'
    f'<td class="mono">{esc(r["at"])}</td>'
    f'<td><span class="tag {("bad" if r["type"] in ("api.network_failure", "head.unavailable") else "accent" if r["type"].startswith("omega.") or r["type"].startswith("patrol.") else "muted")}">{esc(r["type"])}</span></td>'
    f'<td class="mono break">{esc(r["id"] or "—")}</td>'
    f'</tr>'
    for r in fail_seq
)

# All 32 poll table rows
poll_rows_html = []
for p in polls:
    failed = p['ci'] != 'passed'
    status_cls = 'bad' if failed else 'good'
    row_cls = 'fail-row' if failed else ''
    head_txt = p['head'] if p['head'] else 'unavailable'
    ci_txt = (
        f"passed · wf 457728724 · run {p['run']} · att 1 · collected {p['_ciCollected']}"
        if not failed else 'unconfirmed · no receipt'
    )
    sonar_txt = (
        f"passed · {p['analysis']} · gate OK"
        if not failed else 'unconfirmed · no receipt'
    )
    route_txt = p['action'].replace('_', ' ')
    open_txt = 'unavailable' if p['open'] is None else str(p['open'])
    pers_txt = 'unavailable' if p['persistent'] is None else str(p['persistent'])
    handoff_html = f'<small>handoff: {esc(p["handoff"])}</small>' if p.get('handoff') else ''
    poll_rows_html.append(
        f'<tr class="{row_cls}" data-status="{"failed" if failed else "passed"}" id="poll-row-{p["_num"]}">'
        f'<td class="mono"><strong>{p["_num"]}</strong> <span class="muted">(idx {p["index"]})</span></td>'
        f'<td class="mono">{esc(p["_ist"])} IST<small>{esc(p["at"])}</small></td>'
        f'<td class="mono">{p["_durMs"]} ms</td>'
        f'<td><span class="tag {status_cls}">{esc(p["ci"])}</span></td>'
        f'<td><span class="tag {status_cls}">{esc(p["sonar"])}</span></td>'
        f'<td class="mono">{esc(route_txt)}<small>{open_txt} open · {pers_txt} persistent</small></td>'
        f'<td class="mono break small-col">{esc(head_txt)}<small>{esc(ci_txt)}</small><small>{esc(sonar_txt)}</small><small>wf: {esc(p["_workflow"])}</small>{handoff_html}</td>'
        f'</tr>'
    )

# Embedded JSON for interactive poll inspector drawer/panel (no fabrication)
polls_client_json = json.dumps([
    {
        'num': p['_num'],
        'index': p['index'],
        'at': p['at'],
        'completed': p['completed'],
        'ist': p['_ist'],
        'durMs': p['_durMs'],
        'head': p['head'],
        'ci': p['ci'],
        'ciCollected': p['_ciCollected'],
        'sonar': p['sonar'],
        'run': p['run'],
        'analysis': p['analysis'],
        'action': p['action'],
        'open': p['open'],
        'persistent': p['persistent'],
        'security': p['security'],
        'reliability': p['reliability'],
        'workflow': p['_workflow'],
        'handoff': p.get('handoff'),
    }
    for p in polls
])

# Manifest SHA-256 table rows
manifest_rows_html = '\n'.join(
    f'<tr><th scope="row" class="mono">{esc(k)}</th><td class="mono break">{esc(v)}</td></tr>'
    for k, v in manifest['sha256'].items()
)
sums_rows_html = '\n'.join(
    f'<tr><th scope="row" class="mono">{esc(fname)}</th><td class="mono break">{esc(sha)}</td><td><span class="tag good">match</span></td></tr>'
    for sha, fname in sha_sums
)

# Gate conditions cards
gate_cards_html = '\n'.join(
    f'<div class="gate-card">'
    f'<div class="row"><span class="tag good">{esc(status.strip())}</span><span class="sub">{esc(rule)}</span></div>'
    f'<div class="gate-val mono">{esc(val)}</div>'
    f'<div class="mono break gate-name">{esc(metric)}</div>'
    f'</div>'
    for metric, status, val, rule in gate_conditions
)

# Measures table rows
measures_rows_html = '\n'.join(
    f'<tr><th scope="row">{esc(name)}</th><td class="mono">{esc(first)}</td><td class="mono">{esc(last)}</td><td class="mono">{esc(chg)}</td></tr>'
    for name, first, last, chg in measures
)

# Evidence index items (exact from sealed report)
evidence_index = [
    ('health', '/observations/31'),
    ('changes', '/revisionChanges, /incidents, /queue'),
    ('repair', '/candidates, /observations, /tirion'),
    ('coverage', '/observations, /timeline, /timing, /run'),
    ('first', '/queue, /tirion, /observations, /timing, /run'),
    ('Watchtower', '/incidents, /timeline'),
    ('Diagnostician', '/config/used, /incidents, /observations, /timeline'),
    ('Tirion', '/tirion, /observations'),
    ('Verifier', '/candidates, /incidents'),
    ('Reporter', '/observations, /timeline'),
]

# Full standalone HTML matching Dawnproof's exact design system
page = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Dawnproof · Morning Report · {esc(audit["runId"])}</title>
<style>
:root {{
  color-scheme: dark;
  --canvas: #0b0e14;
  --rail: #10141c;
  --panel: #151a23;
  --raised: #1c222d;
  --line: #272d38;
  --rule: #3b4350;
  --ink: #f4f5f7;
  --dim: #a1aabb;
  --quiet: #929baa;
  --accent: #f5b96b;
  --fill: #f5b96b;
  --on: #15100b;
  --good: #4bc99b;
  --bad: #f87171;
  --info: #7ca5fa;
  --warn: #e8b85c;
  --ease: cubic-bezier(0.2, 0.8, 0.1, 1);
  --mono: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
  --tint: color-mix(in srgb, var(--accent) 9%, var(--rail));
}}
:root[data-theme='light'] {{
  color-scheme: light;
  --canvas: #f4f6fa;
  --rail: #ffffff;
  --panel: #ffffff;
  --raised: #ebeff5;
  --line: #d4dae3;
  --rule: #abb5c2;
  --ink: #101723;
  --dim: #475469;
  --quiet: #55627a;
  --accent: #8d4a00;
  --fill: #8d4a00;
  --on: #ffffff;
  --good: #006443;
  --bad: #b72432;
  --info: #2458b0;
  --warn: #815500;
  --tint: #fff2dc;
}}
* {{ box-sizing: border-box; border-radius: 0; margin: 0; }}
html {{ scroll-padding-top: 84px; scroll-behavior: smooth; }}
body {{
  font: 400 15px/1.55 'Hanken Grotesk', system-ui, -apple-system, 'Segoe UI', sans-serif;
  background: var(--canvas);
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  font-variant-numeric: tabular-nums;
  transition: background-color 0.25s, color 0.25s;
}}
a {{ color: var(--accent); text-underline-offset: 4px; text-decoration: none; }}
a:hover {{ text-decoration: underline; }}
button {{ font: inherit; color: inherit; background: none; border: none; cursor: pointer; }}
:focus-visible {{ outline: 2px solid var(--info); outline-offset: 3px; }}
.mono {{ font: 400 12.5px/1.5 var(--mono); letter-spacing: -0.015em; }}
code {{ font: 400 12px/1.5 var(--mono); overflow-wrap: anywhere; word-break: break-word; }}
.over {{ font: 500 11px/1.2 var(--mono); color: var(--quiet); text-transform: uppercase; letter-spacing: 0.1em; }}
.sub {{ font-size: 13px; color: var(--dim); }}
.muted {{ color: var(--dim); }}
.good {{ color: var(--good); }}
.bad {{ color: var(--bad); }}
.accent {{ color: var(--accent); }}
.info {{ color: var(--info); }}
.warn {{ color: var(--warn); }}
.break {{ overflow-wrap: anywhere; word-break: break-word; }}
h1, h2, h3, strong {{ font-weight: 500; line-height: 1.16; letter-spacing: -0.025em; }}
h1 {{ font-size: clamp(36px, 5.2vw, 68px); letter-spacing: -0.05em; line-height: 0.98; }}
h2 {{ font-size: clamp(21px, 2.2vw, 28px); letter-spacing: -0.03em; }}
h3 {{ font-size: 16px; }}
.wrap {{ width: min(1280px, 100%); margin: auto; padding-inline: clamp(16px, 3vw, 40px); }}
.row {{ display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }}
.inline {{ display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }}

/* Header */
.top {{
  position: sticky; top: 0; z-index: 20;
  background: var(--rail); border-bottom: 1px solid var(--line);
}}
.top nav {{
  min-height: 64px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding-block: 8px;
}}
.logo {{
  display: inline-flex; align-items: center; gap: 10px;
  font-size: 20px; font-weight: 500; letter-spacing: -0.04em;
  color: var(--ink); margin-right: auto; text-decoration: none;
}}
.logo:hover {{ color: var(--accent); text-decoration: none; }}
.nav-links {{ display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }}
.nav-links a {{
  color: var(--dim); padding: 6px 10px; font-size: 13.5px;
  border: 1px solid transparent;
}}
.nav-links a:hover {{ color: var(--ink); background: var(--raised); text-decoration: none; }}
.btn {{
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 36px; padding: 0 12px; font-size: 13px; font-weight: 500;
  border: 1px solid var(--rule); color: var(--ink); background: var(--panel);
  transition: background-color 0.2s, border-color 0.2s, color 0.2s;
}}
.btn:hover {{ background: var(--ink); color: var(--canvas); border-color: var(--ink); }}
.btn.active {{ background: var(--fill); color: var(--on); border-color: var(--fill); }}

/* Tags */
.tag {{
  display: inline-flex; align-items: center; gap: 6px;
  font: 500 11.5px/1.2 var(--mono); padding: 4px 8px;
  border: 1px solid color-mix(in srgb, currentColor 38%, transparent);
  background: color-mix(in srgb, currentColor 8%, transparent);
  white-space: nowrap;
}}

/* Hero */
.hero {{
  position: relative; isolation: isolate; overflow: hidden;
  padding: clamp(32px, 4vw, 56px) 0 40px;
  border-bottom: 1px solid var(--line);
}}
.hero::before {{
  content: ''; position: absolute; inset: 0; z-index: -1;
  background: radial-gradient(ellipse 68% 58% at 85% 18%, color-mix(in srgb, var(--accent) 13%, transparent), transparent 65%);
}}
.masthead {{
  display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 28px; align-items: end; padding-bottom: 26px;
  border-bottom: 2px solid var(--ink);
}}
.hero-meta {{
  display: grid; gap: 8px; justify-items: end; text-align: right;
}}
.sealed-note {{
  font: 400 12px/1.45 var(--mono); color: var(--dim);
  border-left: 2px solid var(--accent); background: var(--tint);
  padding: 10px 14px; margin-top: 20px;
}}
.hero-card {{
  margin-top: 26px; background: var(--panel);
  border: 1px solid var(--rule); box-shadow: 6px 6px 0 var(--tint);
}}
.kpis {{
  display: grid; grid-template-columns: repeat(6, minmax(0, 1fr));
  background: var(--line); gap: 1px;
}}
.kpi {{
  background: var(--panel); padding: 18px 20px;
  display: flex; flex-direction: column; gap: 6px;
}}
.kpi .val {{
  font-size: clamp(22px, 2.2vw, 30px); font-weight: 500;
  letter-spacing: -0.04em; line-height: 1.1;
}}
.kpi .lbl {{ font-size: 12.5px; color: var(--dim); }}
.kpi .hint {{ font: 400 11.5px/1.3 var(--mono); color: var(--quiet); }}
.verdict-bar {{
  display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 1px; background: var(--line); border-top: 1px solid var(--line);
}}
.verdict-bar > div {{ background: var(--panel); padding: 18px 20px; }}
.notice {{
  border-left: 3px solid var(--accent); background: var(--tint);
  padding: 14px 18px;
}}
.notice.bad-notice {{ border-left-color: var(--bad); background: color-mix(in srgb, var(--bad) 8%, var(--panel)); }}
.notice.good-notice {{ border-left-color: var(--good); background: color-mix(in srgb, var(--good) 8%, var(--panel)); }}

/* Sections */
main {{ padding-bottom: 64px; }}
section {{
  padding: clamp(32px, 4vw, 52px) 0;
  border-bottom: 1px solid var(--line);
}}
.sec-head {{
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 16px; flex-wrap: wrap; margin-bottom: 22px;
}}
.sec-head h2 {{ display: flex; align-items: baseline; gap: 12px; }}
.sec-num {{ font: 500 12px/1 var(--mono); color: var(--accent); letter-spacing: 0.1em; }}
.panel {{
  background: var(--panel); border: 1px solid var(--line); min-width: 0;
}}
.panel-head {{
  padding: 14px 20px; border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
}}
.panel-body {{ padding: 20px; }}
.grid-2 {{ display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }}
.grid-3 {{ display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }}
.stack {{ display: grid; gap: 20px; }}

/* Charts */
.chart-scroll {{ overflow-x: auto; -webkit-overflow-scrolling: touch; }}
.chart {{ width: 100%; height: auto; display: block; }}
.chart-wide {{ min-width: 680px; }}
.chart-sub-wide {{ min-width: 460px; }}
.svg-axis {{ font: 400 10.5px var(--mono); fill: var(--quiet); }}
.svg-sub {{ font: 400 9.5px var(--mono); fill: var(--dim); }}
.svg-note {{ font: 400 10.5px var(--mono); fill: var(--accent); }}
.svg-warn {{ font: 500 10px var(--mono); fill: var(--warn); }}
.svg-bad {{ font: 600 10.5px var(--mono); fill: var(--bad); }}
.svg-bad-sub {{ font: 500 9.5px var(--mono); fill: var(--bad); }}
.poll-bar {{ cursor: pointer; transition: opacity 0.15s; }}
.poll-bar:hover, .poll-bar:focus {{ opacity: 0.72; outline: none; }}
.poll-inspector {{
  margin-top: 14px; padding: 14px 16px;
  border: 1px solid var(--rule); background: var(--rail);
  display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px;
  font-size: 13px;
}}
.poll-inspector strong {{ display: block; font: 400 12px var(--mono); color: var(--quiet); margin-bottom: 3px; }}
.legend {{ display: flex; gap: 16px; flex-wrap: wrap; font: 400 11.5px var(--mono); color: var(--dim); }}
.legend i {{ display: inline-block; width: 10px; height: 10px; margin-right: 6px; vertical-align: -1px; }}

/* Horizontal bars */
.hbar-list {{ display: grid; gap: 14px; }}
.hbar-row {{
  display: grid; grid-template-columns: minmax(190px, 1.4fr) minmax(120px, 2fr) 54px;
  gap: 14px; align-items: center;
}}
.hbar-meta {{ display: flex; flex-direction: column; gap: 2px; min-width: 0; }}
.hbar-meta .muted {{ font-size: 12px; }}
.hbar-track {{ height: 12px; background: var(--raised); border: 1px solid var(--line); position: relative; }}
.hbar-fill {{ display: block; height: 100%; }}
.hbar-val {{ text-align: right; font-weight: 500; }}

/* Agent pipeline */
.pipeline {{
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 1px; background: var(--line); border: 1px solid var(--line);
}}
.agent-card {{
  background: var(--panel); padding: 18px; display: flex; flex-direction: column; gap: 10px;
}}
.agent-card .stat {{ font-size: 26px; font-weight: 500; letter-spacing: -0.04em; line-height: 1.05; }}
.agent-card p {{ font-size: 13px; color: var(--dim); }}
.agent-step {{
  display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: nowrap;
}}
.agent-step .over {{ font-size: 10px; letter-spacing: 0.06em; white-space: nowrap; }}
.agent-step .tag {{ font-size: 10px; padding: 3px 6px; white-space: nowrap; }}
.checkpoint-strip {{
  display: grid; grid-template-columns: repeat(11, minmax(0, 1fr));
  gap: 1px; background: var(--line); border: 1px solid var(--line); margin-top: 16px;
}}
.cp-node {{
  background: var(--rail); padding: 10px 8px; font: 400 11px/1.3 var(--mono);
  display: flex; flex-direction: column; gap: 4px;
}}
.cp-node .n {{ color: var(--accent); font-size: 10px; }}
.cp-node.cp-fail {{ background: color-mix(in srgb, var(--bad) 12%, var(--rail)); border-top: 2px solid var(--bad); }}
.cp-node.cp-ok {{ border-top: 2px solid var(--good); }}

/* Scorecard hairline grid */
.score-grid {{
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(175px, 100%), 1fr));
  gap: 1px; background: var(--line); border: 1px solid var(--line);
}}
.score-cell {{
  background: var(--panel); padding: 14px 16px;
  display: flex; flex-direction: column; justify-content: space-between; gap: 6px;
}}
.score-cell dt {{ font-size: 12px; color: var(--dim); }}
.score-cell dd {{ font-size: 22px; font-weight: 500; letter-spacing: -0.03em; }}

/* Gate cards */
.gate-grid {{
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
  gap: 1px; background: var(--line); border: 1px solid var(--line);
}}
.gate-card {{ background: var(--panel); padding: 16px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }}
.gate-val {{ font-size: 24px; font-weight: 500; color: var(--good); line-height: 1.1; }}
.gate-name {{ font-size: 11.5px; color: var(--dim); }}

/* Timeline failure triptych */
.triptych {{
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1px; background: var(--line); border: 1px solid var(--line);
}}
.triptych > div {{ background: var(--panel); padding: 20px; display: flex; flex-direction: column; gap: 8px; }}
.triptych .fail-col {{ background: color-mix(in srgb, var(--bad) 8%, var(--panel)); }}

/* Tables */
.table-wrap {{ overflow-x: auto; border: 1px solid var(--line); background: var(--panel); }}
table {{ width: 100%; border-collapse: collapse; text-align: left; font-size: 13.5px; }}
th, td {{ padding: 11px 14px; border-bottom: 1px solid var(--line); vertical-align: top; }}
thead th {{
  background: var(--rail); font: 500 11.5px/1.2 var(--mono);
  text-transform: uppercase; letter-spacing: 0.06em; color: var(--quiet);
  white-space: nowrap;
}}
tbody tr:last-child th, tbody tr:last-child td {{ border-bottom: 0; }}
tbody tr:hover {{ background: var(--raised); }}
tr.fail-row {{ background: color-mix(in srgb, var(--bad) 9%, var(--panel)); }}
tr.fail-row:hover {{ background: color-mix(in srgb, var(--bad) 14%, var(--panel)); }}
td small {{ display: block; color: var(--dim); font-size: 11.5px; margin-top: 2px; }}
.small-col {{ min-width: 280px; }}

/* Key-value facts */
.facts {{ display: grid; }}
.facts > div {{
  display: grid; grid-template-columns: minmax(150px, 1fr) minmax(0, 2fr);
  gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); align-items: baseline;
}}
.facts > div:first-child {{ border-top: 0; padding-top: 0; }}
.facts dt {{ font-size: 13px; color: var(--dim); }}
.facts dd {{ font: 400 12.5px/1.5 var(--mono); overflow-wrap: anywhere; }}

/* Details */
details {{ border: 1px solid var(--line); background: var(--panel); }}
summary {{
  list-style: none; cursor: pointer; padding: 14px 18px;
  display: flex; align-items: center; justify-content: space-between;
  font-weight: 500; font-size: 14px;
}}
summary::-webkit-details-marker {{ display: none; }}
summary::after {{ content: '+'; font: 400 18px/1 var(--mono); color: var(--accent); }}
details[open] > summary {{ border-bottom: 1px solid var(--line); }}
details[open] > summary::after {{ content: '−'; }}
.details-body {{ padding: 16px 18px; }}
ul.clean {{ padding-left: 18px; display: grid; gap: 6px; font-size: 14px; color: var(--dim); }}
ul.clean li::marker {{ color: var(--accent); }}

/* Progress bars */
.budget-bar {{ height: 10px; background: var(--raised); border: 1px solid var(--line); margin-top: 6px; }}
.budget-fill {{ height: 100%; background: var(--accent); }}

footer {{
  background: var(--rail); border-top: 1px solid var(--line);
  padding: 28px 0; font-size: 13px; color: var(--dim);
}}

@media (max-width: 1060px) {{
  .kpis {{ grid-template-columns: repeat(3, minmax(0, 1fr)); }}
  .pipeline {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }}
  .checkpoint-strip {{ grid-template-columns: repeat(4, minmax(0, 1fr)); }}
  .masthead, .verdict-bar, .grid-2, .triptych {{ grid-template-columns: 1fr; }}
  .hero-meta {{ justify-items: start; text-align: left; }}
}}
@media (max-width: 680px) {{
  .top nav {{ flex-wrap: nowrap; gap: 6px; min-height: 52px; padding-block: 6px; }}
  .nav-links {{ display: none; }}
  .kpis {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }}
  .grid-3, .pipeline {{ grid-template-columns: 1fr; }}
  .checkpoint-strip {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }}
  .hbar-row {{ grid-template-columns: 1fr 48px; }}
  .hbar-track {{ grid-column: 1 / -1; order: 3; }}
  .facts > div {{ grid-template-columns: 1fr; gap: 2px; }}
  th, td {{ padding: 9px 10px; font-size: 12px; }}
  .small-col {{ min-width: 220px; }}
  .hero-card {{ box-shadow: 4px 4px 0 var(--tint); }}
}}
@media print {{
  :root, :root[data-theme='light'] {{
    --canvas: #fff; --rail: #fff; --panel: #fff; --raised: #f3f4f6;
    --line: #cbd5e1; --rule: #64748b; --ink: #000; --dim: #334155; --quiet: #475569;
    --accent: #7a3e00; --fill: #7a3e00; --on: #fff; --good: #065f46; --bad: #991b1b;
    --info: #1e40af; --warn: #7a3e00; --tint: #fff7ed; color-scheme: light;
  }}
  .top .btn, .nav-links, .filter-bar {{ display: none !important; }}
  .top {{ position: static; }}
  .hero-card {{ box-shadow: none; }}
  section {{ padding: 18px 0; break-inside: auto; }}
  .panel, .table-wrap, .pipeline, .triptych, .gate-grid, tr {{ break-inside: avoid; }}
  details > .details-body {{ display: block !important; }}
}}
@media (prefers-reduced-motion: reduce) {{
  *, *::before, *::after {{ transition: none !important; scroll-behavior: auto !important; }}
}}
</style>
</head>
<body>
<header class="top" id="top">
  <nav class="wrap" aria-label="Report navigation">
    <a class="logo" href="#top">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
        <path fill="currentColor" fill-rule="evenodd" style="color:var(--accent)" d="M2.584 22A14 14 0 0 1 23.079 5.921L13 16 8.5 11.5 5.5 14.5 13 22Z M13 22L26.387 8.613A14 14 0 0 1 29.416 22Z M2 24H30V28H2Z"/>
      </svg>
      dawnproof
    </a>
    <div class="nav-links">
      <a href="#charts">Charts</a>
      <a href="#agents">Agents</a>
      <a href="#failure">04:00 Failure</a>
      <a href="#scorecard">Scorecard</a>
      <a href="#quality">Quality Gate</a>
      <a href="#polls">Polls (32)</a>
      <a href="#evidence">Evidence</a>
    </div>
    <button type="button" class="btn" id="themeBtn" aria-label="Toggle light or dark theme">Light</button>
    <button type="button" class="btn" id="printBtn">Print</button>
  </nav>
</header>

<main>
  <!-- 01 HERO / EXECUTIVE SUMMARY -->
  <section class="hero" aria-labelledby="hero-title">
    <div class="wrap">
      <div class="masthead">
        <div>
          <div class="inline" style="margin-bottom:14px">
            <span class="over">Operation Final Dawn · Morning Handover</span>
            <span class="tag warn">review_required</span>
            <span class="tag info">read_only_monitoring</span>
          </div>
          <h1 id="hero-title">Morning Report</h1>
          <p class="muted" style="margin-top:12px;font-size:17px;max-width:56ch">
            Genuine completed 8-hour monitoring shift on <code class="mono">sudeepreddygowni/dawnproof</code> / <code class="mono">main</code>.
            Every number, timestamp, checkpoint ID, and hash is sourced directly from the sealed Phase 01 ledger snapshot.
          </p>
        </div>
        <div class="hero-meta">
          <span class="over">Run ID</span>
          <span class="mono" style="font-size:16px;color:var(--accent)">{esc(audit["runId"])}</span>
          <span class="over" style="margin-top:6px">Scheduled Window (Asia/Kolkata)</span>
          <span class="mono">2026-12-21T23:00:00+05:30 → 2026-12-22T07:00:00+05:30</span>
          <span class="over" style="margin-top:6px">Actual Run (UTC)</span>
          <span class="mono">{esc(audit["execution"]["started"])} → {esc(audit["execution"]["finished"])}</span>
        </div>
      </div>

      <div class="sealed-note">
        <strong>Redesigned presentation artifact · original sealed report preserved untouched.</strong>
        Source SHA-256 verified against <code>phase-01/SHA256SUMS</code> (6/6 matches; manifest <code>{esc(audit["integrity"]["manifestSha256"])}</code>).
        No events, repairs, model calls, or runs were fabricated or added.
      </div>

      <div class="hero-card">
        <div class="kpis">
          <div class="kpi">
            <span class="lbl">Workflows completed</span>
            <span class="val good">32 / 32</span>
            <span class="hint">100% scheduled</span>
          </div>
          <div class="kpi">
            <span class="lbl">Complete collections</span>
            <span class="val warn">31 / 32</span>
            <span class="hint">96.875% · 1 net fail</span>
          </div>
          <div class="kpi">
            <span class="lbl">Omega checkpoints</span>
            <span class="val accent">352</span>
            <span class="hint">0 resumes · 11/poll</span>
          </div>
          <div class="kpi">
            <span class="lbl">Observed active</span>
            <span class="val">7h 59m 59.8s</span>
            <span class="hint">28,799,843 ms · 483 beats</span>
          </div>
          <div class="kpi">
            <span class="lbl">API reservations</span>
            <span class="val">404 / 480</span>
            <span class="hint">403 ok · 76 unused</span>
          </div>
          <div class="kpi">
            <span class="lbl">Repairs / LLM calls</span>
            <span class="val">0 / 0</span>
            <span class="hint">Tirion not launched</span>
          </div>
        </div>
        <div class="verdict-bar">
          <div>
            <div class="over" style="margin-bottom:6px">01 · Executive Decision</div>
            <p style="font-size:15px">
              <strong>review required</strong> · observed checks passed on last poll (CI: <span class="good">passed</span>, SonarQube: <span class="good">passed</span>).
              8h 1m 48.584s elapsed (stopped by <code class="mono">window</code>). 0 observed head changes, 0 new incidents, 0 carried, 0 open decisions.
              Candidates: 0 (0 simulated, 0 live local passes, 0 hosted passes). This is <strong>not</strong> a current-head guarantee and does not qualify an unattended run or authorize repair, publication, or merge.
            </p>
          </div>
          <div>
            <div class="notice">
              <div class="over accent" style="margin-bottom:4px">First action</div>
              <p style="font-size:14px">Confirm the last completed poll and restore missing observations (Poll 21 at 04:00 IST / 22:30Z). Obtain fresh CI &amp; SonarQube receipts on any proposed release SHA before merging.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 02 CHARTS -->
  <section id="charts" aria-labelledby="charts-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">02</span>Overnight Telemetry &amp; Timeline</h2>
        <div class="legend">
          <span><i style="background:var(--good)"></i>Complete collection (31)</span>
          <span><i style="background:var(--bad)"></i>Network failure / unconfirmed (1)</span>
          <span><i style="background:var(--tint);border:1px solid var(--rule)"></i>Owner-reported unattended interval</span>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Scheduled Poll Duration &amp; Status (32 Slots · 15m Interval)</h3>
            <span class="sub">Click or hover any bar to inspect exact UTC/IST timestamps, duration, receipts, and workflow ID.</span>
          </div>
          <span class="mono muted">min 95 ms · max 11,098 ms · 0 missed slots</span>
        </div>
        <div class="panel-body">
          <div class="chart-scroll">{chart1_svg.replace('class="chart"', 'class="chart chart-wide"', 1)}</div>
          <div class="poll-inspector" id="pollInspector" aria-live="polite">
            <div><strong>Selected Poll</strong><span id="piTitle" class="mono">Poll 21 (index 20) · 04:00:00 IST</span></div>
            <div><strong>Status &amp; Duration</strong><span id="piStatus" class="mono bad">unconfirmed · 95 ms</span></div>
            <div><strong>CI / SonarQube</strong><span id="piChecks" class="mono">CI unconfirmed · Sonar unconfirmed</span></div>
            <div><strong>Omega Route</strong><span id="piRoute" class="mono">refresh_missing_receipts</span></div>
            <div style="grid-column:1 / -1"><strong>Workflow Run ID</strong><span id="piWf" class="mono break">workflow_run_ce70a94c-e938-4f60-be73-92737dc35dab</span></div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <h3>Cumulative API Request Budget</h3>
            <span class="mono accent">404 / 480 (84.2%)</span>
          </div>
          <div class="panel-body">
            <div class="chart-scroll">{chart2_svg.replace('class="chart"', 'class="chart chart-sub-wide"', 1)}</div>
            <p class="sub" style="margin-top:10px">Pre-dispatch reservations rose steadily (~13 GETs per complete poll) and paused flat at Poll 21 where only 1 head GET was reserved before failing. <strong>76 unused · 0 unconfirmed reservations.</strong></p>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h3>Heartbeat Continuity (482 Intervals)</h3>
            <span class="mono good">0 interruptions</span>
          </div>
          <div class="panel-body">
            <div class="chart-scroll">{chart3_svg.replace('class="chart"', 'class="chart chart-sub-wide"', 1)}</div>
            <p class="sub" style="margin-top:10px">Across 483 heartbeats, measured active time was <strong>28,799,843 ms</strong> (157 ms short of 8h). Longest gap: <strong>60.007 s</strong> (well below the 70 s execution-gap threshold). Heartbeats alone do not attest unattended operation.</p>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h3>Public Timeline Record Distribution (1,995 JSONL Rows)</h3>
          <span class="mono muted">1,480 sequenced · 483 heartbeats · 32 poll summaries · 0 malformed/duplicate/truncated</span>
        </div>
        <div class="panel-body">
          <div class="hbar-list">
            {event_bars_html}
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 03 AGENT ACTIVITY & CHECKPOINTS -->
  <section id="agents" aria-labelledby="agents-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">03</span>Agent Activity &amp; Omega Checkpoints</h2>
        <span class="tag info">deterministic patrol · 0 LLM calls</span>
      </div>

      <div class="pipeline">
        <div class="agent-card">
          <div class="agent-step"><span class="over">01 · Intake</span><span class="tag accent">active</span></div>
          <h3>Watchtower</h3>
          <div class="stat accent">32</div>
          <p>Checkpointed Omega intake decisions. 0 discoveries, 0 duplicates suppressed. No log investigation implied.</p>
        </div>
        <div class="agent-card">
          <div class="agent-step"><span class="over">02 · Routing</span><span class="tag accent">deterministic</span></div>
          <h3>Diagnostician</h3>
          <div class="stat accent">32</div>
          <p>31 <code>continue_observing</code>, 1 <code>refresh_missing_receipts</code>. 0 model diagnoses or reservations.</p>
        </div>
        <div class="agent-card">
          <div class="agent-step"><span class="over">03 · Repair</span><span class="tag muted">not launched</span></div>
          <h3>Tirion</h3>
          <div class="stat muted">0</div>
          <p>0 live-mode, 0 stand-in worker receipts. Repair and publication remain disabled without attested grant.</p>
        </div>
        <div class="agent-card">
          <div class="agent-step"><span class="over">04 · Checks</span><span class="tag muted">obs only</span></div>
          <h3>Verifier</h3>
          <div class="stat">32</div>
          <p>Observation verification records only. 0 local passes, 0 rejections, 0 hosted candidate claims.</p>
        </div>
        <div class="agent-card">
          <div class="agent-step"><span class="over">05 · Briefing</span><span class="tag good">validated</span></div>
          <h3>Reporter</h3>
          <div class="stat good">1,963</div>
          <p>Timeline events &amp; 32 poll records. Deterministic projection; Slack payload generated, delivery disabled.</p>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div>
            <h3>Inside One Omega Workflow Run (11 Synchronous Checkpoints × 32 Polls = 352)</h3>
            <span class="sub">Actual path executed during Poll 21 (<code>index: 20</code>) showing how the network failure propagated safely without a false pass.</span>
          </div>
          <span class="mono">0 resumes · 0 recovered polls</span>
        </div>
        <div class="panel-body">
          <div class="checkpoint-strip">
            <div class="cp-node cp-ok"><span class="n">CP 1</span><span>input</span><span class="muted">seq 1246</span></div>
            <div class="cp-node cp-fail"><span class="n">CP 2</span><span>head</span><span class="bad">unavailable</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 3</span><span>hosted</span><span class="muted">skipped</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 4</span><span>quality</span><span class="muted">skipped</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 5</span><span>discover</span><span class="muted">seq 1253</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 6</span><span>repair</span><span class="muted">no-op</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 7</span><span>guardian</span><span class="muted">seq 1256</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 8</span><span>watchtower</span><span class="muted">seq 1258</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 9</span><span>diagnostician</span><span class="bad">refresh</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 10</span><span>output</span><span class="muted">committed</span></div>
            <div class="cp-node cp-ok"><span class="n">CP 11</span><span>finished</span><span class="muted">95 ms</span></div>
          </div>
          <div class="notice" style="margin-top:16px">
            <strong>Usage &amp; cost transparency:</strong> Unavailable usage and cost are <em>not</em> zero. Model reservations: <strong>0</strong> · Repair reservations: <strong>0</strong> · Worker requests: <strong>unavailable</strong> · Input tokens: <strong>unavailable</strong> · Output tokens: <strong>unavailable</strong> · Estimated cost (USD micros): <strong>unavailable</strong>. Routing decisions are not proof of root cause.
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 04 04:00 IST NETWORK FAILURE -->
  <section id="failure" aria-labelledby="failure-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">04</span>The 04:00 IST Collection Failure</h2>
        <span class="tag bad">Poll 21 (index 20) · seq 1248–1249</span>
      </div>

      <div class="triptych">
        <div>
          <span class="over good">Before · Poll 20 (index 19)</span>
          <h3>03:45 IST · Complete Pass</h3>
          <span class="mono muted">Completed 2026-12-21T22:15:05.028Z</span>
          <p class="sub">Branch head matched <code>8e36dde…</code>. GitHub Actions <code>50505253049</code> passed; SonarQube gate <code>OK</code>. Routed to <code>continue_observing</code>.</p>
        </div>
        <div class="fail-col">
          <span class="over bad">Failure · Poll 21 (index 20)</span>
          <h3>04:00 IST · Head Unavailable (95 ms)</h3>
          <span class="mono bad">2026-12-21T22:30:00.052Z → 22:30:00.098Z</span>
          <p class="sub"><strong>seq 1248:</strong> <code>api.network_failure</code> on GitHub main branch head (<code>httpStatus: null</code>, <code>exception: null</code>).<br><strong>seq 1249:</strong> <code>head.unavailable</code>. Both CI &amp; Sonar stayed <strong>unconfirmed</strong>; Watchtower routed to <code>refresh_missing_receipts</code> instead of reporting a false pass.</p>
        </div>
        <div>
          <span class="over good">After · Poll 22 (index 21)</span>
          <h3>04:15 IST · Self-Recovered on Schedule</h3>
          <span class="mono muted">Completed 2026-12-21T22:45:04.616Z</span>
          <p class="sub">Next scheduled slot collected both checks normally on the same revision. <strong>0 manual restarts, 0 Omega resumes, 0 missed slots.</strong></p>
        </div>
      </div>

      <div class="notice bad-notice">
        <strong>Root cause statement (verbatim from <code>audit.json</code>):</strong> {esc(audit["collectionFailure"]["cause"])}
        No causal link between the overnight charger disconnect (noted in <code>owner-attestation.json</code>) and this network failure is established.
      </div>

      <div class="table-wrap">
        <table>
          <thead><tr><th>Seq</th><th>UTC Timestamp</th><th>Event</th><th>Omega Workflow / Checkpoint ID</th></tr></thead>
          <tbody>{fail_rows_html}</tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 05 SCORECARD -->
  <section id="scorecard" aria-labelledby="scorecard-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">05</span>Complete Scorecard (27 Original Metrics)</h2>
        <span class="mono muted">Preserved verbatim from sealed report</span>
      </div>
      <dl class="score-grid">
        {''.join(f'<div class="score-cell"><dt>{esc(k)}</dt><dd class="{cls}">{esc(v)}</dd></div>' for k, v, cls in scorecard_items)}
      </dl>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h3>Operational Status Summary</h3><span class="tag warn">Slack · disabled</span></div>
          <div class="panel-body">
            <ul class="clean">
              <li>1 collection failure, 0 unfinished polls, 0 missed slots, and 0 continuity gaps. Coverage is incomplete.</li>
              <li>1 API failure, including 1 network failure. 0 HTTP failures, 0 aborted, 0 reservations lack a transport receipt.</li>
              <li>Hosted CI: 0 failed, 1 unconfirmed (workflow <code>457728724</code>, run <code>50505253049</code>, attempt <code>1</code>).</li>
              <li>SonarQube: 0 failed, 1 unconfirmed. Slack payload generated (<code>true</code>), delivery disabled, 0 deliveries, receipt <code>null</code>.</li>
            </ul>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Reservations &amp; Limits</h3><span class="mono muted">no repair/model budget</span></div>
          <div class="panel-body stack" style="gap:12px">
            <div>
              <div class="row"><span class="mono">apiRequests</span><span class="mono">404 / 480 (76 unused)</span></div>
              <div class="budget-bar"><div class="budget-fill" style="width:84.17%"></div></div>
            </div>
            <div>
              <div class="row"><span class="mono">incidents</span><span class="mono">0 / 20</span></div>
              <div class="budget-bar"><div class="budget-fill" style="width:0%"></div></div>
            </div>
            <div class="row mono muted"><span>diagnoses: 0 / 0</span><span>repairs: 0 / 0</span><span>modelRequests: 0 / 0</span></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 06 SONARQUBE QUALITY GATE -->
  <section id="quality" aria-labelledby="quality-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">06</span>SonarQube Quality Gate</h2>
        <div class="inline"><span class="tag good">Last gate · OK</span><span class="tag warn">historical_same_revision</span></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <span class="mono">sudeepreddygowni_dawnproof / main</span>
          <span class="mono">revision: <code>8e36ddeaef5c9ce5b9a0c29d2148a8216b68a0d7</code></span>
        </div>
        <div class="panel-body">
          <dl class="facts">
            <div><dt>Analysis ID</dt><dd>{esc(audit["engineering"]["sonar"]["analysis"])}</dd></div>
            <div><dt>Analyzed at</dt><dd>{esc(audit["engineering"]["sonar"]["analyzed"])}</dd></div>
            <div><dt>Collected at (last poll)</dt><dd>{esc(sonar_collected)}</dd></div>
            <div><dt>Analysis age at collection</dt><dd>{esc(sonar_age)} <span class="warn">(historical baseline from Dec 19, not a candidate scan)</span></dd></div>
          </dl>
        </div>
      </div>

      <div class="gate-grid">{gate_cards_html}</div>

      <div class="table-wrap">
        <table>
          <thead><tr><th>Measure (first → last)</th><th>First</th><th>Last</th><th>Change</th></tr></thead>
          <tbody>{measures_rows_html}</tbody>
        </table>
      </div>
      <p class="sub">Only bound first and last polls are compared. A (1) is best, E (5) worst. Changes in percentages use percentage points (pp). A dash (<code>—</code>) means unavailable, <strong>not zero</strong>. These measurements are not a security clearance.</p>
    </div>
  </section>

  <!-- 07 ALL 32 POLL RECEIPTS -->
  <section id="polls" aria-labelledby="polls-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">07</span>All 32 Poll Receipts</h2>
        <div class="inline filter-bar" role="group" aria-label="Filter poll receipts">
          <button type="button" class="btn active" data-filter="all">All (32)</button>
          <button type="button" class="btn" data-filter="passed">Passed (31)</button>
          <button type="button" class="btn" data-filter="failed">Failed (1)</button>
        </div>
      </div>
      <div class="table-wrap">
        <table id="pollsTable">
          <thead>
            <tr>
              <th>Poll</th>
              <th>Scheduled (IST / UTC)</th>
              <th>Duration</th>
              <th>CI</th>
              <th>Sonar</th>
              <th>Review Route</th>
              <th>Head, Receipts, Workflow &amp; Handoff</th>
            </tr>
          </thead>
          <tbody>
            {''.join(poll_rows_html)}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- 08 CONTINUITY & REPAIR VERIFICATION -->
  <section id="continuity" aria-labelledby="continuity-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">08</span>Continuity &amp; Repair Verification</h2>
        <span class="tag good">stoppedBy: window</span>
      </div>
      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h3>Continuity Metrics</h3><span class="mono muted">483 heartbeats</span></div>
          <div class="panel-body">
            <dl class="facts">
              <div><dt>Planned window</dt><dd>2026-12-21T23:00:00+05:30 → 2026-12-22T07:00:00+05:30 (Asia/Kolkata)</dd></div>
              <div><dt>Actual run</dt><dd>{esc(audit["execution"]["started"])} → {esc(audit["execution"]["finished"])}</dd></div>
              <div><dt>Target duration</dt><dd>8h 0m 0s ({audit["execution"]["windowMs"]:,} ms)</dd></div>
              <div><dt>Elapsed time</dt><dd>8h 1m 48.584s ({audit["execution"]["elapsedMs"]:,} ms)</dd></div>
              <div><dt>Observed active time</dt><dd>7h 59m 59.843s ({audit["execution"]["observedActiveMs"]:,} ms)</dd></div>
              <div><dt>Longest continuous segment</dt><dd>7h 59m 59.843s ({audit["execution"]["longestSegmentMs"]:,} ms)</dd></div>
              <div><dt>Heartbeat gaps</dt><dd>min {min_gap/1000:.3f}s · avg {avg_gap/1000:.3f}s · max {max_gap/1000:.3f}s</dd></div>
              <div><dt>Interruptions</dt><dd>0</dd></div>
              <div><dt>Poll interval</dt><dd>0h 15m 0s ({audit["scheduling"]["intervalMs"]:,} ms)</dd></div>
              <div><dt>Last heartbeat</dt><dd>{esc(audit["execution"]["finished"])}</dd></div>
              <div><dt>Runtime limit</dt><dd>8h 0m 0s</dd></div>
            </dl>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Repair Verification (Genuine Shift)</h3><span class="tag muted">0 candidates</span></div>
          <div class="panel-body stack">
            <dl class="score-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <div class="score-cell"><dt>Remotely verified repairs</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Live local passes only</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Simulated local passes</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Candidates generated</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Failed candidates</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Rejected</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Withheld</dt><dd>0</dd></div>
              <div class="score-cell"><dt>Quarantined</dt><dd>0</dd></div>
            </dl>
            <p class="sub">Branch checks do not verify unpublished patches. A local pass is not a hosted pass. Failed and rejected counts may overlap. <strong>No genuine Tirion repair ran during this overnight shift.</strong></p>
            <div class="notice"><strong>Prioritized morning actions:</strong> No open incident decisions. Missing evidence is not a pass.</div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- 09 PROVENANCE, INTEGRITY & LIMITS -->
  <section id="evidence" aria-labelledby="evidence-title">
    <div class="wrap stack">
      <div class="sec-head">
        <h2><span class="sec-num">09</span>Provenance, Integrity &amp; Limits</h2>
        <div class="inline">
          <span class="tag good">6/6 SHA256SUMS matched</span>
          <span class="tag good">ledgerReplayValidated</span>
          <span class="tag warn">sourceAuthenticated: false</span>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h3>Run &amp; Schema Identity</h3></div>
          <div class="panel-body">
            <dl class="facts">
              <div><dt>Run ID</dt><dd>{esc(audit["runId"])}</dd></div>
              <div><dt>Mode / Provenance</dt><dd>{esc(audit["mode"])} / {esc(audit["provenance"])}</dd></div>
              <div><dt>Local runtime source SHA</dt><dd>{esc(audit["engine"])}</dd></div>
              <div><dt>Handover / Report ID</dt><dd>{esc(audit["reportId"])}</dd></div>
              <div><dt>Observed commit</dt><dd>8e36ddeaef5c9ce5b9a0c29d2148a8216b68a0d7</dd></div>
              <div><dt>Manifest SHA-256</dt><dd>{esc(audit["integrity"]["manifestSha256"])}</dd></div>
              <div><dt>Evidence through / Generated</dt><dd>{esc(audit["execution"]["finished"])}</dd></div>
              <div><dt>Schemas</dt><dd>{esc(", ".join(audit["integrity"]["schemas"]))}</dd></div>
              <div><dt>SQLite integrity</dt><dd>night: {esc(audit["integrity"]["sqliteIntegrity"]["night"])} · tools: {esc(audit["integrity"]["sqliteIntegrity"]["tools"])}</dd></div>
              <div><dt>Public timeline match</dt><dd>{str(audit["integrity"]["publicTimelineByteMatch"]).lower()} · ledger digest matched: {str(audit["integrity"]["ledgerDigestMatched"]).lower()}</dd></div>
              <div><dt>Online references</dt><dd>
                <a rel="noreferrer noopener" href="https://github.com/sudeepreddygowni/dawnproof/commit/8e36ddeaef5c9ce5b9a0c29d2148a8216b68a0d7">Observed commit</a> ·
                <a rel="noreferrer noopener" href="https://github.com/sudeepreddygowni/dawnproof/actions/runs/50505253049/attempts/1">Workflow attempt</a> ·
                <a rel="noreferrer noopener" href="https://sonarcloud.io/dashboard?id=sudeepreddygowni_dawnproof">SonarQube dashboard</a>
              </dd></div>
            </dl>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Limits of the Evidence &amp; Owner Statement</h3></div>
          <div class="panel-body stack">
            <ul class="clean">
              <li>No attested live grant. Live repair and publication disabled.</li>
              <li>No candidate publication, remote verification or automatic merge in this workflow.</li>
              <li>Containment and credential isolation are not established by this report.</li>
              <li>Coverage is incomplete. Elapsed time does not measure continuous monitoring.</li>
              <li>{esc(audit["integrity"]["scope"])}.</li>
            </ul>
            <div class="notice">
              <div class="over accent" style="margin-bottom:4px">Owner testimony · recorded {esc(owner["recordedAt"])}</div>
              <p style="font-size:13px">{esc(owner["statement"])}</p>
              <p class="sub" style="margin-top:6px;font-size:12px"><strong>Scope:</strong> {esc(owner["scope"])} Window: <code>{esc(owner["unattendedFromApproximate"])}</code> → <code>{esc(owner["unattendedUntil"])}</code>.</p>
            </div>
          </div>
        </div>
      </div>

      <details>
        <summary>Sealed Phase 01 SHA-256 Checksums (SHA256SUMS &amp; manifest.json)</summary>
        <div class="details-body stack">
          <div class="table-wrap">
            <table>
              <thead><tr><th>Sealed artifact (phase-01/)</th><th>SHA-256</th><th>Check</th></tr></thead>
              <tbody>{sums_rows_html}</tbody>
            </table>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Original manifest.json entry</th><th>SHA-256</th></tr></thead>
              <tbody>{manifest_rows_html}</tbody>
            </table>
          </div>
        </div>
      </details>

      <details>
        <summary>Evidence Index (Morning Report JSON paths)</summary>
        <div class="details-body">
          <dl class="facts">
            {''.join(f'<div><dt>{esc(k)}</dt><dd>{esc(v)}</dd></div>' for k, v in evidence_index)}
          </dl>
        </div>
      </details>
    </div>
  </section>
</main>

<footer>
  <div class="wrap row">
    <div>
      <strong>dawnproof</strong> · Operation Final Dawn · Redesigned presentation artifact for <code>{esc(audit["runId"])}</code><br>
      <span class="sub">Original sealed report: <code>runs/operation-daybreak/phase-01/morning-report.html</code> (untouched).</span>
    </div>
    <a href="#top">Back to top ↑</a>
  </div>
</footer>

<script>
(() => {{
  const polls = {polls_client_json};
  const root = document.documentElement;
  const themeBtn = document.getElementById('themeBtn');
  themeBtn.addEventListener('click', () => {{
    const light = root.getAttribute('data-theme') === 'light';
    if (light) {{ root.removeAttribute('data-theme'); themeBtn.textContent = 'Light'; }}
    else {{ root.setAttribute('data-theme', 'light'); themeBtn.textContent = 'Dark'; }}
  }});
  document.getElementById('printBtn').addEventListener('click', () => window.print());

  // Interactive poll bar inspector
  const byNum = new Map(polls.map(p => [String(p.num), p]));
  const piTitle = document.getElementById('piTitle');
  const piStatus = document.getElementById('piStatus');
  const piChecks = document.getElementById('piChecks');
  const piRoute = document.getElementById('piRoute');
  const piWf = document.getElementById('piWf');
  function showPoll(num) {{
    const p = byNum.get(String(num));
    if (!p) return;
    piTitle.textContent = `Poll ${{p.num}} (index ${{p.index}}) · ${{p.ist}} IST (${{p.at}})`;
    piStatus.textContent = `${{p.ci === 'passed' ? 'complete' : 'unconfirmed'}} · ${{p.durMs}} ms`;
    piStatus.className = `mono ${{p.ci === 'passed' ? 'good' : 'bad'}}`;
    piChecks.textContent = p.ci === 'passed'
      ? `CI passed (run ${{p.run}}) · Sonar OK (${{p.analysis.slice(0, 8)}}…)`
      : 'CI unconfirmed · Sonar unconfirmed';
    piRoute.textContent = p.action;
    piWf.textContent = p.workflow;
  }}
  for (const bar of document.querySelectorAll('.poll-bar')) {{
    const n = bar.getAttribute('data-poll');
    bar.addEventListener('mouseenter', () => showPoll(n));
    bar.addEventListener('focus', () => showPoll(n));
    bar.addEventListener('click', () => {{
      showPoll(n);
      const row = document.getElementById(`poll-row-${{n}}`);
      if (row) row.scrollIntoView({{ behavior: 'smooth', block: 'center' }});
    }});
  }}

  // Filter buttons for 32-poll table
  const filterBtns = document.querySelectorAll('[data-filter]');
  const rows = document.querySelectorAll('#pollsTable tbody tr');
  for (const btn of filterBtns) {{
    btn.addEventListener('click', () => {{
      const f = btn.getAttribute('data-filter');
      for (const b of filterBtns) b.classList.toggle('active', b === btn);
      for (const r of rows) {{
        r.hidden = f !== 'all' && r.getAttribute('data-status') !== f;
      }}
    }});
  }}
}})();
</script>
</body>
</html>
'''

OUT.write_text(page, encoding='utf-8')
print(f'Wrote {OUT} ({len(page):,} bytes, sha256={hashlib.sha256(page.encode()).hexdigest()})')
