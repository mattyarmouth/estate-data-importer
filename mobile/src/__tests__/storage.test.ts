import { storage } from "../lib/storage";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));

test("the sign-in token is kept in the phone's secure storage and can be removed", async () => {
  await storage.set("t", "secret");
  expect(mockStore.get("t")).toBe("secret");
  expect(await storage.get("t")).toBe("secret");
  await storage.set("t", null);
  expect(await storage.get("t")).toBeNull();
});
