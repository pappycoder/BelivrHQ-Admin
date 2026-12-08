import { loadBrowserExcelJS } from "./browser-excel";
import { APP_NAME } from "./brand";
export function safeCell(value: unknown): string | number | boolean {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value;
  const text =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  const normalized = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .slice(0, 30000);
  return /^[\s]*[=+\-@]/.test(normalized) ? "'" + normalized : normalized;
}
type DataRecord = Record<string, unknown>;
function datasets(result: DataRecord): { name: string; rows: DataRecord[] }[] {
  if (result.kind === "records")
    return [
      {
        name: "Records",
        rows: (result.rows as { values: DataRecord }[]).map((r) => r.values),
      },
    ];
  const data = result.data;
  if (Array.isArray(data)) return [{ name: String(result.kind), rows: data }];
  if (data && typeof data === "object") {
    const entries = Object.entries(data as DataRecord),
      arrays = entries.filter(([, v]) => Array.isArray(v));
    return [
      {
        name: "Summary",
        rows: entries
          .filter(([, v]) => !Array.isArray(v) && !(v && typeof v === "object"))
          .map(([metric, value]) => ({ metric, value })),
      },
      ...arrays.map(([name, rows]) => ({
        name,
        rows: (rows as unknown[]).map((row) =>
          row && typeof row === "object" ? (row as DataRecord) : { value: row },
        ),
      })),
    ];
  }
  return [{ name: "Data", rows: [] }];
}
function columns(rows: DataRecord[]) {
  return [...new Set(rows.flatMap((r) => Object.keys(r)))];
}
export async function exportData(
  format: "xlsx" | "pdf",
  result: DataRecord,
  environment: string,
) {
  const sets = datasets(result),
    stamp = new Date().toISOString(),
    filename = `belivrhq-${environment}-${String(result.kind || "data")}-${stamp.slice(0, 10)}`;
  let logo = "";
  if (typeof window !== "undefined") {
    try {
      const response = await fetch("/brand/belivrhq-lockup-navy.png", {
        cache: "force-cache",
      });
      if (response.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192)
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        logo = "data:image/png;base64," + btoa(binary);
      }
    } catch {
      /* Text branding remains available offline. */
    }
  }
  const metadata: DataRecord[] = [
    { field: "Environment", value: environment.toUpperCase() },
    { field: "Exported at", value: stamp },
    {
      field: "Source timestamp",
      value: String(result.at || (result.data as DataRecord)?.at || stamp),
    },
    { field: "Row limit", value: String(result.limit || 10000) },
    {
      field: "More records exist",
      value: result.hasMore
        ? "Yes — refine filters or export another slice"
        : "Not reported",
    },
    {
      field: "Security",
      value:
        "Authorized snapshot; credentials and sensitive fields redacted; spreadsheet formulas neutralized",
    },
  ];
  if (format === "xlsx") {
    const { Workbook } = await loadBrowserExcelJS();
    const workbook = new Workbook();
    workbook.creator = APP_NAME;
    for (const set of [{ name: "Export metadata", rows: metadata }, ...sets]) {
      const sheet = workbook.addWorksheet(
        set.name.replace(/[\\/*?:\[\]]/g, " ").slice(0, 31) || "Data",
      );
      const names = columns(set.rows);
      sheet.columns = names.map((key) => ({
        header: key,
        key,
        width: Math.min(42, Math.max(16, key.length + 4)),
      }));
      for (const row of set.rows)
        sheet.addRow(
          Object.fromEntries(names.map((name) => [name, safeCell(row[name])])),
        );
      sheet.eachRow((row) =>
        row.eachCell((cell) => {
          cell.font = { ...cell.font, name: "Inter" };
        }),
      );
      sheet.getRow(1).font = {
        name: "Inter Tight",
        bold: true,
        color: { argb: "FFFFFFFF" },
      };
      sheet.getRow(1).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF06494A" },
      };
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      if (names.length)
        sheet.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: Math.max(1, set.rows.length + 1), column: names.length },
        };
    }
    if (logo) {
      const image = workbook.addImage({ base64: logo, extension: "png" });
      workbook.getWorksheet("Export metadata")!.addImage(image, {
        tl: { col: 3, row: 0 },
        ext: { width: 210, height: 115 },
      });
    }
    const buffer = await workbook.xlsx.writeBuffer();
    download(
      new Blob([buffer as unknown as ArrayBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      filename + ".xlsx",
    );
  } else {
    const { jsPDF } = await import("jspdf"),
      { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a3",
    });
    let font = "helvetica";
    if (typeof window !== "undefined") {
      const response = await fetch("/fonts/BelivrHQPrint-Regular.ttf", {
        cache: "force-cache",
      });
      if (!response.ok)
        throw new Error(
          "The embedded export font is unavailable. Retry when local assets are ready.",
        );
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      doc.addFileToVFS("BelivrHQPrint-Regular.ttf", btoa(binary));
      doc.addFont("BelivrHQPrint-Regular.ttf", "BelivrHQPrint", "normal");
      font = "BelivrHQPrint";
      doc.setFont(font);
    }
    doc.setProperties({ title: APP_NAME + " data export", author: APP_NAME });
    doc.setFontSize(22);
    if (logo) {
      doc.addImage(logo, "PNG", 36, 17, 140, 31.8);
      doc.setFontSize(19);
      doc.text("Admin export", 185, 42);
    } else doc.text(APP_NAME, 36, 42);
    doc.setFontSize(10);
    doc.text(
      `${environment.toUpperCase()} · ${stamp} · authorized export`,
      36,
      62,
    );
    autoTable(doc, {
      startY: 78,
      head: [["Export detail", "Value"]],
      body: metadata.map((r) => [String(r.field), String(r.value)]),
      styles: { font, fontSize: 8 },
      margin: 36,
      headStyles: { fillColor: [6, 73, 74], fontStyle: "normal" },
    });
    for (const set of sets) {
      const names = columns(set.rows);
      if (!names.length) continue;
      // Split wide tables horizontally, repeating identity columns in each section.
      for (let start = 0; start < names.length; start += 8) {
        const chunk = names.slice(start, start + 8);
        doc.addPage();
        doc.setFontSize(15);
        doc.text(
          `${set.name} · columns ${start + 1}–${start + chunk.length}`,
          36,
          38,
        );
        autoTable(doc, {
          startY: 52,
          head: [["Row", ...chunk]],
          body: set.rows.map((row, index) => [
            String(index + 1),
            ...chunk.map((name) => String(safeCell(row[name]))),
          ]),
          styles: { font, fontSize: 7, overflow: "linebreak", cellPadding: 4 },
          headStyles: { fillColor: [6, 73, 74], fontStyle: "normal" },
          margin: 36,
          rowPageBreak: "avoid",
        });
      }
    }
    doc.save(filename + ".pdf");
  }
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadEncryptedBackup(data: {
  fileName: string;
  encrypted: string;
}) {
  const bytes = Uint8Array.from(atob(data.encrypted), (c) => c.charCodeAt(0));
  download(
    new Blob([bytes], { type: "application/octet-stream" }),
    data.fileName,
  );
}
