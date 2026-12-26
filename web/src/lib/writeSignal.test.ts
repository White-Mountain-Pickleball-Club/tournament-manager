import { expect, test } from "vitest";
import { isCountedWrite } from "./writeSignal";

const at = "https://x.supabase.co";
test("signals writes the header counts", () => {
  expect(isCountedWrite("PATCH", `${at}/rest/v1/event_registrations?id=eq.1`)).toBe(true);
  expect(isCountedWrite("POST", `${at}/rest/v1/events`)).toBe(true);
  expect(isCountedWrite("POST", `${at}/rest/v1/rpc/merge_events`)).toBe(true);
  expect(isCountedWrite("POST", `${at}/functions/v1/stripe-refund`)).toBe(true);
});
test("ignores reads and everything else", () => {
  expect(isCountedWrite("GET", `${at}/rest/v1/events?select=*`)).toBe(false);
  expect(isCountedWrite("HEAD", `${at}/rest/v1/event_registrations`)).toBe(false);
  expect(isCountedWrite("POST", `${at}/rest/v1/rpc/merge_events_preview`)).toBe(false);
  expect(isCountedWrite("PATCH", `${at}/rest/v1/matches?id=eq.1`)).toBe(false);
  expect(isCountedWrite("POST", `${at}/auth/v1/token`)).toBe(false);
});
