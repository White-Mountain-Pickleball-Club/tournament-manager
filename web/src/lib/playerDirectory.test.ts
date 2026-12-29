import { describe, expect, it } from "vitest";
import {
  maskEmail,
  parseDirectorySearch,
  toDirectoryPlayer,
} from "../../../supabase/functions/_shared/playerDirectory";

describe("maskEmail", () => {
  it("keeps the first and last letter before the @", () => {
    expect(maskEmail("ronwest@gmail.com")).toBe("r*****t@gmail.com");
    expect(maskEmail("abc@x.org")).toBe("a*c@x.org");
  });
  it("never shows a short name in full", () => {
    expect(maskEmail("ab@x.org")).toBe("a*@x.org");
    expect(maskEmail("a@x.org")).toBe("*@x.org");
  });
  it("handles nothing, spaces and values that aren't an address", () => {
    expect(maskEmail(null)).toBeNull();
    expect(maskEmail(undefined)).toBeNull();
    expect(maskEmail("  ")).toBeNull();
    expect(maskEmail(" sam@x.org ")).toBe("s*m@x.org");
    for (const odd of ["5550100200", "@x.org", "sam@"]) expect(maskEmail(odd)).toBe("***");
  });
  it("uses the last @ so a quoted one is starred too", () => {
    expect(maskEmail('"a@b"@x.org')).toBe('"***"@x.org');
  });
});

describe("toDirectoryPlayer", () => {
  it("returns only the allowed fields", () => {
    const row = {
      id: "p", first_name: "Sam", last_name: "Lee", email: "samlee@x.org",
      auth_user_id: "u", gender: null, self_rating_doubles: 3.5,
      self_rating_mixed: null, self_rating_singles: null,
      phone: "555", dob: "2000-01-01",
    };
    const out = toDirectoryPlayer(row);
    expect(out).toEqual({
      id: "p", first_name: "Sam", last_name: "Lee", masked_email: "s****e@x.org",
      has_account: true, gender: null, self_rating_doubles: 3.5,
      self_rating_mixed: null, self_rating_singles: null,
    });
  });
});

describe("parseDirectorySearch", () => {
  it("splits names into words", () => {
    expect(parseDirectorySearch(" Sam  Lee ")).toEqual({ kind: "names", terms: ["Sam", "Lee"] });
    expect(parseDirectorySearch("O'Brien-Smith")).toEqual({ kind: "names", terms: ["O'Brien-Smith"] });
  });
  it("takes a complete email and refuses part of one", () => {
    expect(parseDirectorySearch("sam@x.org")).toEqual({ kind: "email", email: "sam@x.org" });
    // Capitals pass through: the email column is citext, so the match ignores them.
    expect(parseDirectorySearch("Sam@X.org")).toEqual({ kind: "email", email: "Sam@X.org" });
    for (const q of ["sam@", "@x.org", "sam@x", "sam@x.org lee"]) {
      expect(parseDirectorySearch(q)).toEqual({ kind: "none" });
    }
  });
  it("drops pattern characters and too-short searches", () => {
    expect(parseDirectorySearch('S%a_m*,()"\\')).toEqual({ kind: "names", terms: ["Sam"] });
    for (const q of ["%%", "__", "a", ""]) expect(parseDirectorySearch(q)).toEqual({ kind: "none" });
  });
});
