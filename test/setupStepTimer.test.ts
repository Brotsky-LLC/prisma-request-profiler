import { describe, expect, test } from "bun:test";
import {
  createSetupStepRecorder,
  runWithSetupSteps,
  timeSetupStep,
} from "../src/core/setupStepTimer";
import { sleep } from "../src/util/format";

describe("setup step timer", () => {
  test("records each step on the active recorder", async () => {
    const recorder = createSetupStepRecorder();
    const value = await runWithSetupSteps(recorder, () =>
      timeSetupStep("actorUser", async () => {
        await sleep(5);
        return "user";
      })
    );
    expect(value).toBe("user");
    expect(recorder.snapshot().actorUser).toBeGreaterThanOrEqual(4);
  });

  test("lists an outer step before the steps nested in it", async () => {
    const recorder = createSetupStepRecorder();
    await runWithSetupSteps(recorder, () =>
      timeSetupStep("actorUser", () =>
        timeSetupStep("actorCacheRead", () => sleep(1))
      )
    );
    expect(Object.keys(recorder.snapshot())).toEqual([
      "actorUser",
      "actorCacheRead",
    ]);
  });

  test("sums a step that runs twice", () => {
    const recorder = createSetupStepRecorder();
    recorder.record("actorResolve", 10.4);
    recorder.record("actorResolve", 5.4);
    expect(recorder.snapshot()).toEqual({ actorResolve: 16 });
  });

  test("records a step that throws", async () => {
    const recorder = createSetupStepRecorder();
    await expect(
      runWithSetupSteps(recorder, () =>
        timeSetupStep("simulationClock", async () => {
          throw new Error("boom");
        })
      )
    ).rejects.toThrow("boom");
    expect(recorder.snapshot()).toHaveProperty("simulationClock");
  });

  test("is a plain call outside a recorder", async () => {
    expect(await timeSetupStep("clerkAuth", () => 42)).toBe(42);
  });

  test("keeps parallel recorders apart", async () => {
    const first = createSetupStepRecorder();
    const second = createSetupStepRecorder();
    await Promise.all([
      runWithSetupSteps(first, () => timeSetupStep("a", () => sleep(1))),
      runWithSetupSteps(second, () => timeSetupStep("b", () => sleep(1))),
    ]);
    expect(Object.keys(first.snapshot())).toEqual(["a"]);
    expect(Object.keys(second.snapshot())).toEqual(["b"]);
  });
});
