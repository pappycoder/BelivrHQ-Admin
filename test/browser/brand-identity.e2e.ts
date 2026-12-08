import { test, expect, type Locator } from "@playwright/test";

async function readable(element: Locator) {
  const ratio = await element.evaluate((el) => {
    const css = getComputedStyle(el);
    const luminance = (value: string) => {
      const rgb = value
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
        .map((v) => {
          v /= 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    };
    const a = luminance(css.color),
      b = luminance(css.backgroundColor);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
}

for (const width of [390, 1440])
  for (const theme of ["light", "dark"] as const)
    for (const signedIn of [false, true]) {
      test(`admin ${signedIn ? "workspace" : "access"} theme ${theme} at ${width}px`, async ({
        page,
        context,
      }, info) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.emulateMedia({
          colorScheme: theme === "dark" ? "light" : "dark",
        });
        await context.addInitScript((value) => {
          if (!localStorage.getItem("belivrhq-admin-theme"))
            localStorage.setItem("belivrhq-admin-theme", value);
        }, theme);
        await context.route("https://**", (route) => route.abort());
        await context.route("**/api/admin/**", (route) => {
          const path = new URL(route.request().url()).pathname;
          let data: unknown;
          if (path.endsWith("/status")) data = { setupRequired: false };
          else if (path.endsWith("/session") && signedIn)
            data = {
              account: {
                id: "theme-fixture",
                name: "Preview Owner",
                email: "preview@example.test",
                role: "owner",
                environments: ["staging"],
                disabled: false,
                createdAt: "2026-12-06T00:00:00Z",
              },
              environment: "staging",
              mfaFresh: true,
              expiresAt: Date.now() + 3600000,
              liveUnlockedUntil: 0,
            };
          else if (path.endsWith("/overview") && signedIn)
            data = {
              at: "2026-12-06T12:00:00Z",
              environment: "staging",
              project: "preview",
              databaseBytes: 21556371,
              tableCount: 0,
              estimatedRows: 1248,
              indexBytes: 524288,
              deadRows: 12,
              connections: 4,
              cacheHitPercent: 99.8,
              commits: 52343,
              rollbacks: 4,
              rollbackPercent: 0.1,
              deadlocks: 0,
              tempBytes: 0,
              statsResetAt: null,
              storage: { files: 10, bytes: 22180450 },
              activity: [{ state: "idle", count: 3 }],
              tables: [],
              observations: [],
              limitations: ["Synthetic preview"],
            };
          else
            return route.fulfill({
              status: 401,
              json: { success: false, error: { message: "Sign in" } },
            });
          return route.fulfill({ json: { success: true, data } });
        });
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.goto("/");
        await page.evaluate(() => document.fonts.ready);
        expect(
          await page
            .locator("body")
            .evaluate((el) => getComputedStyle(el).fontFamily),
        ).toContain("BelivrHQ Inter");
        expect(
          await page
            .locator("h1")
            .first()
            .evaluate((el) => getComputedStyle(el).fontFamily),
        ).toContain("BelivrHQ Inter Tight");
        const root = page.locator("html");
        await expect(root).toHaveAttribute("data-theme", theme);
        if (theme === "dark") {
          await expect(root).toHaveCSS("background-color", "rgb(11, 11, 11)");
          const panel = page
            .locator(signedIn ? ".stat-card" : ".access-page")
            .first();
          await expect(panel).toHaveCSS("background-color", "rgb(21, 21, 21)");
        }
        const surface = signedIn ? ".sidebar" : ".access-story";
        const kind = signedIn && width <= 950 ? "symbol" : "wordmark";
        const logo = page.locator(`${surface} .brand-official img:visible`);
        await expect(logo).toHaveCount(1);
        await expect(logo).toHaveAttribute(
          "src",
          `/brand/belivrhq-${kind}-${theme === "dark" ? "light" : "navy"}.svg`,
        );
        await expect(logo).toHaveCSS("filter", "none");
        await expect
          .poll(() =>
            logo.evaluate((el) => (el as HTMLImageElement).naturalWidth),
          )
          .toBeGreaterThan(0);
        if (signedIn)
          await expect(page.locator(".stat-card").first()).toBeVisible();
        else {
          await expect(
            page.getByRole("button", { name: "Sign in securely" }),
          ).toBeVisible();
          await readable(page.locator('input[type="email"]'));
          await readable(
            page.getByRole("button", { name: "Sign in securely" }),
          );
        }
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: info.outputPath(
            `admin-${signedIn ? "workspace" : "access"}-${theme}-${width}.png`,
          ),
          animations: "disabled",
        });
        if (signedIn) {
          await page
            .getByRole("button", { name: "My account", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Edit details", exact: true })
            .click();
          const dialog = page.getByRole("dialog");
          await expect(dialog).toBeVisible();
          await readable(dialog);
          await readable(dialog.locator("input").first());
          await page.screenshot({
            path: info.outputPath(`admin-dialog-${theme}-${width}.png`),
            animations: "disabled",
          });
          await dialog.getByRole("button", { name: "Close dialog" }).click();
        }
        const next = theme === "dark" ? "light" : "dark";
        await page
          .getByRole("button", { name: `Switch to ${next} theme` })
          .click();
        await expect(root).toHaveAttribute("data-theme", next);
        await expect(logo).toHaveAttribute(
          "src",
          `/brand/belivrhq-${kind}-${next === "dark" ? "light" : "navy"}.svg`,
        );
        await page.reload();
        await expect(root).toHaveAttribute("data-theme", next);
        await expect(
          page.getByRole("button", { name: `Switch to ${theme} theme` }),
        ).toBeVisible();
        expect(errors).toEqual([]);
      });
    }

test("admin follows system until selected, synchronizes tabs and works without storage", async ({
  page,
  context,
}) => {
  await context.route("**/api/admin/**", (route) =>
    route.fulfill({
      status: 401,
      json: { success: false, error: { message: "Sign in" } },
    }),
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light theme" }),
  ).toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const other = await context.newPage();
  await other.goto("/");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage blocked");
    };
  });
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
