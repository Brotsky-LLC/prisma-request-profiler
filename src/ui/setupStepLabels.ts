/**
 * Plain-English names for the request-setup steps your server times with
 * `timeSetupStep`. Register your own with {@link registerSetupStepLabels}; an
 * unknown key falls back to itself, so a new step still shows before it has a
 * label.
 */
export const SETUP_STEP_LABELS: Record<string, string> = {};

/** Adds or replaces labels, e.g. `{ auth: "Read the sign-in session" }`. */
export const registerSetupStepLabels = (labels: Record<string, string>): void => {
  Object.assign(SETUP_STEP_LABELS, labels);
};

/** The label for a setup step key. */
export const setupStepLabel = (step: string): string =>
  SETUP_STEP_LABELS[step] ?? step;
