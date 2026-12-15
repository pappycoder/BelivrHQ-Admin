import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const columns = [
  {
    name: "id",
    type: "uuid",
    nullable: false,
    defaultValue: "Database default",
    generated: false,
    primary: true,
    secret: false,
  },
  {
    name: "name",
    type: "text",
    nullable: false,
    defaultValue: null,
    generated: false,
    primary: false,
    secret: false,
  },
  {
    name: "amount",
    type: "numeric",
    nullable: true,
    defaultValue: "Database default",
    generated: false,
    primary: false,
    secret: false,
  },
  {
    name: "created_at",
    type: "timestamp with time zone",
    nullable: false,
    defaultValue: "Database default",
    generated: false,
    primary: false,
    secret: false,
  },
];
const table = {
  id: "public.members",
  schema: "public",
  name: "members",
  estimatedRows: 1248,
  bytes: 2621440,
  indexBytes: 524288,
  deadRows: 12,
  lastAnalyze: "2026-12-04T00:00:00Z",
  columns,
  mode: "editable",
  reason: "Synthetic business-record fixture",
  rls: true,
  scans: 12,
  indexScans: 230,
};
const rows = [
  {
    id: "b1111111-1111-4111-8111-111111111111",
    name: "Alice Fixture",
    amount: "12.5",
    created_at: "2026-12-04T00:00:00Z",
  },
  {
    id: "c1111111-1111-4111-8111-111111111111",
    name: "Ben Fixture",
    amount: "42",
    created_at: "2026-12-04T00:00:00Z",
  },
];
async function fixtures(page: Page) {
  await page.route("**/api/admin/overview", async (route) => {
    const environment =
      route.request().headers()["x-admin-environment"] || "staging";
    await route.fulfill({
      json: {
        success: true,
        data: {
          at: "2026-12-04T12:00:00Z",
          environment,
          project:
            environment === "live"
              ? "wghdeciprsbeinglusbj"
              : "knmlbctuukwsrxdwndst",
          databaseBytes: 21556371,
          tableCount: 3,
          estimatedRows: environment === "live" ? 4567 : 1248,
          indexBytes: 524288,
          deadRows: 12,
          connections: 4,
          cacheHitPercent: 99.8,
          commits: 52343,
          rollbacks: 4,
          rollbackPercent: 0.1,
          deadlocks: 0,
          tempBytes: 0,
          statsResetAt: "2026-12-01T00:00:00Z",
          storage: { files: 10, bytes: 22180450 },
          activity: [{ state: "idle", count: 3 }],
          tables: [
            table,
            {
              ...table,
              id: "public.churches",
              name: "churches",
              bytes: 420000,
              estimatedRows: 32,
            },
            {
              ...table,
              id: "auth.users",
              schema: "auth",
              name: "users",
              mode: "metadata",
              bytes: 210000,
              estimatedRows: 64,
            },
          ],
          observations: [
            { at: "2026-12-04T11:00:00Z", commits: 32000 },
            { at: "2026-12-04T11:15:00Z", commits: 38000 },
            { at: "2026-12-04T11:30:00Z", commits: 39000 },
            { at: "2026-12-04T11:45:00Z", commits: 48000 },
            { at: "2026-12-04T12:00:00Z", commits: 52343 },
          ],
          limitations: [
            "Synthetic browser fixture; row counts illustrate planner estimates.",
          ],
        },
      },
    });
  });
  await page.route("**/api/admin/catalog", (route) =>
    route.fulfill({ json: { success: true, data: [table] } }),
  );
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action === "application-superuser-request") {
      await route.fulfill({
        json: {
          success: true,
          data: {
            environment: "staging",
            result: {
              approvalId: "a2222222-2222-4222-8222-222222222222",
              expiresAt: Date.now() + 600000,
              approvalEmail: "belivrhq@gmail.com",
              message:
                "A registration approval code has been sent to the administrator email (belivrhq@gmail.com). Contact the administrator for the code to complete registration. No application account has been created yet.",
            },
          },
        },
      });
    } else if (input.action === "application-superuser-complete") {
      await route.fulfill(
        input.payload.code !== "0123456789"
          ? {
              status: 400,
              json: {
                success: false,
                error: { message: "The approval code is incorrect." },
              },
            }
          : {
              json: {
                success: true,
                data: {
                  environment: "staging",
                  result: {
                    profileId: "a3333333-3333-4333-8333-333333333333",
                    churchId: "a4444444-4444-4444-8444-444444444444",
                    branchId: "a5555555-5555-4555-8555-555555555555",
                    role: "super_admin",
                    environment: "staging",
                    message:
                      "Sign in to BelivrHQ and configure authenticator security.",
                  },
                },
              },
            },
      );
    } else if (input.action === "export") {
      await route.fulfill({
        json: {
          success: true,
          data: {
            environment: "staging",
            result: {
              kind: "records",
              rows: rows.map((values) => ({ values })),
              limit: 10000,
              hasMore: false,
              at: "2026-12-04T12:00:00Z",
            },
          },
        },
      });
    } else if (["read", "create", "update", "delete"].includes(input.action)) {
      await route.fulfill({
        json: {
          success: true,
          data: {
            environment: route.request().headers()["x-admin-environment"],
            result:
              input.action === "read"
                ? {
                    table,
                    columns: columns.map((c) => c.name),
                    rows: rows.map((values, i) => ({
                      values,
                      key: { id: values.id },
                      version: String(20 + i),
                    })),
                    hasMore: false,
                    totalRows: rows.length,
                    matchedRows: rows.length,
                    limit: 25,
                    at: "2026-12-04T12:00:00Z",
                  }
                : { changed: 2 },
          },
        },
      });
    } else await route.continue();
  });
}
async function login(page: Page) {
  await fixtures(page);
  await page.goto("/");
  await page.getByLabel("Email address").fill("owner@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Synthetic browser password 2026!");
  await page
    .getByLabel("Authenticator or recovery code", { exact: true })
    .fill(
      "browser-recovery-" +
        createHash("sha256")
          .update(test.info().title)
          .digest("hex")
          .slice(0, 20),
    );
  await page.getByRole("button", { name: "Sign in securely" }).click();
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible();
}
async function approve(page: Page) {
  const dialog = page.getByRole("dialog", {
    name: "Confirm administrative action",
  });
  await expect(dialog).toBeVisible();
  const phrase = await dialog
    .locator(".confirmation-phrase code")
    .textContent();
  await expect(
    dialog.getByRole("button", { name: "Confirm action" }),
  ).toBeDisabled();
  await dialog.getByLabel("Confirmation text", { exact: true }).fill(phrase!);
  await dialog.getByRole("button", { name: "Confirm action" }).click();
  await expect(dialog).not.toBeVisible();
}
test("secure sign-in and responsive overview expose real controls without client credentials", async ({
  page,
}) => {
  await login(page);
  await expect(page.getByText("20.6 MB", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Synthetic browser fixture", { exact: false }),
  ).toBeVisible();
  const response = await page.request.get("/api/admin/session");
  expect(response.headers()["cache-control"]).toContain("no-store");
  const body = await response.json();
  expect(JSON.stringify(body)).not.toMatch(/secret|password|recovery/);
  const csp = (await page.request.get("/")).headers()[
    "content-security-policy"
  ];
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("'unsafe-inline'; script");
  fs.mkdirSync(path.resolve(".ops/ui-preview"), { recursive: true });
  await page.screenshot({
    path: ".ops/ui-preview/overview-desktop.png",
    fullPage: true,
  });
});
test("switching database requires typed confirmation and clears the displayed scope", async ({
  page,
}) => {
  await login(page);
  await page.getByLabel("Database environment").selectOption("live");
  await expect(page.getByRole("dialog")).toContainText(
    "SWITCH DATABASE TO LIVE",
  );
  await approve(page);
  await expect(
    page.getByText("Live records are locked for editing", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("4,567", { exact: true })).toBeVisible();
});
test("records require confirmation, allow multiselect and version-bound bulk editing", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("button", { name: "Database explorer", exact: true })
    .click();
  await page.getByRole("button", { name: "Load records", exact: true }).click();
  await approve(page);
  await expect(page.getByText("Alice Fixture", { exact: true })).toBeVisible();
  await page.getByLabel("Select record 1", { exact: true }).check();
  await page.getByLabel("Select record 2", { exact: true }).check();
  await page
    .getByRole("button", { name: "Update selected", exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: "Update 2 selected records",
  });
  await editor.getByRole("checkbox", { name: "name", exact: true }).check();
  await editor
    .getByRole("textbox", { name: "name", exact: true })
    .fill("Updated fixture");
  await editor.getByRole("button", { name: "Review update" }).click();
  await expect(
    page.getByRole("dialog", { name: "Confirm administrative action" }),
  ).toContainText("UPDATE STAGING public.members");
  await approve(page);
  await expect(
    page.getByText("Choose your filters, then confirm Load records."),
  ).toBeVisible();
});
test("administrator invitation remains private, owner controlled and dashboard only", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("button", { name: "Administrators", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Invite administrator", exact: true })
    .click();
  await page
    .getByLabel("Recipient email")
    .fill("synthetic-invite@example.test");
  await page.getByRole("button", { name: "Review invitation" }).click();
  await expect(
    page.getByRole("dialog", { name: "Confirm administrative action" }),
  ).toContainText("INVITE CONTROL synthetic-invite@example.test [STAGING]");
  await approve(page);
  await expect(
    page.getByRole("dialog", { name: "Private administrator invitation" }),
  ).toBeVisible();
  await expect(page.getByLabel("Invitation link")).toHaveValue(/#invite=/);
  await expect(
    page.getByRole("dialog", { name: "Private administrator invitation" }),
  ).toContainText("Email delivery is unavailable. You can still copy");
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => {} },
    }),
  );
  const invitation = page.getByRole("dialog", {
    name: "Private administrator invitation",
  });
  await invitation
    .getByRole("button", { name: "Copy private invitation", exact: true })
    .click();
  await expect(
    invitation.getByRole("button", { name: "Copied", exact: true }),
  ).toBeVisible();
  await expect(invitation.getByRole("status")).toContainText(
    "Private invitation copied.",
  );
});
test("cross-site requests are refused even with a valid owner session", async ({
  page,
}) => {
  await login(page);
  const result = await page.request.post("/api/admin/confirmations", {
    headers: {
      Origin: "https://attacker.example",
      "X-Admin-Request": "1",
      "X-Admin-Environment": "staging",
    },
    data: { action: "read", payload: { table: "public.members" } },
  });
  expect(result.status()).toBe(403);
});
test("mobile navigation remains usable and the transfer destination cannot become live", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page
    .getByRole("button", { name: "Database transfers", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Refresh staging from live" }),
  ).toBeVisible();
  await expect(
    page.getByText("knmlbctuukwsrxdwndst", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review and queue staging refresh" }),
  ).toBeDisabled();
  await page.screenshot({
    path: ".ops/ui-preview/transfers-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("encrypted owner recovery backups download only after confirmation", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button", { name: "My account", exact: true }).click();
  await page
    .getByRole("button", { name: "Encrypted control backup", exact: true })
    .click();
  const download = page.waitForEvent("download");
  await approve(page);
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.enc$/);
  const bytes = fs.readFileSync((await file.path())!);
  expect(bytes.subarray(0, 8).toString()).toBe("BLVRAD01");
  expect(bytes.includes(Buffer.from("Synthetic browser password"))).toBe(false);
});

test("confirmed XLSX and PDF downloads include the existing brand", async ({
  page,
}) => {
  await login(page);
  for (const format of ["XLSX", "PDF"]) {
    await page.getByRole("button", { name: format, exact: true }).click();
    const pending = page.waitForEvent("download");
    await approve(page);
    const file = await pending;
    const bytes = fs.readFileSync((await file.path())!);
    expect(file.suggestedFilename()).toContain("staging");
    if (format === "PDF") {
      expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      expect(bytes.length).toBeGreaterThan(10000);
    } else {
      const { default: ExcelJS } = await import("exceljs");
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(bytes as never);
      expect(book.creator).toBe("BelivrHQ Admin");
      expect(book.getWorksheet("Records")!.getCell("B2").text).toBe(
        "Alice Fixture",
      );
      expect(book.getWorksheet("Export metadata")!.getImages().length).toBe(1);
    }
  }
});

test("application superuser registration waits for the administrator email code before completion", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("button", { name: "Application superusers", exact: true })
    .click();
  await page
    .getByLabel("First name", { exact: true })
    .fill("ApprovalApplicant");
  await page.getByLabel("Last name", { exact: true }).fill("Fixture");
  await page
    .getByLabel("Application login email", { exact: true })
    .fill("applicant@example.test");
  await expect(
    page.getByLabel("Application password", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Church assignment", { exact: true })
    .selectOption("new");
  await page
    .getByLabel("New church name", { exact: true })
    .fill("Fixture church");
  await page
    .getByRole("button", { name: "Review and send approval code", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toContainText(
    "Unique fixture password",
  );
  await approve(page);
  await expect(
    page.getByText("Contact the administrator for your code.", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Administrator approval code", { exact: true })
    .fill("1111111111");
  await page
    .getByRole("button", {
      name: "Review and complete registration",
      exact: true,
    })
    .click();
  await expect(page.getByRole("dialog")).not.toContainText("1111111111");
  await approve(page);
  await expect(
    page.getByRole("alert").filter({ hasText: "The approval code is" }),
  ).toContainText("incorrect");
  await page
    .getByLabel("Administrator approval code", { exact: true })
    .fill("0123456789");
  await page
    .getByRole("button", {
      name: "Review and complete registration",
      exact: true,
    })
    .click();
  await approve(page);
  await expect(
    page.getByText("Application superuser created in staging.", {
      exact: true,
    }),
  ).toBeVisible();
});
test("application superuser form explicitly switches databases and discards old registration details", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("button", { name: "Application superusers", exact: true })
    .click();
  await page
    .getByLabel("Application login email", { exact: true })
    .fill("discard@example.test");
  await page
    .getByLabel("Registration database", { exact: true })
    .selectOption("live");
  await approve(page);
  await expect(
    page.getByLabel("Registration database", { exact: true }),
  ).toHaveValue("live");
  await expect(
    page.getByLabel("Application login email", { exact: true }),
  ).toHaveValue("");
});

test("application approval expires automatically without further form edits", async ({
  page,
}) => {
  await page.clock.install();
  await login(page);
  await page
    .getByRole("button", { name: "Application superusers", exact: true })
    .click();
  for (const [label, value] of [
    ["First name", "ExpiryApplicant"],
    ["Last name", "Fixture"],
    ["Application login email", "expiry@example.test"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await page
    .getByLabel("Church assignment", { exact: true })
    .selectOption("new");
  await page
    .getByLabel("New church name", { exact: true })
    .fill("Expiry fixture church");
  await page
    .getByRole("button", { name: "Review and send approval code", exact: true })
    .click();
  await approve(page);
  await page
    .getByLabel("Administrator approval code", { exact: true })
    .fill("0123456789");
  const complete = page.getByRole("button", {
    name: "Review and complete registration",
    exact: true,
  });
  await expect(complete).toBeEnabled();
  await page.clock.fastForward(600001);
  await expect(
    page.getByRole("alert").filter({ hasText: "This code has expired" }),
  ).toBeVisible();
  await expect(complete).toBeDisabled();
});

test("general Refresh reloads confirmed records and exact counts instead of planner estimates", async ({
  page,
}) => {
  await login(page);
  await page.route("**/api/admin/catalog", (route) =>
    route.fulfill({
      json: { success: true, data: [{ ...table, estimatedRows: 0 }] },
    }),
  );
  let reads = 0;
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "read") return route.fallback();
    expect(input.payload.table).toBe("public.members");
    expect(input.payload.page).toBe(0);
    reads++;
    await route.fulfill({
      json: {
        success: true,
        data: {
          environment: "staging",
          result: {
            table: { ...table, estimatedRows: 0 },
            columns: columns.map((c) => c.name),
            rows: rows.slice(0, reads === 1 ? 1 : 2).map((values, i) => ({
              values,
              key: { id: values.id },
              version: String(20 + i),
            })),
            totalRows: reads === 1 ? 1 : 3,
            matchedRows: reads === 1 ? 1 : 3,
            hasMore: reads > 1,
            limit: 2,
            at: new Date().toISOString(),
          },
        },
      },
    });
  });
  await page
    .getByRole("button", { name: "Database explorer", exact: true })
    .click();
  await expect(page.locator(".table-summary")).toContainText(
    "0 estimated rows",
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Confirm administrative action" }),
  ).toBeVisible();
  expect(reads).toBe(0);
  await approve(page);
  await expect(page.locator(".table-summary")).toContainText(
    "1 rows · exact count",
  );
  await expect(page.getByText("Alice Fixture", { exact: true })).toBeVisible();
  await page.getByLabel("Select record 1", { exact: true }).check();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await approve(page);
  await expect(page.locator(".table-summary")).toContainText(
    "3 rows · exact count",
  );
  await expect(page.getByText("Ben Fixture", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Select record 1", { exact: true }),
  ).not.toBeChecked();
  await expect(page.locator(".pagination")).toContainText("3 matching records");
});

test("copy confirmation shows a check and a visible toast inside the active modal", async ({
  page,
}) => {
  await login(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as unknown as { copied: string }).copied = value;
        },
      },
    }),
  );
  await page
    .getByRole("button", { name: "Database explorer", exact: true })
    .click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Confirm administrative action",
  });
  const phrase = await dialog
    .locator(".confirmation-phrase code")
    .textContent();
  for (const width of [390, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await dialog
        .getByRole("button", { name: "Copy confirmation text", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Copied", exact: true }),
      ).toBeVisible();
      const toast = dialog
        .getByRole("status")
        .filter({ hasText: "Confirmation text copied." });
      await expect(toast).toBeVisible();
      expect(
        await page.evaluate(
          () => (window as unknown as { copied: string }).copied,
        ),
      ).toBe(phrase);
      const hit = await toast.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        );
      });
      expect(hit).toBe(true);
      await expect(
        dialog.getByRole("button", {
          name: "Copy confirmation text",
          exact: true,
        }),
      ).toBeVisible({ timeout: 4000 });
    }
});

test("failed clipboard writes show an actionable error without a copied check", async ({
  page,
}) => {
  await login(page);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    }),
  );
  await page
    .getByRole("button", { name: "Database explorer", exact: true })
    .click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Confirm administrative action",
  });
  await dialog
    .getByRole("button", { name: "Copy confirmation text", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Clipboard unavailable; type the confirmation text.",
  );
  await expect(
    dialog.getByRole("button", { name: "Copied", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Copy confirmation text", exact: true }),
  ).toBeEnabled();
});

test("acquisition reports require confirmation, refresh dates and isolate environments on mobile", async ({
  page,
}) => {
  test.setTimeout(90000);
  await login(page);
  let reads = 0;
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "acquisition-read") return route.fallback();
    reads++;
    const environment =
      route.request().headers()["x-admin-environment"] || "staging";
    return route.fulfill({
      json: {
        success: true,
        data: {
          environment,
          result: {
            cohorts: [
              {
                source: "google",
                campaign: `${environment}-cohort`,
                referral_source: "search",
                registrations: 3,
                verified_paid_churches: 1,
                activated_within_30_days: 1,
                mature_cohort: 3,
                activation_percent: "33.3",
              },
            ],
            observations: [],
          },
        },
      },
    });
  });
  await page.getByRole("button", { name: "Acquisition", exact: true }).click();
  expect(reads).toBe(0);
  await page
    .getByRole("button", { name: "Load acquisition report", exact: true })
    .click();
  expect(reads).toBe(0);
  await approve(page);
  await expect(page.getByText("staging-cohort", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.getByLabel("From", { exact: true }).fill("2026-12-01");
  await expect(page.getByText("staging-cohort", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await approve(page);
  await expect(page.getByText("staging-cohort", { exact: true })).toBeVisible();
  expect(reads).toBe(2);
  await page.getByLabel("Database environment").selectOption("live");
  await approve(page);
  await expect(page.getByText("staging-cohort", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Acquisition", exact: true }).click();
  await page
    .getByRole("button", { name: "Load acquisition report", exact: true })
    .click();
  await approve(page);
  await expect(page.getByText("live-cohort", { exact: true })).toBeVisible();
});

test("overview Refresh obtains exact table counts and exports each table through confirmation", async ({
  page,
}) => {
  await login(page);
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "overview-refresh" && input.action !== "export")
      return route.fallback();
    if (input.action === "export") {
      expect(input.payload.kind).toBe("records");
      expect(input.payload.query.table).toBe("public.churches");
      return route.fulfill({
        json: {
          success: true,
          data: {
            environment: "staging",
            result: {
              kind: "records",
              rows: [{ values: { name: "Export fixture" } }],
              limit: 10000,
            },
          },
        },
      });
    }
    return route.fulfill({
      json: {
        success: true,
        data: {
          environment: "staging",
          result: {
            at: new Date().toISOString(),
            environment: "staging",
            project: "knmlbctuukwsrxdwndst",
            databaseBytes: 21556371,
            tableCount: 1,
            estimatedRows: 0,
            exactRows: 1,
            countKind: "exact",
            indexBytes: 1,
            deadRows: 0,
            connections: 1,
            cacheHitPercent: 100,
            commits: 1,
            rollbacks: 0,
            rollbackPercent: 0,
            deadlocks: 0,
            tempBytes: 0,
            statsResetAt: null,
            storage: { files: 0, bytes: 0 },
            activity: [],
            tables: [
              {
                ...table,
                id: "public.churches",
                name: "churches",
                estimatedRows: 0,
                exactRows: 1,
              },
            ],
            limitations: ["Exact counts at snapshot"],
          },
        },
      },
    });
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await approve(page);
  await expect(page.getByText("Exact records", { exact: true })).toBeVisible();
  const grid = page
    .locator(".grid-wrap")
    .filter({ hasText: "Database tables" });
  await expect(
    grid.getByRole("cell", { name: "Exact", exact: true }),
  ).toBeVisible();
  await grid
    .getByRole("button", { name: "Export public.churches records as XLSX" })
    .click();
  const download = page.waitForEvent("download");
  await approve(page);
  expect((await download).suggestedFilename()).toContain(".xlsx");
});

test("recovery backup flow is confirmed and downloads a verified ZIP on mobile dark theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  const id = "d1111111-1111-4111-8111-111111111111";
  const zip = Buffer.from("PK\x03\x04synthetic encrypted browser fixture");
  const sha256 = createHash("sha256").update(zip).digest("hex");
  let completed = false;
  await page.route("**/api/admin/backups", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          workerOnline: true,
          rows: completed
            ? [
                {
                  id,
                  status: "succeeded",
                  createdAt: new Date().toISOString(),
                  phase: "Verified encrypted ZIP ready.",
                  bytes: zip.length,
                  sha256,
                  downloadable: true,
                },
              ]
            : [],
        },
      },
    }),
  );
  await page.route("**/api/admin/backups/download", (route) =>
    route.fulfill({
      json: { success: true, data: { index: 0, data: zip.toString("base64") } },
    }),
  );
  await page.route("**/api/admin/actions", (route) => {
    const input = route.request().postDataJSON();
    if (input.action === "backup-create") {
      completed = true;
      return route.fulfill({
        json: {
          success: true,
          data: { environment: "staging", result: { id, status: "queued" } },
        },
      });
    }
    if (input.action === "backup-download")
      return route.fulfill({
        json: {
          success: true,
          data: {
            environment: "staging",
            result: {
              id,
              expiresAt: Date.now() + 60000,
              signature: "synthetic",
              fileName: `belivrhq-staging-backup-${id}.zip`,
              sha256,
              bytes: zip.length,
              chunks: 1,
            },
          },
        },
      });
    return route.fallback();
  });
  await page
    .getByRole("button", { name: "Recovery backups", exact: true })
    .click();
  const create = page.getByRole("button", { name: "Create encrypted backup" });
  await expect(create).toBeDisabled();
  await page
    .getByLabel("I have stored the backup decryption key separately.", {
      exact: false,
    })
    .check();
  await page
    .getByLabel("Both projects remain on their existing Free plans.", {
      exact: false,
    })
    .check();
  await create.click();
  await approve(page);
  await expect(page.getByText("Verified encrypted ZIP ready.")).toBeVisible();
  await page.getByRole("button", { name: "Download ZIP", exact: true }).click();
  const download = page.waitForEvent("download");
  await approve(page);
  const result = await download;
  expect(result.suggestedFilename()).toBe(`belivrhq-staging-backup-${id}.zip`);
  expect(fs.readFileSync((await result.path())!)).toEqual(zip);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const evidence = path.join(process.cwd(), ".ops/ui-preview/admin-backups");
  fs.mkdirSync(evidence, { recursive: true, mode: 0o700 });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(evidence, "recovery-backups-dark-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Switch to light theme", exact: true })
    .click();
  await page.screenshot({
    path: path.join(evidence, "recovery-backups-light-desktop.png"),
    fullPage: true,
  });
});

test("administrator invite emails its recipient while keeping the same copy link", async ({
  page,
}) => {
  await login(page);
  const link = "http://127.0.0.1:3102/#invite=synthetic-emailed-invitation";
  await page.route("**/api/admin/actions", (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "invite") return route.fallback();
    expect(input.payload.email).toBe("recipient@example.test");
    return route.fulfill({
      json: {
        success: true,
        data: {
          environment: "staging",
          result: {
            url: link,
            email: "recipient@example.test",
            delivery: "accepted",
          },
        },
      },
    });
  });
  await page
    .getByRole("button", { name: "Administrators", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Invite administrator", exact: true })
    .click();
  await page.getByLabel("Recipient email").fill("recipient@example.test");
  await page.getByRole("button", { name: "Review invitation" }).click();
  await approve(page);
  const dialog = page.getByRole("dialog", {
    name: "Private administrator invitation",
  });
  await expect(dialog).toContainText(
    "Invitation email accepted for delivery to recipient@example.test",
  );
  await expect(dialog.getByLabel("Invitation link")).toHaveValue(link);
  await expect(
    dialog.getByRole("button", { name: "Copy private invitation" }),
  ).toBeVisible();
});

test("Glass row scope review supports keyboard and responsive themes without authorizing an action", async ({ page }, info) => {
  await login(page);
  await page.getByRole("button", { name: "Database explorer", exact: true }).click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Confirm administrative action" });
  const details = dialog.locator("details.glass-disclosure");
  const trigger = details.locator("summary");
  for (const width of [320, 1440]) for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    await expect(details).toHaveCSS("border-radius", "16px");
    await expect(trigger).toHaveCSS("list-style-type", "none");
    await trigger.focus();
    await trigger.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    await expect(details.locator("pre")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Confirm action", exact: true })).toBeDisabled();
    const modalBox = await dialog.boundingBox(), rowBox = await details.boundingBox();
    expect(modalBox!.x).toBeGreaterThanOrEqual(0);
    expect(modalBox!.x + modalBox!.width).toBeLessThanOrEqual(width);
    expect(rowBox!.x).toBeGreaterThanOrEqual(modalBox!.x);
    expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(modalBox!.x + modalBox!.width);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`glass-scope-${width}-${theme}.png`) });
    await trigger.press("Space");
    await expect(details).not.toHaveAttribute("open", "");
    await expect(details.locator("pre")).toHaveCount(1);
    await expect(details.locator("pre")).not.toBeVisible();
  }
});

test("account usage and dated billing history keep confirmed scope across mobile desktop and themes", async ({
  page,
}, info) => {
  await login(page);
  const id = "a1111111-1111-4111-8111-111111111111";
  let reads = 0,
    failRead = false;
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (!["account-usage-read", "account-history-read"].includes(input.action))
      return route.fallback();
    ++reads;
    if (failRead)
      return route.fulfill({
        status: 503,
        json: {
          success: false,
          error: { message: "Usage is temporarily unavailable. Try again." },
        },
      });
    const result =
      input.action === "account-usage-read"
        ? {
            accounts: [
              {
                church_id: id,
                church: "Grace Church",
                plan: "essentials",
                cycle: "monthly",
                access: "active",
                paid_until: "2027-01-14T00:00:00Z",
                members_used: "100",
                members_limit: "100",
                staff_used: "2",
                staff_limit: "2",
                storage_used: "50000000",
                storage_limit: "100000000",
                archived_at: null,
              },
            ],
            total: 1,
            page: 0,
            at: "2026-12-14T12:00:00Z",
          }
        : {
            account: {
              church_id: id,
              church: "Grace Church",
              plan: "essentials",
              cycle: "monthly",
              paid_until: "2027-01-14T00:00:00Z",
              automatic_renewal: false,
              renewal_state: "cancelled",
              trial_started_at: "2026-11-14T00:00:00Z",
              trial_ends_at: "2026-12-14T00:00:00Z",
              cancelled_at: "2026-12-10T12:00:00Z",
              verification_refund: "completed",
            },
            resources: [
              {
                resource: "members",
                feature: "Members",
                category: "People",
                kind: "records",
                used: "100",
                allowance: "100",
                accessible: true,
              },
              {
                resource: "email_sends",
                feature: "Email sends",
                category: "Communications",
                kind: "monthly",
                used: "0",
                allowance: "0",
                accessible: false,
                resets_at: "2027-01-14T00:00:00Z",
              },
              {
                resource: "storage",
                feature: "Uploaded storage",
                category: "Media",
                kind: "bytes",
                used: "50000000",
                allowance: "100000000",
                accessible: true,
              },
              {
                resource: "attendance",
                feature: "Attendance entries",
                category: "Attendance",
                kind: "records",
                used: "1200",
                allowance: "-1",
                accessible: true,
              },
            ],
            payments: [
              {
                reference: "verified-payment",
                created_at: "2026-12-14T10:00:00Z",
                verified_at: "2026-12-14T10:01:00Z",
                plan: "essentials",
                cycle: "monthly",
                intent: "renewal",
                amount: 5,
                currency: "USD",
                status: "success",
                application_status: "applied",
                target_paid_until: "2027-01-14T00:00:00Z",
              },
              {
                reference: "failed-payment",
                created_at: "2026-12-13T10:00:00Z",
                plan: "community",
                cycle: "annual",
                intent: "upgrade",
                amount: 114,
                currency: "USD",
                status: "failed",
                application_status: "pending",
              },
            ],
            hasMore: false,
            page: 0,
            at: "2026-12-14T12:00:00Z",
          };
    await route.fulfill({
      json: { success: true, data: { environment: "staging", result } },
    });
  });
  await page
    .getByRole("button", { name: "Account usage", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Load accounts", exact: true })
    .click();
  expect(reads).toBe(0);
  await approve(page);
  await expect(
    page.getByRole("cell", { name: "100 / 100", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "50 MB / 100 MB", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "View usage and history for Grace Church" })
    .click();
  expect(reads).toBe(1);
  await approve(page);
  await expect(
    page.getByRole("heading", { name: "Subscription history", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "5.00", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "2026-12-14 10:01:00 UTC", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", {
      name: "Unavailable on current subscription",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Limit reached", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Older payments", exact: true }),
  ).toBeDisabled();
  await page.getByText("Subscription details", { exact: true }).click();
  await expect(
    page.getByText("2026-11-14 00:00:00 UTC", { exact: true }),
  ).toBeVisible();
  for (const width of [320, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const report = page.locator(".account-monitor");
      const box = await report.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(
        await report.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      for (const grid of await report.locator(".table-scroll").all())
        expect(
          await grid.evaluate(
            (el) => el.clientWidth > 0 && el.scrollWidth >= el.clientWidth,
          ),
        ).toBe(true);
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document
          .querySelectorAll(".account-monitor .table-scroll")
          .forEach((el) => {
            el.scrollLeft = 0;
          });
      });
      await page.screenshot({
        path: info.outputPath(`account-usage-${width}-${theme}.png`),
        fullPage: true,
      });
    }
  failRead = true;
  await page
    .getByRole("button", { name: "Refresh account", exact: true })
    .click();
  await approve(page);
  await expect(
    page.getByText("Usage is temporarily unavailable. Try again.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel("Database environment").selectOption("live");
  await approve(page);
  await page
    .getByRole("button", { name: "Account usage", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Grace Church", exact: true }),
  ).toHaveCount(0);
});
test("account deletion previews records and confirms resumable cleanup across mobile desktop and themes", async ({
  page,
}, info) => {
  await login(page);
  const id = "a1111111-1111-4111-8111-111111111111",
    jobId = "b1111111-1111-4111-8111-111111111111";
  let starts = 0,
    steps = 0,
    kind = "church",
    fail = false,
    existing = false,
    waiting = false;
  const preview = () => ({
    kind,
    targetId: id,
    label: "Grace Church",
    rootExists: kind === "church",
    operationId: existing ? jobId : null,
    digest: "a".repeat(32),
    tables: [
      { table: "public.members", effect: "delete", count: 5 },
      { table: "public.profiles", effect: "delete", count: 1 },
    ],
    blockers: [],
    storageObjects: 0,
    storageReady: true,
    waitUntil: waiting ? "2099-01-01T00:00:00Z" : null,
    at: "2026-12-14T12:00:00Z",
  });
  await page.route("**/api/admin/actions", async (route) => {
    const input = route.request().postDataJSON();
    if (!input.action.startsWith("deletion-")) return route.fallback();
    if (fail)
      return route.fulfill({
        status: 503,
        json: {
          success: false,
          error: {
            message:
              "Deletion is temporarily unavailable. Refresh its status before retrying.",
          },
        },
      });
    let result: unknown;
    if (input.action === "deletion-preview") {
      kind = input.payload.kind;
      result = preview();
    } else if (input.action === "deletion-records")
      result = {
        table: input.payload.table,
        page: input.payload.page,
        rows: [{ id: "c1111111-1111-4111-8111-111111111111" }],
      };
    else if (input.action === "deletion-start") {
      starts++;
      result = { id: jobId, state: "cleaning", ...preview() };
    } else if (input.action === "deletion-step") {
      steps++;
      result = { id: jobId, kind, targetId: id, state: "complete" };
    } else result = { id: jobId, state: "cleaning", ...preview() };
    await route.fulfill({
      json: { success: true, data: { environment: "staging", result } },
    });
  });
  await page
    .getByRole("button", { name: "Account deletion", exact: true })
    .click();
  await page.getByLabel("Account ID", { exact: true }).fill(id);
  await page.getByRole("button", { name: "Review affected records" }).click();
  await approve(page);
  await expect(
    page.getByRole("cell", { name: "public.members", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "List public.members delete records" })
    .click();
  await approve(page);
  await expect(
    page.getByRole("cell", {
      name: "c1111111-1111-4111-8111-111111111111",
      exact: true,
    }),
  ).toBeVisible();
  for (const width of [320, 1440])
    for (const theme of ["light", "dark"]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const report = page.locator(".account-deletion");
      expect(
        await report.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        animations: "disabled",
        path: info.outputPath(`account-deletion-${width}-${theme}.png`),
        fullPage: true,
      });
    }
  await page
    .getByRole("button", { name: "Start permanent deletion", exact: true })
    .click();
  expect(starts).toBe(0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  expect(starts).toBe(0);
  await page
    .getByRole("button", { name: "Start permanent deletion", exact: true })
    .click();
  await approve(page);
  expect(starts).toBe(1);
  fail = true;
  await page.getByRole("button", { name: "Refresh deletion status" }).click();
  await approve(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Deletion is temporarily unavailable" }),
  ).toBeVisible();
  expect(steps).toBe(0);
  fail = false;
  await page
    .getByRole("button", { name: "Finish permanent deletion", exact: true })
    .click();
  expect(steps).toBe(0);
  await approve(page);
  expect(steps).toBe(1);
  await expect(
    page.getByRole("heading", { name: "Deletion completed", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Account type", { exact: true })
    .selectOption("auth_user");
  await page.getByLabel("Account ID", { exact: true }).fill(id);
  await page.getByRole("button", { name: "Review affected records" }).click();
  await approve(page);
  await expect(
    page.getByText(
      "The Auth user is already absent. Remaining personal records can still be cleaned up.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start permanent deletion", exact: true }),
  ).toBeEnabled();
  existing = true;
  waiting = true;
  await page.getByLabel("Account type", { exact: true }).selectOption("church");
  await page.getByRole("button", { name: "Review affected records" }).click();
  await approve(page);
  await expect(
    page.getByRole("button", { name: "Start permanent deletion", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review existing deletion", exact: true })
    .click();
  await approve(page);
  await expect(
    page.getByRole("button", {
      name: "Finish permanent deletion",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Existing signed upload links expire at/),
  ).toBeVisible();
  waiting = false;
  await page
    .getByRole("button", { name: "Refresh deletion status", exact: true })
    .click();
  await approve(page);
  await expect(
    page.getByRole("button", {
      name: "Finish permanent deletion",
      exact: true,
    }),
  ).toBeEnabled();
});
