import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-operation timings for GraphQL request setup: the work `createContext`
 * does before the first resolver runs (who the signed-in person is, view-as,
 * site reach, the simulation clock, the platform-admin access log).
 *
 * The query-stats collector next door counts the Prisma queries; this records
 * where the wall-clock time went, including the non-database waits (Redis,
 * Clerk) that no query record shows. Like the collector it lives in an
 * `AsyncLocalStorage`, so deep helpers such as `resolveActorUser` can time a
 * step without a timer threaded through every signature, and outside a
 * GraphQL request {@link timeSetupStep} is a plain call.
 *
 * Kept beside the collector as one cohesive store + accessors module, the
 * same exception `collector.ts` documents.
 */

/** Milliseconds per setup step, in the order each step first started. */
export type SetupStepTimings = Record<string, number>;

/** Collects step durations for one GraphQL operation's context build. */
export type SetupStepRecorder = {
  /** Adds `ms` to `step` (a step that runs twice is summed). */
  record(step: string, ms: number): void;
  /** Copy of every recorded step, rounded to whole milliseconds. */
  snapshot(): SetupStepTimings;
};

const setupStepStore = new AsyncLocalStorage<SetupStepRecorder>();

/** A fresh, empty recorder for one context build. */
export const createSetupStepRecorder = (): SetupStepRecorder => {
  const steps = new Map<string, number>();
  return {
    record(step, ms) {
      steps.set(step, (steps.get(step) ?? 0) + ms);
    },
    snapshot() {
      const out: SetupStepTimings = {};
      for (const [step, ms] of steps) {
        out[step] = Math.round(ms);
      }
      return out;
    },
  };
};

/** Run `fn` with `recorder` collecting every {@link timeSetupStep} inside it. */
export const runWithSetupSteps = <T>(
  recorder: SetupStepRecorder,
  fn: () => T
): T => setupStepStore.run(recorder, fn);

const timeOnRecorder = async <T>(
  recorder: SetupStepRecorder,
  step: string,
  fn: () => Promise<T> | T
): Promise<T> => {
  // Claim the step's slot now so an outer step lists before the steps nested
  // inside it, which finish first.
  recorder.record(step, 0);
  const startedAt = performance.now();
  try {
    return await fn();
  } finally {
    recorder.record(step, performance.now() - startedAt);
  }
};

/**
 * Time `fn` as setup step `step` on the active recorder. Records on success
 * and failure alike, so a step that throws still shows what it cost. With no
 * active recorder (background jobs, scripts) it only runs `fn`.
 *
 * Steps may nest: `actorUser` covers `actorResolve`, which covers `actorCacheRead`, so
 * steps are not meant to be summed.
 */
export const timeSetupStep = <T>(
  step: string,
  fn: () => Promise<T> | T
): Promise<T> | T => {
  const recorder = setupStepStore.getStore();
  if (!recorder) {
    // Returned as-is, not re-wrapped, so code outside a GraphQL request (and
    // tests that count microtask ticks) sees exactly the call it made.
    return fn();
  }
  return timeOnRecorder(recorder, step, fn);
};
