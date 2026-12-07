"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { crc32 } = require("node:zlib");
const MAX = 8 * 1024 * 1024;
function makeZip(directory, environment) {
  if (!["live", "staging"].includes(environment))
    throw Error("Unknown backup environment.");
  const names = fs.readdirSync(directory).sort();
  if (
    !names.includes("manifest.enc") ||
    !names.includes("database.dump.enc") ||
    !names.includes("encryption-keys.json.enc") ||
    names.some(
      (name) =>
        !/^(manifest|database\.dump|encryption-keys\.json|object-\d+\.bin)\.enc$/.test(
          name,
        ),
    )
  )
    throw Error("Only verified ciphertext may be packaged.");
  let total = 0;
  for (const name of names) {
    const stat = fs.lstatSync(path.join(directory, name));
    if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077)
      throw Error("Unsafe backup file.");
    total += stat.size + name.length * 2 + 128;
  }
  if (total > MAX - 8192)
    throw Error(
      "ZIP exceeds the 8 MiB dashboard download limit. The full encrypted archive is retained on the worker.",
    );
  const entries = names.map((name) => ({
    name,
    bytes: fs.readFileSync(path.join(directory, name)),
  }));
  entries.push({
    name: "SHA256SUMS.txt",
    bytes: Buffer.from(
      entries
        .map(
          (e) =>
            createHash("sha256").update(e.bytes).digest("hex") + "  " + e.name,
        )
        .join("\n") + "\n",
    ),
  });
  entries.push({
    name: "README.txt",
    bytes: Buffer.from(
      `BelivrHQ ${environment.toUpperCase()} encrypted recovery snapshot\n\nDatabase, persistent Auth records and application storage files.\nKeep the separate backup decryption key in a password manager. It is NOT included.\nUpload this ZIP and its external SHA-256 checksum to your restricted recovery folder.\nA downloaded ZIP is not proof of offsite verification or a working daily backup schedule.\nProvider settings, dashboard control state and deployment secrets require separate protection.
Extract into a private directory (0700); ensure extracted .enc files have mode 0600 before using the recovery engine.\n`,
    ),
  });
  const local = [],
    central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name),
      size = entry.bytes.length,
      crc = crc32(entry.bytes);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(size, 18);
    header.writeUInt32LE(size, 22);
    header.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x800, 8);
    c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(size, 20);
    c.writeUInt32LE(size, 24);
    c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE((0o100600 << 16) >>> 0, 38);
    c.writeUInt32LE(offset, 42);
    local.push(header, name, entry.bytes);
    central.push(c, name);
    offset += header.length + name.length + size;
  }
  const directoryBytes = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  const zip = Buffer.concat([...local, directoryBytes, end]);
  if (zip.length > MAX)
    throw Error(
      "ZIP exceeds dashboard limit; full archive retained on worker.",
    );
  return zip;
}
module.exports = { makeZip, MAX };
