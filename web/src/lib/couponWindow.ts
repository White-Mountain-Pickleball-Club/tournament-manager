import { fromLocalInput, toLocalInput } from "./scheduleTime";

// Coupon start/expiry round-trip between the stored timestamptz and the
// <input type="datetime-local"> value. Both directions use local time so an
// edit-and-save never shifts the stored moment (#1377).
export function couponWindowToDraft(c: {
  starts_at: string | null;
  expires_at: string | null;
}): { starts_at: string; expires_at: string } {
  return { starts_at: toLocalInput(c.starts_at), expires_at: toLocalInput(c.expires_at) };
}

export function draftToCouponWindow(d: { starts_at: string; expires_at: string }): {
  starts_at: string | null;
  expires_at: string | null;
} {
  return { starts_at: fromLocalInput(d.starts_at), expires_at: fromLocalInput(d.expires_at) };
}
