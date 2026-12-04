import { it, expect, vi, afterEach } from "vitest";
import { safeCell, exportData } from "../../src/lib/exports";
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("neutralizes spreadsheet formulas, control characters and malformed values", () => {
  for (const s of [
    "=1+1",
    "+SUM(A1)",
    "-2+5",
    "@evil",
    '  =HYPERLINK("https://attacker")',
  ])
    expect(String(safeCell(s))).toMatch(/^'/);
  expect(safeCell(12)).toBe(12);
  expect(safeCell(null)).toBe("");
  expect(safeCell("a\u0000b")).toBe("ab");
});
it("creates a readable XLSX with environment, limits and safe strings rather than formulas", async () => {
  let blob: Blob | undefined;
  vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
    blob = value as Blob;
    return "blob:synthetic";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.stubGlobal("document", {
    createElement: () => ({ click: () => {}, href: "", download: "" }),
  });
  await exportData(
    "xlsx",
    {
      kind: "records",
      limit: 10000,
      hasMore: true,
      at: "2026-12-04T00:00:00Z",
      rows: [
        {
          values: {
            name: '=HYPERLINK("https://attacker")',
            email: "a@example.test",
            amount: 12,
          },
        },
      ],
    },
    "staging",
  );
  expect(blob).toBeDefined();
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  await workbook.xlsx.load(await blob!.arrayBuffer());
  expect(workbook.getWorksheet("Export metadata")!.getCell("B2").text).toBe(
    "STAGING",
  );
  expect(
    workbook.getWorksheet("Export metadata")!.getCell("B3").text,
  ).toContain("2026");
  const sheet = workbook.getWorksheet("Records")!;
  expect(sheet.getCell("A2").value).toBe('\'=HYPERLINK("https://attacker")');
  expect(sheet.getCell("C2").value).toBe(12);
  expect(sheet.getCell("A2").formula).toBeUndefined();
});
