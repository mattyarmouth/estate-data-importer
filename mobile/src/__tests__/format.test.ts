import { normaliseServer } from "../lib/api";
import { parseUkDate, plural, ukDate } from "../shared/format";

test("UK dates are read day first and impossible dates are refused", () => {
  expect(parseUkDate("17/05/2019")).toBe("2019-05-17");
  expect(parseUkDate("7-5-19")).toBe("2019-05-07");
  expect(parseUkDate("31/02/2020")).toBeNull();
  expect(parseUkDate("2019-05-17")).toBeNull();
  expect(ukDate("2019-05-17")).toBe("17/05/2019");
});

test("server addresses get https and lose trailing slashes", () => {
  expect(normaliseServer(" importer.example.co.uk/ ")).toBe("https://importer.example.co.uk");
  expect(normaliseServer("http://localhost:8081")).toBe("http://localhost:8081");
});

test("plurals", () => {
  expect(plural(1, "row", "rows")).toBe("1 row");
  expect(plural(1200, "row", "rows")).toBe("1,200 rows");
});
