import { request } from "./client";
export interface BackupDownload {
  id: string;
  expiresAt: number;
  signature: string;
  fileName: string;
  sha256: string;
  bytes: number;
  chunks: number;
}
function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadRecoveryZip(
  ticket: BackupDownload,
  environment: string,
  active = () => true,
) {
  if (
    !/^[a-f0-9]{64}$/.test(ticket.sha256) ||
    ticket.bytes <= 0 ||
    ticket.bytes > 8 * 1024 * 1024 ||
    ticket.chunks !== Math.ceil(ticket.bytes / (256 * 1024)) ||
    !ticket.fileName.startsWith(`belivrhq-${environment}-backup-`) ||
    !/^belivrhq-(live|staging)-backup-[a-f0-9-]+\.zip$/.test(ticket.fileName)
  )
    throw Error("Invalid backup download metadata.");
  const output = new Uint8Array(ticket.bytes);
  let offset = 0;
  for (let index = 0; index < ticket.chunks; index++) {
    if (!active())
      throw Error(
        "Backup download cancelled because the dashboard scope changed.",
      );
    const chunk = await request<{ index: number; data: string }>(
      "backups/download",
      environment,
      {
        id: ticket.id,
        expiresAt: ticket.expiresAt,
        signature: ticket.signature,
        index,
      },
    );
    const bytes = Uint8Array.from(atob(chunk.data), (c) => c.charCodeAt(0));
    if (
      chunk.index !== index ||
      bytes.length !== Math.min(256 * 1024, ticket.bytes - offset)
    )
      throw Error("Incomplete backup download; retry with a new confirmation.");
    output.set(bytes, offset);
    offset += bytes.length;
  }
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", output)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== ticket.sha256)
    throw Error("Backup checksum failed; no ZIP was saved.");
  if (!active()) throw Error("Dashboard scope changed; no ZIP was saved.");
  save(new Blob([output], { type: "application/zip" }), ticket.fileName);
  save(
    new Blob([`${digest}  ${ticket.fileName}\n`], { type: "text/plain" }),
    ticket.fileName + ".sha256",
  );
}
