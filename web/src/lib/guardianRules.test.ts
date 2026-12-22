import { describe, expect, it } from "vitest";
import {
  ageOn,
  guardianLinkError,
  isValidDob,
  type LinkPerson,
} from "../../../supabase/functions/_shared/guardianRules";

const TODAY = "2026-12-20";
const person = (over: Partial<LinkPerson>): LinkPerson => ({
  id: "x", first_name: "Sam", dob: null, auth_user_id: null, ...over,
});
const parent = person({ id: "p", first_name: "Jess", dob: "1985-04-02", auth_user_id: "u" });
const child = person({ id: "c", first_name: "Wes", dob: "2014-06-01" });

describe("ageOn", () => {
  it("counts the birthday itself and not the day before", () => {
    expect(ageOn("2008-12-20", TODAY)).toBe(18);
    expect(ageOn("2008-12-21", TODAY)).toBe(17);
  });
});

describe("isValidDob", () => {
  it("rejects dates that don't exist, future dates and nonsense", () => {
    expect(isValidDob("2015-02-28", TODAY)).toBe(true);
    expect(isValidDob("2015-02-30", TODAY)).toBe(false);
    expect(isValidDob("2027-01-01", TODAY)).toBe(false);
    expect(isValidDob("June 1", TODAY)).toBe(false);
  });
});

describe("guardianLinkError", () => {
  it("allows an adult and a minor without a login", () => {
    expect(guardianLinkError(parent, child, TODAY)).toBeNull();
  });
  it("allows a parent whose date of birth or login is missing", () => {
    expect(guardianLinkError({ ...parent, dob: null, auth_user_id: null }, child, TODAY)).toBeNull();
  });
  it.each([
    ["the same person", child, child, /own parent/],
    ["a child with a login", parent, { ...child, auth_user_id: "u2" }, /own login/],
    ["a child with no date of birth", parent, { ...child, dob: null }, /date of birth first/],
    ["an impossible date of birth", parent, { ...child, dob: "2015-02-30" }, /real date/],
    ["a child who turned 18 today", parent, { ...child, dob: "2008-12-20" }, /18 or older/],
    ["a parent under 18", { ...parent, dob: "2010-01-01" }, child, /under 18/],
  ])("refuses %s", (_label, p, c, message) => {
    expect(guardianLinkError(p, c, TODAY)).toMatch(message);
  });
});
