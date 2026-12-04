"use client";
import { useState } from "react";
import { KeyRound, ShieldCheck, Mail, CheckCheck } from "lucide-react";
import type { Action } from "../server/actions";
import type { ApplicationRegistration } from "../server/application-superusers";
type Approval = {
  approvalId: string;
  expiresAt: number;
  approvalEmail: string;
  message: string;
};
type Result = {
  profileId: string;
  churchId: string;
  branchId: string;
  role: string;
  environment: string;
  message: string;
};
export default function ApplicationSuperuser({
  environment,
  environments,
  busy,
  onSwitch,
  onConfirm,
}: {
  environment: "staging" | "live";
  environments: string[];
  busy: boolean;
  onSwitch: (environment: "staging" | "live") => void;
  onConfirm: (
    action: Action,
    payload: unknown,
    done: (result: unknown) => void,
  ) => Promise<void>;
}) {
  const [email, setEmail] = useState(""),
    [firstName, setFirstName] = useState(""),
    [lastName, setLastName] = useState(""),
    [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState(""),
    [phone, setPhone] = useState(""),
    [churchMode, setChurchMode] = useState<"existing" | "new">("existing"),
    [churchId, setChurchId] = useState(""),
    [churchName, setChurchName] = useState(""),
    [approval, setApproval] = useState<Approval | null>(null),
    [registration, setRegistration] = useState<ApplicationRegistration | null>(
      null,
    ),
    [code, setCode] = useState(""),
    [result, setResult] = useState<Result | null>(null);
  const expired = !!approval && approval.expiresAt <= Date.now();
  function restart() {
    setApproval(null);
    setRegistration(null);
    setPassword("");
    setRepeat("");
    setCode("");
    setResult(null);
  }
  return (
    <div className="two-columns">
      <section className="card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">APPLICATION ACCESS</span>
            <h2>Create application superuser</h2>
            <p>
              Create a BelivrHQ login and its super_admin profile in one
              selected environment.
            </p>
          </div>
          <KeyRound size={24} />
        </div>
        <label htmlFor="application-environment">Registration database</label>
        <select
          id="application-environment"
          value={environment}
          disabled={busy}
          onChange={(e) => onSwitch(e.target.value as "staging" | "live")}
        >
          {environments.map((value) => (
            <option value={value} key={value}>
              {value === "live" ? "Live" : "Staging"}
            </option>
          ))}
        </select>
        {result ? (
          <div className="notice success" role="status">
            <CheckCheck size={22} />
            <div>
              <strong>
                Application superuser created in {result.environment}.
              </strong>
              <p>{result.message}</p>
              <p>
                Profile: <code>{result.profileId}</code>
              </p>
              <button className="button" onClick={restart}>
                Register another superuser
              </button>
            </div>
          </div>
        ) : approval && registration ? (
          <>
            <div className="notice warning" role="status">
              <Mail size={22} />
              <div>
                <strong>Contact the administrator for your code.</strong>
                <p>{approval.message}</p>
                <p>
                  Expires {new Date(approval.expiresAt).toLocaleTimeString()}.
                  The code is one-use and bound to {registration.email},{" "}
                  {environment}, these exact details and this owner session.
                </p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onConfirm(
                  "application-superuser-complete",
                  { approvalId: approval.approvalId, code, registration },
                  (data) => {
                    setResult(data as Result);
                    setApproval(null);
                    setRegistration(null);
                    setCode("");
                  },
                );
              }}
            >
              <label htmlFor="application-approval-code">
                Administrator approval code
              </label>
              <input
                id="application-approval-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{10}"
                minLength={10}
                maxLength={10}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
              <p className="muted">
                No application account exists until this code is verified. Five
                incorrect attempts lock the request.{" "}
                {environment === "live" &&
                  "Live edits must also be temporarily unlocked before completion."}
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={restart}
                >
                  Discard request and start again
                </button>
                <button
                  className="button primary"
                  disabled={busy || expired || code.length !== 10}
                >
                  Review and complete registration
                </button>
              </div>
              {expired && (
                <p role="alert">
                  This code has expired. Start again to request a new code.
                </p>
              )}
            </form>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (password !== repeat) return;
              const details: ApplicationRegistration = {
                email,
                firstName,
                lastName,
                password,
                phone,
                churchMode,
                ...(churchMode === "existing" ? { churchId } : { churchName }),
              };
              void onConfirm(
                "application-superuser-request",
                details,
                (data) => {
                  setRegistration(details);
                  setApproval(data as Approval);
                  setPassword("");
                  setRepeat("");
                },
              );
            }}
          >
            <label htmlFor="application-first-name">First name</label>
            <input
              id="application-first-name"
              required
              maxLength={80}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
            <label htmlFor="application-last-name">Last name</label>
            <input
              id="application-last-name"
              required
              maxLength={80}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
            <label htmlFor="application-email">Application login email</label>
            <input
              id="application-email"
              type="email"
              required
              maxLength={254}
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <label htmlFor="application-password">Application password</label>
            <input
              id="application-password"
              type="password"
              required
              minLength={16}
              maxLength={128}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <label htmlFor="application-password-repeat">
              Repeat application password
            </label>
            <input
              id="application-password-repeat"
              type="password"
              required
              minLength={16}
              maxLength={128}
              autoComplete="new-password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
            <p className="muted">
              At least 16 characters, including uppercase, lowercase, a number
              and a symbol.
            </p>
            {repeat && password !== repeat && (
              <p role="alert">Passwords must match.</p>
            )}
            <label htmlFor="application-phone">Phone (optional)</label>
            <input
              id="application-phone"
              maxLength={40}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <label htmlFor="application-church-mode">Church assignment</label>
            <select
              id="application-church-mode"
              value={churchMode}
              onChange={(e) =>
                setChurchMode(e.target.value as "existing" | "new")
              }
            >
              <option value="existing">Existing church</option>
              <option value="new">Create a new church</option>
            </select>
            {churchMode === "existing" ? (
              <>
                <label htmlFor="application-church-id">
                  Existing church UUID
                </label>
                <input
                  id="application-church-id"
                  required
                  pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                  value={churchId}
                  onChange={(e) => setChurchId(e.target.value)}
                />
              </>
            ) : (
              <>
                <label htmlFor="application-church-name">New church name</label>
                <input
                  id="application-church-name"
                  required
                  maxLength={160}
                  value={churchName}
                  onChange={(e) => setChurchName(e.target.value)}
                />
                <p className="muted">
                  A new church receives an unpaid Essentials/monthly record.
                  This does not grant a paid subscription.
                </p>
              </>
            )}
            <div className="modal-actions">
              <button
                className="button primary"
                disabled={busy || password !== repeat}
              >
                Review and send approval code
              </button>
            </div>
          </form>
        )}
      </section>
      <section className="card">
        <div className="card-heading">
          <div>
            <h2>Administrator approval required</h2>
            <p>A separate flow from dashboard invitations</p>
          </div>
          <ShieldCheck size={23} />
        </div>
        <p>
          The code is sent only to <strong>belivrhq@gmail.com</strong>. Contact
          that administrator and ask for the code after they verify the
          applicant and selected database.
        </p>
        <p>
          The first step does not create a Supabase Auth user, application
          profile, church or subscription. Form values remain in this browser
          tab until completion; the server retains only hashed approval metadata
          and audit events.
        </p>
        <p>
          Both steps require an active dashboard owner, fresh MFA and typed
          confirmation. Live creation additionally requires the five-minute live
          unlock.
        </p>
        <p>
          Changing databases, signing out or leaving this screen discards the
          form. A code cannot promote an existing account, change another
          account&apos;s password, or create a user in the other database.
        </p>
        <p>
          If registration reports an uncertain outcome, stop and ask the
          administrator to review Auth and application records before retrying.
        </p>
      </section>
    </div>
  );
}
