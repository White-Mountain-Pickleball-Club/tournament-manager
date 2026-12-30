import { describe, expect, it } from "vitest";
import { cleanSlug, destinationOf, facebookShareUrl, slugProblem, targetPathFor, textShareUrl } from "./shareLinks";

describe("share links", () => {
  it("builds and recognises destinations", () => {
    expect(targetPathFor("wmpc", "fall", "register")).toBe("/t/wmpc/fall/register");
    expect(destinationOf("wmpc", "fall", "/t/wmpc/fall")).toBe("home");
    expect(destinationOf("wmpc", "fall", "/t/wmpc/fall/other")).toBeNull();
  });
  it("cleans and checks names", () => {
    expect(cleanSlug(" Fall Open!! ")).toBe("fall-open");
    expect(slugProblem("fall-open")).toBeNull();
    expect(slugProblem("ab")).not.toBeNull();
    expect(slugProblem("-bad-")).not.toBeNull();
    expect(slugProblem("")).not.toBeNull();
  });
  it("encodes share urls", () => {
    expect(facebookShareUrl("https://x.test/s/a b")).toContain("u=https%3A%2F%2Fx.test%2Fs%2Fa%20b");
    expect(textShareUrl("https://x.test/s/a", "Join us")).toBe("sms:?&body=Join%20us%20https%3A%2F%2Fx.test%2Fs%2Fa");
  });
});
