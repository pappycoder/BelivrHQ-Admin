const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { makeZip, MAX } = require("../../scripts/backup-zip.cjs");
const unzipper = require("unzipper");
test("ZIP contains only ciphertext, checksums and instructions; standard reader verifies every byte", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "belivrhq-zip-test-"));
  try {
    const names = [
      "manifest.enc",
      "database.dump.enc",
      "encryption-keys.json.enc",
      "object-0.bin.enc",
    ];
    for (const name of names)
      fs.writeFileSync(
        path.join(dir, name),
        Buffer.from("BLVRBK01synthetic ciphertext " + name),
        { mode: 0o600 },
      );
    const opened = await unzipper.Open.buffer(makeZip(dir, "staging"));
    assert.deepEqual(
      opened.files.map((f) => f.path).sort(),
      [...names, "README.txt", "SHA256SUMS.txt"].sort(),
    );
    for (const file of opened.files)
      assert.equal((file.externalFileAttributes >>> 16) & 0o777, 0o600);
    for (const name of names)
      assert.deepEqual(
        await opened.files.find((f) => f.path === name).buffer(),
        fs.readFileSync(path.join(dir, name)),
      );
    assert.match(
      (
        await opened.files.find((f) => f.path === "README.txt").buffer()
      ).toString(),
      /key.*NOT included/s,
    );
    fs.writeFileSync(path.join(dir, "backup-key"), "never package keys", {
      mode: 0o600,
    });
    assert.throws(() => makeZip(dir, "live"), /ciphertext/);
    fs.unlinkSync(path.join(dir, "backup-key"));
    fs.unlinkSync(path.join(dir, "manifest.enc"));
    fs.symlinkSync(
      path.join(dir, "database.dump.enc"),
      path.join(dir, "manifest.enc"),
    );
    assert.throws(() => makeZip(dir, "live"), /Unsafe/);
    fs.unlinkSync(path.join(dir, "manifest.enc"));
    fs.writeFileSync(path.join(dir, "manifest.enc"), Buffer.alloc(MAX), {
      mode: 0o600,
    });
    assert.throws(() => makeZip(dir, "staging"), /8 MiB/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
