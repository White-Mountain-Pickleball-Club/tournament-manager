import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseRecipients, parseTestTo, sendBatch, testRecipients, UNCERTAIN_SEND } from "../../../supabase/functions/_shared/broadcastDelivery";
import { sendOneEmail } from "../../../supabase/functions/_shared/attachments";

const person = (playerId: string, email: string) => ({ playerId, email, first: "", last: "" });
const parent = person("b-parent", "home@example.com");
const child = person("a-child", "home@example.com");
const other = person("c-other", "other@example.com");
const ids = (rs: { playerId: string }[]) => rs.map((r) => r.playerId);

describe("who a club email goes to", () => {
  it("keeps the person picked at a shared address, whoever is listed first", () => {
    for (const all of [[parent, child, other], [other, child, parent]]) {
      expect(ids(chooseRecipients(all, ["b-parent", "c-other"]))).toEqual(["b-parent", "c-other"]);
      expect(ids(chooseRecipients(all, ["a-child"]))).toEqual(["a-child"]);
    }
  });
  it("emails an address once, in the same order every time", () => {
    expect(ids(chooseRecipients([other, parent, child]))).toEqual(["a-child", "c-other"]);
    expect(chooseRecipients([child, parent, other])).toEqual(chooseRecipients([other, parent, child]));
  });
  it("an empty pick is nobody, not everybody", () => {
    expect(chooseRecipients([parent, other], [])).toEqual([]);
  });
});

describe("who a test email goes to", () => {
  const all = { me: true, admins: true, email: "Typed@example.com" };
  it("sender, typed address and admins, each address once", () => {
    expect(testRecipients(all, "me@example.com", ["ME@example.com", "boss@example.com", "typed@example.com"])).toEqual([
      { who: "me", email: "me@example.com" },
      { who: "email", email: "Typed@example.com" },
      { who: "admin", email: "boss@example.com" },
    ]);
  });
  it("only who was asked for", () => {
    const none = { me: false, admins: false, email: null };
    expect(testRecipients(none, "me@example.com", ["boss@example.com"])).toEqual([]);
    expect(testRecipients({ ...none, me: true }, null, [])).toEqual([]);
    expect(testRecipients({ ...none, admins: true }, "me@example.com", ["me@example.com"])).toEqual([{ who: "admin", email: "me@example.com" }]);
  });
  it("refuses what it can't read", () => {
    for (const bad of [null, true, "me", [], { email: 3 }, { email: "nope" }, { email: "a@example.com,b@example.com" }, { email: "A <a@example.com>" }]) {
      expect(parseTestTo(bad)).toBeNull();
    }
    expect(parseTestTo({ me: "yes", email: " a@example.com " })).toEqual({ me: false, admins: false, email: "a@example.com" });
  });
});

const reply = (status: number, body: string) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch;
const dropped = vi.fn(async () => { throw new TypeError("connection closed"); }) as unknown as typeof fetch;

describe("what the mail service's answer proves (mocked)", () => {
  const batch = (post: typeof fetch) => sendBatch("key", [{}, {}], post).then((r) => r.outcome);

  it("only a clear no is a refusal", async () => {
    expect(await batch(reply(403, "domain not verified"))).toBe("refused");
    expect(await batch(reply(422, "bad from"))).toBe("refused");
    for (const post of [dropped, reply(500, "x"), reply(502, "x"), reply(408, "x"), reply(200, "not json"), reply(200, "{}"), reply(200, "null"), reply(200, '{"data":[{"id":"1"}]}')]) {
      expect(await batch(post)).toBe("uncertain");
    }
    expect(await sendBatch("key", [{}, {}], reply(200, '{"data":[{"id":"1"},{}]}'))).toEqual({ outcome: "accepted", ids: ["1", null] });
  });

  afterEach(() => vi.unstubAllGlobals());
  it("says the same of an email with a PDF", async () => {
    const one = (post: typeof fetch) => {
      vi.stubGlobal("fetch", post);
      return sendOneEmail("key", {});
    };
    expect(await one(reply(422, "bad"))).toMatchObject({ ok: false, uncertain: false });
    expect(await one(reply(500, "x"))).toMatchObject({ ok: false, uncertain: true });
    expect(await one(dropped)).toMatchObject({ ok: false, uncertain: true });
    // Taken, though the id can't be read: it counts as sent.
    expect(await one(reply(200, "not json"))).toEqual({ ok: true, id: null });
  });

  it("the uncertain message never reads as proof that nothing went out", () => {
    expect(UNCERTAIN_SEND).not.toMatch(/no emails went out/i);
  });
});
