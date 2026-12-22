import { describe, expect, it } from "vitest";
import { currentStage, parseStage } from "./tournamentStage";

const NOW = new Date(2026, 5, 10, 12, 0);
const day = (offset: number, hour = 9) => new Date(2026, 5, 10 + offset, hour).toISOString();
const base = {
  status: "published" as const,
  starts_at: day(20),
  ends_at: day(21),
  registration_opens_at: day(-5),
  registration_closes_at: day(15),
};

describe("currentStage", () => {
  it("cancelled and completed open on wrap up", () => {
    expect(currentStage({ ...base, status: "cancelled" }, ["active"], NOW)).toBe("wrapup");
    expect(currentStage({ ...base, status: "completed" }, ["verified"], NOW)).toBe("wrapup");
  });
  it.each(["active", "medal_round", "on_hold"] as const)("one %s event opens on run", (s) => {
    expect(currentStage(base, ["draft", s, "complete"], NOW)).toBe("run");
    expect(currentStage({ ...base, status: "draft" }, [s], NOW)).toBe("run");
  });
  it("all events finished opens on wrap up", () => {
    expect(currentStage({ ...base, status: "closed" }, ["complete", "verified"], NOW)).toBe("wrapup");
  });
  it("a draft opens on build, even on its own dates", () => {
    expect(currentStage({ ...base, status: "draft", starts_at: day(0) }, ["draft"], NOW)).toBe("build");
  });
  it("first and last playing days open on run, whatever the hour", () => {
    expect(currentStage({ ...base, starts_at: day(0, 18), ends_at: day(1) }, ["ready"], NOW)).toBe("run");
    expect(currentStage({ ...base, starts_at: day(-1), ends_at: day(0, 8) }, ["ready"], NOW)).toBe("run");
  });
  it("after the last day opens on wrap up", () => {
    expect(currentStage({ ...base, status: "closed", starts_at: day(-3), ends_at: day(-1) }, ["draft"], NOW)).toBe("wrapup");
  });
  it("closed, or past the deadline, opens on set up", () => {
    expect(currentStage({ ...base, status: "closed" }, ["draft"], NOW)).toBe("setup");
    expect(currentStage({ ...base, registration_closes_at: day(-1) }, ["draft"], NOW)).toBe("setup");
  });
  it("reopened with a future deadline goes back to sign-ups", () => {
    expect(currentStage(base, ["draft"], NOW)).toBe("signups");
  });
  it("published with no events, or not open yet, opens on build", () => {
    expect(currentStage(base, [], NOW)).toBe("build");
    expect(currentStage({ ...base, registration_opens_at: day(2) }, ["draft"], NOW)).toBe("build");
  });
  it("missing dates skip the rules that need them", () => {
    const dateless = { status: "published" as const, starts_at: null, ends_at: null, registration_opens_at: null, registration_closes_at: null };
    expect(currentStage(dateless, ["draft"], NOW)).toBe("signups");
    expect(currentStage({ ...dateless, starts_at: day(0) }, ["draft"], NOW)).toBe("run");
  });
});

it("parseStage ignores anything that is not a stage", () => {
  expect(parseStage("run")).toBe("run");
  expect(parseStage("nope")).toBeNull();
  expect(parseStage(null)).toBeNull();
});
