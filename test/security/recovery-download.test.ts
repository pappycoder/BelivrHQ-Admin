import { afterEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { downloadRecoveryZip } from "../../src/lib/recovery-download";
import { request } from "../../src/lib/client";
vi.mock("../../src/lib/client", () => ({ request: vi.fn() }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
function setup() {
  const data = Buffer.alloc(300000, 7),
    id = randomUUID();
  const ticket = {
    id,
    expiresAt: Date.now() + 60000,
    signature: "synthetic",
    fileName: `belivrhq-staging-backup-${id}.zip`,
    sha256: createHash("sha256").update(data).digest("hex"),
    bytes: data.length,
    chunks: 2,
  };
  const saves: { blob: Blob; name: string }[] = [];
  const blobs: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    blobs.push(blob as Blob);
    return "blob:synthetic";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.stubGlobal("document", {
    createElement: () => {
      const a = {
        href: "",
        download: "",
        click: () => {
          saves.push({ blob: blobs.at(-1)!, name: a.download });
        },
      };
      return a;
    },
  });
  vi.mocked(request).mockImplementation(async (_path, _env, input) => {
    const index = (input as { index: number }).index;
    return {
      index,
      data: data
        .subarray(index * 256 * 1024, (index + 1) * 256 * 1024)
        .toString("base64"),
    } as never;
  });
  return { data, ticket, saves };
}
it("assembles bounded chunks, checks SHA-256 and saves the ZIP plus its checksum", async () => {
  const f = setup();
  await downloadRecoveryZip(f.ticket, "staging");
  expect(f.saves.map((s) => s.name)).toEqual([
    f.ticket.fileName,
    f.ticket.fileName + ".sha256",
  ]);
  expect(Buffer.from(await f.saves[0].blob.arrayBuffer())).toEqual(f.data);
  expect(await f.saves[1].blob.text()).toContain(f.ticket.sha256);
});
it("never saves a corrupt, incomplete, wrong-environment or superseded backup", async () => {
  const f = setup();
  await expect(
    downloadRecoveryZip({ ...f.ticket, sha256: "0".repeat(64) }, "staging"),
  ).rejects.toThrow(/checksum/);
  await expect(downloadRecoveryZip(f.ticket, "live")).rejects.toThrow(
    /metadata/,
  );
  await expect(
    downloadRecoveryZip(f.ticket, "staging", () => false),
  ).rejects.toThrow(/scope/);
  vi.mocked(request).mockResolvedValue({ index: 0, data: "AA==" } as never);
  await expect(downloadRecoveryZip(f.ticket, "staging")).rejects.toThrow(
    /Incomplete/,
  );
  expect(f.saves).toHaveLength(0);
});
