const { test, expect, devices } = require("@playwright/test");

const userId = "00000000-0000-4000-8000-000000000501";
const linkId = "00000000-0000-4000-8000-000000000987";
const endpoint = "/api/auth/whatsapp/link";
const phone = "+12025550101";

async function openSettings({ context, page, baseURL }, testInfo) {
  const server = testInfo.config.webServer;
  const loopback = "http://127.0.0.1:9";
  if (baseURL !== "http://127.0.0.1:3200" || server?.reuseExistingServer !== false ||
      server.env?.NODE_ENV !== "test" || server.env?.E2E_WRITE_ENABLED !== "0" ||
      server.env?.SUPABASE_URL !== loopback || server.env?.NEXT_PUBLIC_SUPABASE_URL !== loopback) {
    throw new Error("Use the readonly Playwright configuration.");
  }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: `${encode({ alg: "none" })}.${encode({ sub: userId, exp: expiresAt })}.mock`,
    refresh_token: "synthetic", token_type: "bearer", expires_at: expiresAt,
    user: { id: userId },
  };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  const fixture = { link: null, challenge: null, command: null, startStatus: 201, expiresIn: 60_000 };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== baseURL) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const reply = (data, status = 200) => route.fulfill({ status, json: { data } });
    if (url.pathname === "/api/auth/households" && request.method() === "GET") return reply([]);
    if (url.pathname !== endpoint) return route.abort();
    switch (request.method()) {
      case "GET":
        if (fixture.challenge?.status === "PENDING" && Date.parse(fixture.challenge.expiresAt) <= Date.now()) {
          fixture.challenge.status = "EXPIRED";
        }
        return reply({ link: fixture.link, challenge: fixture.challenge });
      case "POST": {
        expect(request.postDataJSON().phoneNumber).toBe(phone);
        if (fixture.startStatus !== 201) return reply({ status: "RATE_LIMITED" }, fixture.startStatus);
        const id = request.postDataJSON().idempotencyKey;
        const expiresAt = new Date(Date.now() + fixture.expiresIn).toISOString();
        fixture.challenge = { id, status: "PENDING", expiresAt, attemptsRemaining: 5 };
        fixture.command = `VINCULAR ${id} synthetic-verification-message`;
        return reply({ status: "PENDING", challengeId: id, expiresAt, verificationMessage: fixture.command }, 201);
      }
      case "DELETE":
        expect(request.postDataJSON()).toEqual({ challengeId: fixture.challenge.id });
        fixture.challenge.status = "CANCELLED";
        return reply({ status: "CANCELLED", challengeId: fixture.challenge.id });
      default:
        return route.abort();
    }
  });
  await page.goto("/household");
  await expect(page.getByText("WhatsApp sin vincular.")).toBeVisible();
  return fixture;
}

async function start(page) {
  await page.getByLabel("Número de WhatsApp").fill("+1 (202) 555-0101");
  await page.getByRole("button", { name: "Vincular WhatsApp" }).click();
}

test("opens the prepared message and detects verification automatically", async ({ context, page, baseURL }, testInfo) => {
  const fixture = await openSettings({ context, page, baseURL }, testInfo);
  await start(page);
  const open = page.getByRole("link", { name: "Abrir WhatsApp y enviar el mensaje" });
  await expect(open).toBeVisible();
  expect(new URL(await open.getAttribute("href")).searchParams.get("text")).toBe(fixture.command);
  expect(new URL(await open.getAttribute("href")).pathname).toBe("/12025550100");
  fixture.challenge.status = "CONSUMED";
  fixture.link = { id: linkId, verifiedAt: new Date().toISOString(), authorizationVersion: 1 };
  await expect(page.getByText("WhatsApp vinculado y verificado · Vínculo ••••0987")).toBeVisible();
  await expect(open).toHaveCount(0);
});

test("handles expiry, rate limiting, and cancellation", async ({ context, page, baseURL }, testInfo) => {
  const fixture = await openSettings({ context, page, baseURL }, testInfo);
  fixture.startStatus = 429;
  await start(page);
  const settings = page.getByRole("region", { name: "WhatsApp", exact: true });
  await expect(settings.getByRole("alert")).toHaveText("Espera unos minutos antes de solicitar otra vinculación.");
  fixture.startStatus = 201;
  fixture.expiresIn = 1_000;
  await start(page);
  await expect(page.getByText("La solicitud venció.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir WhatsApp y enviar el mensaje" })).toHaveCount(0);
  fixture.expiresIn = 60_000;
  await start(page);
  await page.getByRole("button", { name: "Cancelar solicitud" }).click();
  await expect(page.getByText("WhatsApp sin vincular.")).toBeVisible();
});

test.describe("mobile chat handoff", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test("copies the current command for the existing chat and offers manual selection if blocked", async ({ context, page, baseURL }, testInfo) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          async writeText(text) {
            if (window.clipboardBlocked) throw new Error("Clipboard denied");
            window.copiedCommand = text;
          },
        },
      });
    });
    const fixture = await openSettings({ context, page, baseURL }, testInfo);
    await start(page);
    const copy = page.getByRole("button", { name: "Copiar mensaje de vinculación" });
    await copy.tap();
    await expect(page.getByText("Mensaje copiado. Pégalo en tu chat con HouseMate.")).toBeVisible();
    expect(await page.evaluate(() => window.copiedCommand)).toBe(fixture.command);
    await page.evaluate(() => { window.clipboardBlocked = true; });
    await copy.tap();
    const manualCopy = page.getByLabel("Copia el mensaje y pégalo en tu chat con HouseMate");
    await expect(manualCopy).toHaveValue(fixture.command);
    fixture.challenge.status = "CONSUMED";
    fixture.link = { id: linkId, verifiedAt: new Date().toISOString(), authorizationVersion: 1 };
    await expect(page.getByText(/WhatsApp vinculado y verificado/)).toBeVisible();
    await expect(copy).toHaveCount(0);
    await expect(manualCopy).toHaveCount(0);
  });
});
