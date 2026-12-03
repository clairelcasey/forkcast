import { describe, expect, it } from "vitest";
import { logLink, MAX_LOG_LINK_LENGTH, readLogParam } from "./log-link";

describe("readLogParam", () => {
  it("reads a meal line", () => {
    expect(readLogParam("2 eggs and toast")).toBe("2 eggs and toast");
    expect(readLogParam(["salmon bowl", "ignored"])).toBe("salmon bowl");
  });

  it("flattens line breaks and trims", () => {
    expect(readLogParam("  oatmeal\nwith berries\t ")).toBe(
      "oatmeal with berries",
    );
  });

  it("ignores empty or missing values", () => {
    expect(readLogParam(undefined)).toBeNull();
    expect(readLogParam("   ")).toBeNull();
    expect(readLogParam([])).toBeNull();
  });

  it("cuts very long lines", () => {
    const long = "rice ".repeat(200);
    expect(readLogParam(long)!.length).toBeLessThanOrEqual(MAX_LOG_LINK_LENGTH);
  });
});

describe("logLink", () => {
  it("encodes the line, and the day when given", () => {
    expect(logLink("https://forkcast.example", "2 eggs & toast")).toBe(
      "https://forkcast.example/?log=2+eggs+%26+toast",
    );
    expect(logLink("https://forkcast.example", "pasta", "2026-12-02")).toBe(
      "https://forkcast.example/?day=2026-12-02&log=pasta",
    );
  });

  it("round-trips through readLogParam", () => {
    const url = new URL(logLink("https://f.example", "chicken, ½ cup rice"));
    expect(readLogParam(url.searchParams.get("log"))).toBe(
      "chicken, ½ cup rice",
    );
  });
});
