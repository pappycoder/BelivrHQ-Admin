"use client";
import Brand from "./brand";
import ThemeSwitch from "./theme-switch";
import { useState } from "react";
import { ShieldCheck, LockKeyhole, ArrowRight, Check } from "lucide-react";
import { request, message } from "../lib/client";
export interface Account {
  id: string;
  name: string;
  email: string;
  role: "owner" | "operator" | "viewer";
  environments: ("staging" | "live")[];
  disabled: boolean;
  createdAt: string;
}
export interface Session {
  account: Account;
  environment: "staging" | "live";
  expiresAt: number;
  mfaFresh: boolean;
  liveUnlockedUntil: number;
  availableEnvironments?: ("staging" | "live")[];
}
interface Enrollment {
  enrollment: string;
  qr: string;
  secret: string;
  recovery: string[];
}
export default function Access({
  setup,
  invitation,
  onSuccess,
}: {
  setup: boolean;
  invitation: string;
  onSuccess: () => void;
}) {
  const [enroll, setEnroll] = useState<Enrollment | null>(null),
    [creating, setCreating] = useState(setup || !!invitation),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const [form, setForm] = useState({
    email: "",
    name: "",
    password: "",
    token: invitation,
    code: "",
  });
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (enroll) {
        await request("auth/activate", undefined, {
          enrollment: enroll.enrollment,
          code: form.code,
          savedRecoveryCodes: saved,
        });
        setEnroll(null);
        setForm({ email: "", name: "", password: "", token: "", code: "" });
        onSuccess();
      } else if (creating) {
        const data = await request<Enrollment>("auth/enroll", undefined, {
          token: form.token,
          email: form.email,
          name: form.name,
          password: form.password,
        });
        setForm({ ...form, password: "", token: "", code: "" });
        setEnroll(data);
      } else {
        await request("auth/login", undefined, {
          email: form.email,
          password: form.password,
          code: form.code,
        });
        setForm({ ...form, password: "", code: "" });
        onSuccess();
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const field =
    (name: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...form, [name]: e.target.value });
  return (
    <main className="access-page">
      <div className="access-theme-toggle">
        <ThemeSwitch />
      </div>
      <section className="access-story">
        <Brand />
        <div>
          <span className="eyebrow light">
            BUILT FOR THE PEOPLE BEHIND BELIVRHQ
          </span>
          <h1>
            A clearer view.
            <br />A safer control.
          </h1>
          <p>
            Your databases, people and operations, together in one carefully
            controlled workspace.
          </p>
          <div className="access-checks">
            {[
              "Owner-controlled administrator access",
              "Mandatory authenticator verification",
              "Explicit environment and action confirmations",
            ].map((text) => (
              <span key={text}>
                <ShieldCheck size={17} />
                {text}
              </span>
            ))}
          </div>
        </div>
        <footer>
          <span className="status-dot" /> Local first · no public registration
        </footer>
      </section>
      <section className="access-main">
        <div className="access-card">
          <span className="access-icon">
            <LockKeyhole size={26} />
          </span>
          <span className="eyebrow">PRIVATE WORKSPACE</span>
          <h2>
            {enroll
              ? "Protect your account"
              : setup
                ? "Claim the first owner"
                : creating
                  ? "Accept your invitation"
                  : "Welcome back"}
          </h2>
          <p className="muted">
            {enroll
              ? "Add this account to your authenticator, save the recovery codes privately, then verify your first code."
              : setup
                ? "Use the one-use token in your private .ops/bootstrap-token file. Setup does not create or modify any church users."
                : creating
                  ? "Use the invitation provided privately by an existing dashboard owner."
                  : "Sign in with your dashboard credentials and a current authenticator or unused recovery code."}
          </p>
          <form onSubmit={submit}>
            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}
            {enroll ? (
              <>
                <div className="enrollment">
                  <img
                    src={enroll.qr}
                    width="190"
                    height="190"
                    alt="Authenticator enrollment QR code"
                  />
                  <div>
                    <label>Manual authenticator key</label>
                    <code className="secret-code">{enroll.secret}</code>
                    <p className="muted small">
                      Never share your QR code or recovery codes.
                    </p>
                  </div>
                </div>
                <label>One-use recovery codes</label>
                <div className="recovery-codes">
                  {enroll.recovery.map((code) => (
                    <code key={code}>{code}</code>
                  ))}
                </div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={saved}
                    required
                    onChange={(e) => setSaved(e.target.checked)}
                  />{" "}
                  I saved these codes in a private password manager.
                </label>
                <label htmlFor="factor">Current authenticator code</label>
                <input
                  id="factor"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  value={form.code}
                  onChange={field("code")}
                  required
                  autoFocus
                />
              </>
            ) : (
              <>
                {creating && (
                  <>
                    <label htmlFor="setup-token">
                      {setup ? "Private setup token" : "Invitation token"}
                    </label>
                    <input
                      id="setup-token"
                      type="password"
                      autoComplete="off"
                      value={form.token}
                      onChange={field("token")}
                      required
                    />
                    <label htmlFor="name">Your name</label>
                    <input
                      id="name"
                      value={form.name}
                      onChange={field("name")}
                      required
                      minLength={2}
                      maxLength={100}
                      autoComplete="name"
                    />
                  </>
                )}
                <label htmlFor="email">Email address</label>
                <input
                  id="email"
                  type="email"
                  value={form.email}
                  onChange={field("email")}
                  autoComplete="username"
                  required
                />
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  type="password"
                  value={form.password}
                  onChange={field("password")}
                  required
                  minLength={creating ? 16 : 1}
                  maxLength={128}
                  autoComplete={creating ? "new-password" : "current-password"}
                />
                {creating ? (
                  <small className="muted">
                    Use at least 16 characters. A password manager is
                    recommended.
                  </small>
                ) : (
                  <>
                    <label htmlFor="factor">
                      Authenticator or recovery code
                    </label>
                    <input
                      id="factor"
                      value={form.code}
                      onChange={field("code")}
                      autoComplete="one-time-code"
                      required
                    />
                  </>
                )}
              </>
            )}
            <button
              className="button primary wide"
              disabled={busy || (!!enroll && !saved)}
              type="submit"
            >
              {busy
                ? "Verifying…"
                : enroll
                  ? "Verify and enter workspace"
                  : creating
                    ? "Continue to authenticator setup"
                    : "Sign in securely"}
              {enroll ? <Check size={17} /> : <ArrowRight size={17} />}
            </button>
          </form>
          {!setup && !enroll && (
            <button
              className="text-button"
              onClick={() => {
                setCreating(!creating);
                setError("");
              }}
            >
              {creating
                ? "Already activated? Sign in"
                : "Have an administrator invitation?"}
            </button>
          )}
          <div className="access-footnote">
            <ShieldCheck size={15} /> Credentials stay on the server. There is
            no ordinary user registration here.
          </div>
        </div>
      </section>
    </main>
  );
}
