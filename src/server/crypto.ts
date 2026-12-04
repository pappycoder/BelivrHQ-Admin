import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import * as OTPAuth from "otpauth";
import { ensure } from "./errors";
export const token = () => randomBytes(32).toString("base64url");
export const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex");
export const mac = (key: string, text: string) =>
  createHmac("sha256", Buffer.from(key, "hex")).update(text).digest("hex");
export function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function passwordHash(
  password: string,
  salt = randomBytes(16).toString("hex"),
) {
  ensure(
    password.length >= 16 && password.length <= 128,
    "Use a password between 16 and 128 characters.",
  );
  return `${salt}:${scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex")}`;
}
export function passwordValid(password: string, encoded: string) {
  if (password.length < 16 || password.length > 128) return false;
  const [salt] = encoded.split(":");
  return same(passwordHash(password, salt), encoded);
}
export function encrypt(data: unknown, key: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const bytes = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([
    Buffer.from("BLVRAD01"),
    iv,
    bytes,
    cipher.getAuthTag(),
  ]);
}
export function decrypt<T>(data: Buffer, key: string): T {
  ensure(
    data.length >= 36 && data.subarray(0, 8).toString() === "BLVRAD01",
    "Control state is unreadable. Restore the private state and key backup.",
    503,
  );
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key, "hex"),
    data.subarray(8, 20),
  );
  cipher.setAuthTag(data.subarray(-16));
  return JSON.parse(
    Buffer.concat([
      cipher.update(data.subarray(20, -16)),
      cipher.final(),
    ]).toString("utf8"),
  );
}
export function authenticator(email: string, secret?: string) {
  return new OTPAuth.TOTP({
    issuer: "BelivrHQ Admin",
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: secret
      ? OTPAuth.Secret.fromBase32(secret)
      : new OTPAuth.Secret({ size: 20 }),
  });
}
export function totpCounter(
  email: string,
  secret: string,
  code: string,
  previous = -1,
  now = Date.now(),
) {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = authenticator(email, secret).validate({
    token: code,
    timestamp: now,
    window: 1,
  });
  const counter = delta === null ? null : Math.floor(now / 30000) + delta;
  return counter !== null && counter > previous ? counter : null;
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "null";
}
