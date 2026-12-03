import { describe, expect, it } from "vitest";
import {
  consentPath,
  readAuthorizationId,
  safeConsentReturn,
} from "./consent-path";

describe("safeConsentReturn", () => {
  it("keeps the consent page and its authorization id", () => {
    expect(safeConsentReturn("/oauth/consent?authorization_id=abc-123_X")).toBe(
      "/oauth/consent?authorization_id=abc-123_X",
    );
  });

  it("drops extra parameters", () => {
    expect(
      safeConsentReturn("/oauth/consent?authorization_id=abc&x=https://evil"),
    ).toBe("/oauth/consent?authorization_id=abc");
  });

  it("refuses anything else", () => {
    for (const next of [
      null,
      "/",
      "/account",
      "https://evil.example/oauth/consent?authorization_id=a",
      "//evil.example/oauth/consent?authorization_id=a",
      "/oauth/consent",
      "/oauth/consent?authorization_id=",
      "/oauth/consent?authorization_id=a%2F..%2F",
      "/oauth/consentx?authorization_id=a",
      ["/oauth/consent?authorization_id=a"],
    ]) {
      expect(safeConsentReturn(next)).toBeNull();
    }
  });
});

describe("readAuthorizationId", () => {
  it("accepts plain ids only", () => {
    expect(readAuthorizationId("abc")).toBe("abc");
    expect(readAuthorizationId(["abc", "def"])).toBe("abc");
    expect(readAuthorizationId("a b")).toBeNull();
    expect(readAuthorizationId("x".repeat(129))).toBeNull();
    expect(readAuthorizationId(undefined)).toBeNull();
  });

  it("round-trips with consentPath", () => {
    expect(safeConsentReturn(consentPath("id_1"))).toBe(consentPath("id_1"));
  });
});
