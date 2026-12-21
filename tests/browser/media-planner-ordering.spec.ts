import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

declare global {
  interface Window {
    __withinPlannerInspectionGate?: { held: boolean; release(): void };
  }
}

test.use({ headless: true, video: "off" });
const mediaFixtures = path.resolve(import.meta.dirname, "../../fixtures/media");

// Delay when the genuine production inspector receives the existing File.
// Neither its reply nor any application/network response is substituted.
async function holdInspection(page: Page, fixture: string, testAdapter: boolean) {
  await page.addInitScript(() => {
    const BrowserWorker = window.Worker;
    window.Worker = class extends BrowserWorker {
      constructor(scriptURL: string | URL, options?: WorkerOptions) {
        super(scriptURL, options);
        if (options?.name !== "within-media-inspection") return;
        const send = this.postMessage.bind(this);
        this.postMessage = (message: unknown) => {
          window.__withinPlannerInspectionGate = {
            held: true,
            release() {
              this.held = false;
              send(message);
            },
          };
        };
      }
    };
  });
  await page.goto(testAdapter ? "/?test=1" : "/");
  await expect(page.getByText("Conversion worker running", { exact: true })).toHaveClass("yes");
  await page.getByTestId("file-input").setInputFiles(path.join(mediaFixtures, fixture));
  await page.waitForFunction(() => window.__withinPlannerInspectionGate?.held === true);
  await expect(page.getByTestId("media-inspection-status")).toContainText("Reading a bounded local header slice");
}

async function releaseInspection(page: Page) {
  await page.evaluate(() => {
    const control = window.__withinPlannerInspectionGate;
    if (!control?.held) throw new Error("Production media inspection was not held");
    control.release();
    delete window.__withinPlannerInspectionGate;
  });
  await expect(page.getByTestId("media-inspection-status")).toContainText("stream facts came from bounded local header reads");
}

for (const chooseFirst of [true, false]) {
  test(`incompatible MP4 copy switches to the certified encoder ${chooseFirst ? "after a pending choice" : "when inspection finished first"}`, async ({ page }) => {
    await holdInspection(page, "h264-mp3-source.mkv", true);
    const format = page.getByTestId("format-select");
    await format.selectOption("mkv-to-m4a");
    if (chooseFirst) {
      await format.selectOption("mkv-to-mp4");
      await expect(format).toHaveValue("mkv-to-mp4");
      await expect(page.getByTestId("convert-button")).toBeDisabled();
    }
    await releaseInspection(page);
    if (!chooseFirst) await format.selectOption("mkv-to-mp4");
    await expect(format).toHaveValue("mkv-to-mp4-mpeg4");
    const plan = page.getByTestId("media-conversion-plan");
    await expect(plan).toContainText("Re-encode");
    await expect(plan.locator(".conversion-plan-blocker")).toHaveCount(0);
    await expect(page.getByTestId("automatic-route-notice")).toContainText("automatically selected the certified mkv-to-mp4-mpeg4");
    await expect(page.getByTestId("convert-button")).toBeEnabled();
  });
}

test("the public H.264 copy requires inspection and a real destination, with the release limit in the catalogue", async ({ page }) => {
  await holdInspection(page, "remux-source.mkv", false);
  const format = page.getByTestId("format-select");
  const copy = format.locator('option[value="mkv-to-mp4-avc"]');
  await expect(copy).toHaveCount(0);
  await releaseInspection(page);
  await expect(format).toHaveValue("mkv-to-mp4-avc");
  await expect(copy).toHaveCount(1);
  await expect(format.locator('option[value="mkv-to-mp4"]')).toHaveCount(0);
  await expect(page.getByTestId("media-conversion-plan")).toContainText(/copy[\s\S]*H\.264[\s\S]*copy[\s\S]*AAC/i);
  await expect(page.getByTestId("convert-button")).toBeDisabled();
  await expect(page.getByTestId("mkv-avc-large-copy")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search supported formats" }).fill("mkv-to-mp4-avc");
  await expect(page.locator('#catalogue-results article[data-profile-id="mkv-to-mp4-avc"]'))
    .toContainText("input limit 5.0 GiB");
});

test("a pending public WebM copy choice resolves without enabling a withheld MP4 profile", async ({ page }) => {
  await holdInspection(page, "remux-source.mkv", false);
  const format = page.getByTestId("format-select");
  await expect(format.locator('option[value="mkv-to-mp4"]')).toHaveCount(0);
  await format.selectOption("mkv-to-webm-av1");
  await expect(format).toHaveValue("mkv-to-webm-av1");
  await releaseInspection(page);
  await expect(format).toHaveValue("mkv-to-webm");
  await expect(page.getByTestId("automatic-route-notice")).toContainText("automatically selected the certified mkv-to-webm");
  // This is the normal destination UI. Planning never substitutes an output
  // handle or starts work without a chosen browser destination.
  await expect(page.getByTestId("convert-button")).toBeDisabled();
});

test("a later explicit VP9 choice is not overwritten by the previous WebM copy choice", async ({ page }) => {
  await holdInspection(page, "remux-source.mkv", false);
  const format = page.getByTestId("format-select");
  await format.selectOption("mkv-to-webm-av1");
  await format.selectOption("mkv-to-webm-vp9");
  await releaseInspection(page);
  await expect(format).toHaveValue("mkv-to-webm-vp9");
  await expect(page.getByTestId("automatic-route-notice")).toHaveCount(0);
});
