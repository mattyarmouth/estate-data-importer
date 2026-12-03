import { screenFor } from "../lib/deepLink";

jest.mock("expo-linking", () => ({
  parse: (url: string) => {
    const u = new URL(url);
    return { hostname: u.hostname || null, path: u.pathname.replace(/^\//, "") || null };
  },
}));

test("links to a file or project open that screen", () => {
  expect(screenFor("dataimporter://files/12")).toBe("/files/12");
  expect(screenFor("dataimporter://projects/3")).toBe("/projects/3");
  expect(screenFor("dataimporter://projects/3/find")).toBe("/projects/3/find");
  expect(screenFor("https://importer.example/files/12")).toBe("/files/12");
});

test("anything else is ignored", () => {
  expect(screenFor(null)).toBeNull();
  expect(screenFor("dataimporter://")).toBeNull();
  expect(screenFor("dataimporter://files/abc")).toBeNull();
  expect(screenFor("dataimporter://review/1/../../etc")).toBeNull();
  expect(screenFor("https://evil.example/login")).toBeNull();
});
