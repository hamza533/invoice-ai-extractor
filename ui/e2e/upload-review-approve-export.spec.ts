import { readFile } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

// Repo root is one level above ui/.
const SAMPLE = path.resolve(__dirname, "../../sample_data/northwind-office-supplies.pdf");

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

const CORRECTION_BY_KIND: Record<string, string> = {
  text: "E2E corrected value",
  amount: "123.45",
  date: "2024-01-15",
  currency: "EUR",
};

async function signIn(page: Page) {
  await page.goto("/login");
  // The wake-up overlay may show first while the API starts.
  await expect(page.getByTestId("login-email")).toBeVisible({ timeout: 120_000 });
  await page.getByTestId("login-email").fill(EMAIL!);
  await page.getByTestId("login-password").fill(PASSWORD!);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("user-menu")).toBeVisible({ timeout: 30_000 });
}

test("upload → review → approve → export", async ({ page }) => {
  test.skip(!EMAIL || !PASSWORD, "Set E2E_EMAIL and E2E_PASSWORD");

  await signIn(page);

  // 1. Upload the sample invoice and wait for extraction to finish.
  await page.getByTestId("nav-upload").click();
  await expect(page).toHaveURL(/\/upload$/);
  await page.getByTestId("file-input").setInputFiles(SAMPLE);
  const item = page.getByTestId("queue-item").first();
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute("data-status", "needs_review", { timeout: 90_000 });

  // 2. Open the review screen.
  await item.getByTestId("queue-review").click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]+$/);
  const documentUrl = page.url();
  const invoiceNumber = (await page.getByTestId("review-invoice-number").innerText()).trim();
  expect(invoiceNumber.length).toBeGreaterThan(0);

  // 3. Edit the first flagged field and save.
  const flagged = page.locator('[data-testid^="field-"][data-flagged="true"]').first();
  await expect(flagged).toBeVisible();
  const kind = (await flagged.getAttribute("data-kind")) ?? "text";
  const newValue = CORRECTION_BY_KIND[kind] ?? CORRECTION_BY_KIND.text;
  const input = flagged.locator("input");
  await input.fill(newValue);
  await page.getByTestId("save-button").click();
  await expect(page.getByText("Changes saved")).toBeVisible();
  await expect(page.getByTestId("save-button")).toBeDisabled();

  // 4. The edit history shows the correction.
  const history = page.getByTestId("edit-history");
  await expect(history.getByTestId("correction").filter({ hasText: newValue })).toBeVisible();

  // 5. Approve. The app moves to the next document in review, or back to the list.
  await page.getByTestId("approve-button").click();
  await expect(page).not.toHaveURL(documentUrl, { timeout: 30_000 });

  // 6. Download the invoices CSV and check it contains the invoice number.
  await page.getByTestId("nav-exports").click();
  await expect(page).toHaveURL(/\/exports$/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("csv-invoices").click(),
  ]);
  const csvPath = await download.path();
  const csv = await readFile(csvPath, "utf8");
  expect(csv).toContain(invoiceNumber);

  // 7. The document now shows as exported.
  await page.goto(documentUrl);
  await expect(page.getByTestId("status-pill").first()).toHaveAttribute("data-status", "exported", {
    timeout: 30_000,
  });
});
