import { describe, expect, it } from "vitest";
import {
  cleanImageUrl,
  pictureSource,
  picturePath,
  sniffPictureType,
} from "./picture";

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(
    xs.flatMap((x) =>
      typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x],
    ),
  );

describe("sniffPictureType", () => {
  it("recognises JPEG and WebP from their first bytes", () => {
    expect(sniffPictureType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe(
      "image/jpeg",
    );
    expect(sniffPictureType(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "))).toBe(
      "image/webp",
    );
  });

  it("refuses anything else", () => {
    expect(sniffPictureType(bytes(0x89, "PNG", 0x0d, 0x0a))).toBeNull();
    expect(sniffPictureType(bytes("<svg xmlns="))).toBeNull();
    expect(sniffPictureType(bytes("RIFF", 0, 0, 0, 0, "WAVE"))).toBeNull();
    expect(sniffPictureType(new Uint8Array())).toBeNull();
  });
});

describe("picturePath", () => {
  it("puts uploads in the user's folder", () => {
    const user = "00000000-0000-4000-8000-000000000001";
    const file = "00000000-0000-4000-8000-000000000002";
    expect(picturePath(user, file, "image/webp")).toBe(`${user}/${file}.webp`);
    expect(picturePath(user, file, "image/jpeg")).toBe(`${user}/${file}.jpg`);
  });
});

describe("cleanImageUrl", () => {
  it("keeps https links", () => {
    expect(cleanImageUrl(" https://example.com/a.jpg?w=600#x ")).toBe(
      "https://example.com/a.jpg?w=600",
    );
  });

  it("refuses other links", () => {
    expect(cleanImageUrl("http://example.com/a.jpg")).toBeNull();
    expect(cleanImageUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(cleanImageUrl("javascript:alert(1)")).toBeNull();
    expect(cleanImageUrl("https://user:pw@example.com/a.jpg")).toBeNull();
    expect(cleanImageUrl("not a link")).toBeNull();
    expect(cleanImageUrl(`https://example.com/${"a".repeat(1000)}`)).toBeNull();
  });
});

describe("pictureSource", () => {
  it("prefers an upload over the recipe's picture", () => {
    expect(
      pictureSource({ photoPath: "u/p.webp", recipeImageUrl: "https://x/y" }),
    ).toEqual({ kind: "upload", path: "u/p.webp" });
    expect(
      pictureSource({ photoPath: null, recipeImageUrl: "https://x/y" }),
    ).toEqual({ kind: "link", url: "https://x/y" });
    expect(pictureSource({ photoPath: null, recipeImageUrl: null })).toBeNull();
  });
});
