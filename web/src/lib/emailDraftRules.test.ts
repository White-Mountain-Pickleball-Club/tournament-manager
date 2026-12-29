import { describe, expect, it } from "vitest";
import {
  NO_FILTERS, draftPreview, draftTime, emptyContent, firstNames, hasWords, joinedSince, listAtSave, listNames, nothingWasSent, parseFilters, sameContent, sendErrorText, testErrorText, testResultText, withFilters,
} from "./emailDraftRules";

describe("email draft rules", () => {
  it("reads stored filters and ignores what it can't read", () => {
    expect(parseFilters({ source: "import", addedSince: "2026-12-01", search: "a" })).toEqual({
      source: "import", addedSince: "2026-12-01", search: "a",
    });
    expect(parseFilters({ source: "nope", search: 3 })).toEqual(NO_FILTERS);
    expect(parseFilters(null)).toEqual(NO_FILTERS);
  });

  it("order of removed people is not a change; a filter is", () => {
    const a = { ...emptyContent("x@y.co"), excluded: ["1", "2"] };
    expect(sameContent(a, { ...a, excluded: ["2", "1"] })).toBe(true);
    expect(sameContent(a, { ...a, filters: { ...NO_FILTERS, search: "bob" } })).toBe(false);
  });

  it("names a few people and counts the rest", () => {
    expect(firstNames(["A", "B", "C", "D"])).toBe(listNames(["A", "B", "C", "D"]));
    expect(firstNames(["A", "B", "C", "D", "E"])).toBe(listNames(["A", "B", "C", "2 more"]));
  });

  it("finds who joined since the draft was saved", () => {
    expect(joinedSince({ known: ["1", "2"], excluded: ["2", "9"] }, ["1", "2", "3", "9"])).toEqual(["3"]);
    expect(joinedSince({ known: null, excluded: [] }, ["1"])).toEqual([]);
  });

  it("blank space is not words", () => {
    expect(hasWords({ subject: " ", body: "\n" })).toBe(false);
    expect(hasWords({ subject: "", body: "Hi" })).toBe(true);
  });

  it("previews the first line without tags", () => {
    expect(draftPreview("\n\n  Hello there \nmore", false)).toBe("Hello there");
    expect(draftPreview("<style>p{color:red}</style><h2>Big&nbsp;news &amp; more</h2><p>x</p>", true)).toBe("Big news & more");
    expect(draftPreview("2 < 3 > 1", false)).toBe("2 < 3 > 1");
    expect(draftPreview("<p></p>", true)).toBe("");
  });

  it("dates a draft", () => {
    const now = new Date(2026, 11, 27, 18, 0);
    expect(draftTime(new Date(2026, 11, 27, 14, 14).toISOString(), now)).toBe("today, 2:14 PM");
    expect(draftTime(new Date(2026, 11, 26, 9, 5).toISOString(), now)).toBe("Dec 26, 9:05 AM");
    expect(draftTime(new Date(2025, 11, 26, 9, 5).toISOString(), now)).toBe("Dec 26, 2025, 9:05 AM");
  });

  it("lists names", () => {
    expect(listNames(["a"])).toBe("a");
    expect(listNames(["a", "b", "c"])).toBe("a, b and c");
  });

  it("someone new is still asked about after filters change, are saved and change back", () => {
    // Saved for "1"; "2" was left out by the filter. "new" joined since, and "3" fits it now.
    const listed = ["1", "2", "3", "new"];
    const saved = { ...emptyContent(""), known: ["1"], others: ["2", "3"] };
    const joined = joinedSince(saved, ["1", "3"]);
    expect(joined).toEqual(["3"]);
    const narrow = withFilters(saved, { search: "x" }, joined);
    const again = { ...narrow, ...listAtSave(narrow, listed, ["1"]) }; // saved while narrowed
    expect(again).toMatchObject({ known: ["1"], others: ["2"] });
    const wide = withFilters(again, { search: "" }, []);
    expect(wide.known).toEqual(["1", "2"]);
    expect(joinedSince(wide, listed)).toEqual(["3", "new"]);
    // A first save knows everyone.
    expect(listAtSave(emptyContent(""), listed, ["1"])).toEqual({ known: ["1"], others: ["2", "3", "new"] });
  });

  it("never shows a server code", () => {
    expect(sendErrorText("no_recipients")).toBe("None of these people can be emailed now.");
    expect(sendErrorText("too_many_recipients (max 3000)")).toContain("3,000");
    for (const code of ["internal_error", "broadcast_log_failed", "duplicate key value violates a constraint", "Failed to fetch", "Edge Function returned a non-2xx status code"]) {
      expect(sendErrorText(code)).toBe("The send stopped because of a problem on our side.");
    }
    const refused = sendErrorText("Resend rejected the send — no emails went out. resend POST /emails/batch → 403: The example.com domain is not verified.");
    expect(refused).toMatch(/Try again/);
    expect(refused).not.toMatch(/Resend|domain|went out/);
  });

  it("says how a test went, and that contacts got nothing when it didn't", () => {
    expect(testResultText({ sent: 1, failed: [] }, "").text).toMatch(/^Test sent to 1 address\./);
    expect(testResultText({ sent: 1, failed: ["me", "email", "admin", "admin"] }, "a@example.com")).toEqual({
      ok: false, text: "Test sent to 1 of 5 addresses. It failed for you, a@example.com and 2 club admins. Nothing went to your contacts.",
    });
    expect(testResultText({ sent: 0, failed: ["me"], uncertain: true }, "").text).toMatch(/^The test couldn't be confirmed for you\./);
    expect(testErrorText("consent_required")).toMatch(/aren't available here yet.*Nothing went to your contacts\.$/);
    expect(testErrorText("internal_error")).not.toContain("internal_error");
  });

  it("only a clean refusal counts as nothing sent", () => {
    expect(nothingWasSent(400, "no_recipients")).toBe(true);
    expect(nothingWasSent(400, "bad", true)).toBe(false);
    expect(nothingWasSent(502, "Resend rejected the send — no emails went out. resend POST /emails/batch → 422: bad", true)).toBe(true);
    expect(nothingWasSent(502, "Resend rejected the send — no emails went out. resend POST /emails/batch → 422: bad")).toBe(true);
    // The mail service may have taken them before the connection dropped.
    expect(nothingWasSent(502, "Resend rejected the send — no emails went out. error sending request")).toBe(false);
    expect(nothingWasSent(502, "Resend rejected the send — no emails went out. resend POST /emails/batch → 500: x")).toBe(false);
    expect(nothingWasSent(500, "internal_error")).toBe(false);
    expect(nothingWasSent(504, "timeout")).toBe(false);
    expect(nothingWasSent(undefined, "Failed to fetch")).toBe(false);
  });
});
