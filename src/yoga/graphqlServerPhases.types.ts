/**
 * Pre-resolver server phases shown on the debug bar, picked from
 * the cold-start log fields. Every duration is milliseconds, or null when the
 * phase did not run for this request (code load and schema build are paid
 * once, by a fresh server's first request).
 */
export type GraphqlServerPhases = {
  isFirstRequestOnInstance: boolean;
  /** HTTP handler start to the first resolver: the real wait before work. */
  handlerToExecuteMs: number | null;
  schemaModuleEvalMs: number | null;
  toSchemaMs: number | null;
  createContextMs: number | null;
  contextToExecuteMs: number | null;
};
