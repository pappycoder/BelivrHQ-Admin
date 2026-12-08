import type { AdminConfig, Environment } from "./config";
export type InvitationDelivery = "accepted" | "unavailable" | "unconfirmed";
export type AdminInvitationMailer = (input: {
  id: string;
  email: string;
  url: string;
  role: string;
  environments: Environment[];
}) => Promise<InvitationDelivery>;
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
export function adminInvitationMailer(
  config: AdminConfig,
  transport: typeof fetch = fetch,
): AdminInvitationMailer {
  return async (input) => {
    const { mailKey, mailFrom } = config.application;
    if (
      !mailKey ||
      !mailFrom ||
      /[\r\n]/.test(mailFrom) ||
      !mailFrom.includes("@")
    )
      return "unavailable";
    const link = new URL(input.url);
    if (
      link.origin !== config.origin ||
      link.pathname !== "/" ||
      !link.hash.startsWith("#invite=")
    )
      return "unavailable";
    try {
      const response = await transport("https://api.resend.com/emails", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${mailKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `belivrhq-admin-invitation/${input.id}`,
        },
        body: JSON.stringify({
          from: mailFrom,
          to: [input.email],
          subject: "Your BelivrHQ administrator invitation",
          text: [
            "You have been invited to BelivrHQ Admin.",
            `Role: ${input.role}`,
            `Database access: ${input.environments.join(", ")}`,
            "Set your password and configure your authenticator using this private, single-use link:",
            input.url,
            "This invitation expires in 30 minutes and works only with this email address. Keep the link private. If you were not expecting it, ignore this email.",
          ].join("\n\n"),
          html: `<!doctype html><html><head><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>@font-face{font-family:Inter;src:url(https://www.belivrhq.com/fonts/brand/inter-variable.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"Inter Tight";src:url(https://www.belivrhq.com/fonts/brand/inter-tight-variable.woff2) format("woff2");font-weight:100 900}h1{font-family:"Inter Tight",Inter,Arial,sans-serif}@media(prefers-color-scheme:dark){body,.canvas{background:#0b0b0b!important;color:#f4f4f5!important}.card{background:#151515!important;border-color:#2c2c2c!important}.muted{color:#b5b5bd!important}a.link{color:#a1e3d8!important}}</style></head><body style="margin:0;background:#f8faf9;color:#151515;font-family:Inter,Arial,sans-serif"><table role="presentation" class="canvas" width="100%" cellspacing="0" cellpadding="24"><tr><td align="center"><table role="presentation" class="card" width="100%" cellspacing="0" cellpadding="28" style="max-width:560px;background:#fff;border:1px solid #dce3e1;border-radius:16px"><tr><td><p style="font-size:24px;font-weight:700;margin-top:0">BelivrHQ</p><h1 style="font-size:24px">Your administrator invitation</h1><p>You have been invited to BelivrHQ Admin.</p><p class="muted" style="color:#52615e">Role: ${escape(input.role)}<br>Database access: ${escape(input.environments.join(", "))}</p><p>Choose your password and set up your authenticator.</p><p style="margin:28px 0"><a href="${escape(input.url)}" style="display:inline-block;background:#a1e3d8;color:#102b28;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:700">Accept invitation</a></p><p class="muted" style="font-size:14px;color:#52615e">This private link expires in 30 minutes, works once and is bound to ${escape(input.email)}. If you were not expecting this invitation, ignore this email.</p><p style="font-size:12px;overflow-wrap:anywhere">Button not working? <a class="link" href="${escape(input.url)}" style="color:#06494a">Open your invitation</a>.</p></td></tr></table></td></tr></table></body></html>`,
        }),
      });
      const body = await response.json();
      return response.ok && typeof body.id === "string" && body.id.length > 0
        ? "accepted"
        : "unconfirmed";
    } catch {
      return "unconfirmed";
    }
  };
}
