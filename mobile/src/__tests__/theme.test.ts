import { applyScheme, C, isDark, T, themed } from "../components/theme";

test("switching light/dark updates the colours and every style made from them, in place", () => {
  applyScheme("light");
  const card = themed(() => ({ box: { backgroundColor: C.card, borderColor: C.line } }));
  const lightCard = card.box.backgroundColor;
  const heading = T.h1;
  expect(applyScheme("dark")).toBe(true);
  expect(isDark()).toBe(true);
  expect(card.box.backgroundColor).not.toBe(lightCard);
  expect(card.box.backgroundColor).toBe(C.card);
  expect(T.h1).toBe(heading);                 // the same object, so modules holding it see the change
  expect(T.h1.color).toBe(C.text);
  expect(applyScheme("dark")).toBe(false);    // no change, no redraw
  applyScheme("light");
  expect(card.box.backgroundColor).toBe(lightCard);
});
