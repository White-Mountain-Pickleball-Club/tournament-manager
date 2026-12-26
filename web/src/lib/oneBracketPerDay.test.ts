import { describe, expect, it } from "vitest";
import {
  bracketDay,
  conflictMessage,
  findSameDayConflict,
  sameDayConflicts,
  type DayEntry,
} from "../../../supabase/functions/_shared/oneBracketPerDay";

// Sat 2027-06-12 and Sun 2027-06-13, Eastern.
const satAm: DayEntry = { eventId: "a", eventName: "Mixed 3.5", startsAt: "2027-06-12T13:00:00Z" };
const satPm: DayEntry = { eventId: "b", eventName: "Men's 4.0", startsAt: "2027-06-12T19:00:00Z" };
const sun: DayEntry = { eventId: "c", eventName: "Women's 3.5", startsAt: "2027-06-13T13:00:00Z" };
const unscheduled: DayEntry = { eventId: "d", eventName: "TBD", startsAt: null };

describe("one bracket per day", () => {
  it("setting off: never refuses", () => {
    expect(findSameDayConflict(false, satPm, [satAm])).toBeNull();
    expect(sameDayConflicts(false, [satAm, satPm])).toEqual([]);
  });
  it("setting on: same-day second bracket is refused, naming the first", () => {
    const c = findSameDayConflict(true, satPm, [satAm]);
    expect(c?.eventName).toBe("Mixed 3.5");
    expect(conflictMessage(c!.eventName)).toContain('"Mixed 3.5"');
  });
  it("setting on: a different day is allowed", () => {
    expect(findSameDayConflict(true, sun, [satAm, satPm])).toBeNull();
  });
  it("a bracket with no scheduled start never conflicts", () => {
    expect(findSameDayConflict(true, unscheduled, [satAm])).toBeNull();
    expect(findSameDayConflict(true, satAm, [unscheduled])).toBeNull();
  });
  it("uses the Eastern calendar day, not UTC", () => {
    // 11pm Eastern Saturday is already Sunday in UTC.
    expect(bracketDay("2027-06-13T03:00:00Z")).toBe("2027-06-12");
    const late: DayEntry = { eventId: "e", eventName: "Late", startsAt: "2027-06-13T03:00:00Z" };
    expect(findSameDayConflict(true, late, [satAm])?.eventId).toBe("a");
  });
  it("imported entries that break the rule are reported as pairs (flagged, not dropped)", () => {
    expect(sameDayConflicts(true, [satAm, satPm, sun])).toEqual([[satAm, satPm]]);
    expect(sameDayConflicts(true, [satAm, sun])).toEqual([]);
  });
});
