import { describe, expect, test } from "vitest";
import { defaultStage, stageNote, type StageBasis } from "./tournamentStage";

// Midnight of the organizer's day, the way the forms store dates.
const day = (d: number) => new Date(2026, 11, d).toISOString();
const t = (over: Partial<StageBasis> = {}): StageBasis => ({
  status: "published", starts_at: day(29), ends_at: day(30), registration_closes_at: null, ...over,
});
const at = (d: number, h = 9) => new Date(2026, 11, d, h);

describe("the tournament's own stage", () => {
  test("draft and cancelled build, whatever the dates say", () => {
    expect(defaultStage(t({ status: "draft" }), [], at(31))).toBe("build");
    expect(defaultStage(t({ status: "cancelled" }), ["draft"], at(31))).toBe("build");
  });
  test("registration open: sign-ups, until it closes", () => {
    expect(defaultStage(t(), ["draft"], at(20))).toBe("signups");
    expect(defaultStage(t({ registration_closes_at: at(22, 12).toISOString() }), ["draft"], at(22, 11))).toBe("signups");
    expect(defaultStage(t({ registration_closes_at: at(22, 12).toISOString() }), ["draft"], at(22, 13))).toBe("setup");
    expect(defaultStage(t({ status: "closed" }), ["draft"], at(20))).toBe("setup");
  });
  test("the start day sets up, through the end of the last day", () => {
    expect(defaultStage(t(), ["draft"], at(28, 23))).toBe("signups");
    expect(defaultStage(t(), ["draft"], at(29, 0))).toBe("setup");
    expect(defaultStage(t(), ["ready"], at(30, 23))).toBe("setup");
  });
  test("anything being played wins over dates and status", () => {
    expect(defaultStage(t(), ["draft", "active"], at(20))).toBe("run");
    expect(defaultStage(t({ status: "closed" }), ["on_hold", "complete"], at(31))).toBe("run");
  });
  test("wraps up when finished, or when the last day has passed", () => {
    expect(defaultStage(t({ status: "completed" }), ["verified"], at(29))).toBe("wrapup");
    expect(defaultStage(t({ status: "closed" }), ["complete", "verified"], at(29))).toBe("wrapup");
    expect(defaultStage(t({ status: "closed" }), ["ready", "complete"], at(31, 0))).toBe("wrapup");
    expect(defaultStage(t({ ends_at: null }), ["ready"], at(30))).toBe("wrapup");
  });
  test("no dates: the status decides", () => {
    expect(defaultStage(t({ starts_at: null, ends_at: null }), [], at(31))).toBe("signups");
  });
});

test("the note never says every event is finished when one is not", () => {
  const f = { status: "closed" as const, nowStage: "wrapup" as const, isOwnerOrAdmin: true, hasVenue: true, registrationOpen: false, liveCourts: 0 };
  for (const s of ["setup", "run"] as const) {
    expect(stageNote(s, { ...f, eventStatuses: ["ready", "complete"] })?.heading).not.toBe("Every event is finished");
    expect(stageNote(s, { ...f, eventStatuses: ["verified", "complete"] })?.heading).toBe("Every event is finished");
  }
});

test("past the last day, every line says so when events are unfinished", () => {
  const f = { status: "closed" as const, nowStage: "wrapup" as const, isOwnerOrAdmin: true, hasVenue: true, registrationOpen: false, liveCourts: 0 };
  for (const s of ["setup", "run", "wrapup"] as const) {
    expect(stageNote(s, { ...f, eventStatuses: ["ready", "verified"] })).toMatchObject({ heading: "The last day has passed", text: "1 event was never finished." });
    expect(stageNote(s, { ...f, eventStatuses: [] })?.text).toBe("This tournament had no events.");
  }
  expect(stageNote("wrapup", { ...f, eventStatuses: ["ready", "complete"] })?.heading).toBe("Finish up");
});

test("marked complete with an event unfinished: all three lines say so", () => {
  const f = { status: "completed" as const, nowStage: "wrapup" as const, isOwnerOrAdmin: true, hasVenue: true, registrationOpen: false, liveCourts: 0 };
  for (const s of ["setup", "run", "wrapup"] as const)
    expect(stageNote(s, { ...f, eventStatuses: ["draft", "verified"] })).toMatchObject({ heading: "Marked complete", text: "1 event was never finished." });
  expect(stageNote("setup", { ...f, eventStatuses: ["verified"] })?.heading).toBe("Every event is finished");
});
