import { createHash } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";

const { load, tag, path } = vi.hoisted(() => ({ load: vi.fn(), tag: vi.fn(), path: vi.fn() }));
vi.mock("../../../lib/bucket", () => ({ loadBucket: load }));
vi.mock("next/cache", () => ({ revalidateTag: tag, revalidatePath: path }));
import { POST } from "./route";

const code = "ab".repeat(32), hash = createHash("sha256").update(code).digest("hex");
const post = (body: string) => POST(new Request("http://localhost/api/edicion", { method: "POST", body }));
const bucket = (latest: string, notice: object | null) => load.mockImplementation(async (key: string) => {
  if (key === "site/latest.json") return Buffer.from(JSON.stringify({ edition: latest, files: {} }));
  if (!notice) throw new Error("404");
  return Buffer.from(JSON.stringify(notice));
});
beforeEach(() => { vi.clearAllMocks(); });

test("renews the cache with the code of the last notice", async () => {
  bucket("b", { edition: "b", sha256: hash });
  const answer = await post(code);
  expect([answer.status, await answer.json()]).toEqual([200, { edicion: "b" }]);
  expect(tag).toHaveBeenCalledWith("atlas-edicion", "max");
  expect(path).toHaveBeenCalledWith("/", "layout");
});

test("refuses other codes, a missing notice and an edition that is not current", async () => {
  bucket("b", { edition: "b", sha256: hash });
  expect((await post("cd".repeat(32))).status).toBe(403);
  load.mockClear();
  expect((await post("b")).status).toBe(403);
  expect(load).not.toHaveBeenCalled();
  bucket("b", null);
  expect((await post(code)).status).toBe(403);
  bucket("b", { edition: "a", sha256: hash });
  expect((await post(code)).status).toBe(409);
  expect(tag).not.toHaveBeenCalled();
});
