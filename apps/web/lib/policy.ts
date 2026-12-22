import { z } from 'zod';
import { Problem } from './errors.ts';

const safe = z
  .string()
  .min(1)
  .max(100)
  .refine((s) => !/\.\.|\/\/|(?:gh[pousr]_|github_pat_|secret|bearer|password|token|sk-)/i.test(s));
const name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{N} ._-]+$/u)
  .pipe(safe);
const slug = z
  .string()
  .regex(/^[\w.-]+$/)
  .pipe(safe);
export const target = z
  .strictObject({
    repository: z
      .string()
      .regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/[\w.-]+$/)
      .pipe(safe),
    repositoryId: z.int().positive(),
    workflowId: z.int().positive(),
    branch: z
      .string()
      .regex(/^[\w][\w./-]*$/)
      .refine((s) => !/\/$|\.$|\.lock(?:\/|$)|\/\.|\w{32}/i.test(s))
      .pipe(safe),
    project: z
      .string()
      .regex(/^[\w][\w.:-]*$/)
      .refine((s) => !/^\d+$/.test(s))
      .pipe(safe)
      .or(z.literal('')),
    organization: slug.or(z.literal('')),
  })
  .refine((t) => Boolean(t.project) === Boolean(t.organization));
const limits = z.strictObject({
  zone: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z][\w/+.-]*$/)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }),
  intervalMs: z.int().min(60_000).max(3_600_000),
  incidents: z.int().min(1).max(50),
  apiRequests: z.int().min(1).max(360),
});
const uuid = z.uuid();
const id = z.string().regex(/^s-[a-f0-9]{32}$/);
const intent = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('settings'), name, defaults: limits }),
  z.strictObject({ action: z.literal('connect'), target }),
  z.strictObject({
    action: z.literal('discover'),
    repositoryId: z.int().positive(),
    branch: target.shape.branch,
  }),
  z.strictObject({ action: z.literal('disconnect'), repositoryId: z.int().positive() }),
  z.strictObject({ action: z.literal('pair'), name }),
  z.strictObject({ action: z.enum(['rotate', 'revoke']), runner: uuid }),
  z.strictObject({
    action: z.enum(['start', 'schedule']),
    target,
    key: uuid,
    name,
    runner: uuid,
    repositoryId: z.int().positive(),
    start: z.int().positive(),
    end: z.int().positive(),
    limits,
    policy: z.literal('monitor'),
  }),
  z.strictObject({ action: z.literal('cancel'), shift: id }),
  z.strictObject({
    action: z.literal('acknowledge'),
    incident: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
export function parseAction(input: unknown) {
  const parsed = intent.safeParse(input);
  if (!parsed.success)
    throw new Problem(400, 'Invalid request. Only bounded monitoring is supported.');
  return parsed.data;
}
export const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const capabilities = z.strictObject({
  monitoring: z.boolean(),
  scheduling: z.boolean(),
  github: z.boolean(),
  sonar: z.boolean(),
  omega: z.boolean(),
  tirion: z.literal(false),
  containment: z.literal(false),
  repair: z.literal(false),
});
const active = z.strictObject({
  id,
  lease: token,
  stage: z.enum(['scheduled', 'poll.completed', 'running', 'polling', 'collecting']),
});
export const exchange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('pair'), code: token, synthetic: z.boolean() }),
  z.strictObject({
    action: z.literal('heartbeat'),
    version: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .max(24),
    synthetic: z.boolean(),
    capabilities,
    active: active.nullable(),
  }),
  z.strictObject({ action: z.literal('ack'), id, lease: token }),
  z.strictObject({ action: z.literal('finish'), id, lease: token, report: z.unknown() }),
  z.strictObject({
    action: z.literal('fail'),
    id,
    lease: token,
    reason: z.enum(['policy_denied', 'engine_interrupted', 'report_rejected']),
  }),
]);
export type Exchange = z.infer<typeof exchange>;
