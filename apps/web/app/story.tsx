'use client';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import recorded from '../lib/snapshots/seeded.json';
import { type Report } from '../lib/evidence';
import { Tag } from './ui';

const statement =
  'Software doesn’t stop breaking when you stop working. Builds fail. Quality gates turn red. Yesterday’s defects resurface. Dawnproof keeps watch, preserves the evidence and puts the decisions that need you first in the morning.';
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const preference = '(prefers-reduced-motion: reduce)';
export function Editorial() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current!,
      media = matchMedia(preference);
    const words = Array.from(el.querySelectorAll('span'));
    let pending = 0;
    function paint() {
      pending = 0;
      const rect = el.getBoundingClientRect();
      const p = clamp((innerHeight * 0.85 - rect.top) / (innerHeight * 0.55 + rect.height));
      words.forEach((word, i) => {
        const opacity = media.matches
          ? '1'
          : (0.16 + 0.84 * clamp((p * 1.15 * words.length - i) / 4)).toFixed(2);
        if (word.style.opacity !== opacity) word.style.opacity = opacity;
      });
    }
    function schedule() {
      if (!pending) pending = requestAnimationFrame(paint);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    media.addEventListener('change', schedule);
    paint();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      media.removeEventListener('change', schedule);
      cancelAnimationFrame(pending);
    };
  }, []);
  return (
    <section className="wrap chapter">
      <p className="manifesto">
        <span className="sr-only">{statement}</span>
        <span className="words" ref={ref} aria-hidden="true">
          {statement.split(' ').map((w, i) => (
            <span key={i}>{w} </span>
          ))}
        </span>
      </p>
    </section>
  );
}
const sequence = [
  [
    'Discover',
    'Watchtower',
    'Monitor GitHub Actions and SonarQube for broken builds, quality regressions and unresolved issues.',
  ],
  [
    'Diagnose',
    'Diagnostician',
    'Classify the failure using only the available evidence. Keep the uncertainty visible.',
  ],
  [
    'Repair',
    'Tirion Repair Engineer',
    'Prepare a narrow candidate only with authorization and a verified execution boundary.',
  ],
  [
    'Verify',
    'Independent Verifier',
    'Check compilation, unchanged tests and protected paths. Match hosted checks to the candidate revision.',
  ],
  [
    'Report',
    'Reporter',
    'Save the evidence and hand over unresolved decisions, even when the last check fails.',
  ],
];
const diagnosis = z
  .object({
    seeded: z.literal(true),
    incident: z.string().regex(/^1500331709:\d+:\d+:[a-f0-9]{40}$/),
    classification: z.literal('test'),
    confidence: z.enum(['low', 'medium', 'high']),
    hypothesis: z.string().max(120),
    support: z.array(z.string().regex(/^job:\d+:line:\d+:\d+$/)).length(2),
  })
  .parse(recorded);
const [, run, attempt, revision] = diagnosis.incident.split(':');
type Demo = { report: Report; fixture?: Report };
function Receipt({ index, report: r, fixture }: Demo & { index: number }) {
  const c = fixture?.observations[0]?.candidate;
  const local = c?.simulated && c.sourceRevision === revision ? c : null;
  const labels = [
    'Recorded · seeded CI failure',
    'Recorded · seeded diagnosis',
    'Simulated fixture · not Tirion',
    'Simulated candidate · local only',
    'Recorded · separate preflight',
  ];
  return (
    <div className="demoWindow">
      <div className="windowBar">
        <i />
        <i />
        <i />
        <code>{sequence[index][1]}</code>
      </div>
      <div className="demoBody enter" key={index}>
        <p className="over">{labels[index]}</p>
        {index === 0 && (
          <>
            <h3>
              GitHub Actions <Tag value="failed" />
            </h3>
            <p>Seeded currency assertion · {diagnosis.classification} failure</p>
            <code>
              Run {run} / attempt {attempt}
              <br />
              {revision}
            </code>
          </>
        )}
        {index === 1 && (
          <>
            <h3>Test expectation mismatch?</h3>
            <p>{diagnosis.hypothesis}</p>
            <p>Confidence: {diagnosis.confidence} · not a root cause</p>
            {diagnosis.support.map((line) => (
              <code key={line}>{line}</code>
            ))}
          </>
        )}
        {index === 2 && (
          <>
            <h3>
              Live repair <Tag value="blocked" />
            </h3>
            <p>{r.tirion.blocker}</p>
            <code>Stand-in candidate / {local?.candidateId.slice(0, 12) ?? 'unavailable'}</code>
          </>
        )}
        {index === 3 && (
          <>
            <h3>Local checks</h3>
            {local ? (
              <>
                {[
                  ['Strict compilation', local.compiled],
                  ['Original test', local.originalPassed],
                  ['Protected paths', local.protectedPathsIntact],
                ].map(([name, passed]) => (
                  <div key={String(name)} className="row">
                    {name}
                    <Tag value={passed ? 'passed' : 'failed'} />
                  </div>
                ))}
                <p>Hosted revision: {local.candidateRevision ?? 'not published'}</p>
              </>
            ) : (
              <p>No matching candidate.</p>
            )}
          </>
        )}
        {index === 4 && (
          <>
            <h3>{r.queue.length} decisions for review</h3>
            <code>{r.run.id}</code>
            {r.queue.map((q) => (
              <p key={q.incident}>
                P{q.priority} · {r.incidents.find((i) => i.id === q.incident)?.title}
              </p>
            ))}
            <a href="#/report">Read the handover →</a>
          </>
        )}
      </div>
    </div>
  );
}
export function Workflow(props: Demo) {
  const [index, set] = useState(0),
    [manual, hold] = useState(false),
    [visible, show] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = container.current!;
    let inside = false;
    const update = () => show(inside && !document.hidden);
    const observer = new IntersectionObserver(([e]) => {
      inside = e.isIntersecting;
      update();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  function select(i: number) {
    hold(true);
    set(i);
  }
  return (
    <section className="wrap chapter workflow">
      <div className="chapterHead">
        <h2>Five stages. One night.</h2>
        <p>Follow an engineering incident from discovery to morning handover.</p>
      </div>
      <div ref={container} className="sequence" data-playing={visible && !manual} data-manual={manual}>
        <div>
          <div role="tablist" aria-orientation="vertical" aria-label="Engineering stages">
            {sequence.map(([name, , description], i) => (
              <button
                role="tab"
                aria-controls="stage-receipt"
                id={'stage-' + i}
                key={name}
                aria-selected={index === i}
                tabIndex={index === i ? 0 : -1}
                onClick={(e) => {
                  select(i);
                  if (e.detail && matchMedia('(max-width:900px)').matches)
                    document
                      .getElementById('stage-receipt')
                      ?.scrollIntoView({
                        block: 'nearest',
                        behavior: matchMedia(preference).matches ? 'instant' : 'smooth',
                      });
                }}
                onKeyDown={(e) => {
                  const next: Record<string, number> = {
                    ArrowDown: (i + 1) % 5,
                    ArrowRight: (i + 1) % 5,
                    ArrowUp: (i + 4) % 5,
                    ArrowLeft: (i + 4) % 5,
                    Home: 0,
                    End: 4,
                  };
                  const value = next[e.key];
                  if (value === undefined) return;
                  e.preventDefault();
                  select(value);
                  document.getElementById('stage-' + value)?.focus();
                }}
              >
                {i === index && (
                  <span
                    className="timer"
                    onAnimationEnd={() => {
                      if (visible && !manual) set((i + 1) % 5);
                    }}
                  />
                )}
                <span className="stepName">
                  <span>{i + 1}</span>
                  {name}
                </span>
                <span className="explanation" aria-hidden={index !== i}>
                  <span>{description}</span>
                </span>
              </button>
            ))}
          </div>
          <button className="replay" onClick={() => hold(!manual)}>
            {manual ? 'Resume walkthrough' : 'Pause walkthrough'}
          </button>
        </div>
        <div
          className="demoStage"
          role="tabpanel"
          id="stage-receipt"
          aria-labelledby={'stage-' + index}
          tabIndex={0}
        >
          <Receipt index={index} {...props} />
        </div>
      </div>
    </section>
  );
}
