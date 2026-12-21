import { describe, expect, it } from "vitest";
import { dbProblem } from "./db-error";

describe("dbProblem", () => {
  it("names the Postgres error code", () => {
    const p = dbProblem({ code: "42703" });
    expect(p.code).toBe("db_42703");
    expect(p.message).toContain("error 42703");
    expect(p.message).toContain("migration");
  });

  it("keeps anything that isn't a plain code out of the answer", () => {
    expect(dbProblem({ code: "column x does not exist" }).code).toBe(
      "db_unknown",
    );
    expect(dbProblem({}).code).toBe("db_unknown");
    expect(dbProblem({ code: null }).code).toBe("db_unknown");
  });
});
