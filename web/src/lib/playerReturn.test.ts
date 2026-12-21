import { describe, expect, it } from "vitest";
import { backFromPlayer, playerManagePath, safeAdminPath } from "./playerReturn";

describe("safeAdminPath", () => {
  it("keeps an in-app admin path and its query", () => {
    expect(safeAdminPath("/admin/wmpc/tournaments/x/events/1?tab=games")).toBe(
      "/admin/wmpc/tournaments/x/events/1?tab=games",
    );
  });
  it.each(["https://evil.test/admin/x", "//evil.test/admin/x", "/\\evil.test/admin/", "/t/x", "/admin/../t/x", "javascript:alert(1)", "", null])(
    "refuses %s",
    (raw) => expect(safeAdminPath(raw)).toBeNull(),
  );
});

describe("backFromPlayer", () => {
  const T = "/admin/wmpc/tournaments/x";
  it.each([
    [`${T}/events/1?tab=teams`, "Event console"],
    [`${T}/events/1/courts`, "Court manager"],
    [`${T}/events/1/pair-teams`, "Pair teams"],
    [`${T}/courts`, "Court manager"],
    [`${T}/checkin?missing=1`, "Check-in"],
    [`${T}/attendees?view=events`, "Attendees"],
    [T, "Tournament"],
    ["/admin/wmpc/contacts", "Contacts"],
    ["/admin/attendees", "All players"],
  ])("%s → %s", (path, label) => {
    expect(backFromPlayer(path, "wmpc")).toEqual({ to: path, label });
  });
  it("falls back to a page the viewer can open", () => {
    expect(backFromPlayer(null, "wmpc").to).toBe("/admin/wmpc/contacts");
    expect(backFromPlayer("https://evil.test", null).to).toBe("/admin/attendees");
  });
});

describe("playerManagePath", () => {
  it("round-trips the origin, query included", () => {
    const path = playerManagePath("p1", "wmpc", "/admin/wmpc/email?tab=history&x=1");
    const params = new URL(path, "https://a.test").searchParams;
    expect(params.get("org")).toBe("wmpc");
    expect(params.get("return")).toBe("/admin/wmpc/email?tab=history&x=1");
  });
  it("marks a new tab only when there is somewhere to go back to", () => {
    expect(playerManagePath("p1", "wmpc", "/admin/wmpc/email", true)).toContain("tab=new");
    expect(playerManagePath("p1", "wmpc", undefined, true)).not.toContain("tab=new");
  });
});
