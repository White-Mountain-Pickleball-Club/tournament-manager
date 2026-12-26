import { describe, expect, it } from "vitest";
import { couponWindowToDraft, draftToCouponWindow } from "./couponWindow";

// Run in a non-UTC zone: the old code (slice of the UTC string) shifted times.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ =
  "America/New_York";

describe("coupon window round-trip", () => {
  const stored = { starts_at: "2026-07-01T14:00:00.000Z", expires_at: "2026-07-15T03:30:00.000Z" };

  it("shows local wall-clock time in the form", () => {
    expect(new Date().getTimezoneOffset()).not.toBe(0);
    expect(couponWindowToDraft(stored)).toEqual({
      starts_at: "2026-07-01T10:00",
      expires_at: "2026-07-14T23:30",
    });
  });

  it("edit and save leaves stored times unchanged, repeatedly", () => {
    let cur = stored;
    for (let i = 0; i < 3; i++) cur = draftToCouponWindow(couponWindowToDraft(cur)) as typeof stored;
    expect(cur).toEqual(stored);
  });

  it("saves the time that was typed", () => {
    expect(draftToCouponWindow({ starts_at: "2026-07-01T09:15", expires_at: "" }).starts_at).toBe(
      new Date(2026, 6, 1, 9, 15).toISOString(),
    );
  });

  it("keeps blanks blank", () => {
    expect(couponWindowToDraft({ starts_at: null, expires_at: null })).toEqual({ starts_at: "", expires_at: "" });
    expect(draftToCouponWindow({ starts_at: "", expires_at: "" })).toEqual({ starts_at: null, expires_at: null });
  });
});
