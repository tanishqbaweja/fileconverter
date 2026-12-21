import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { createOwnedRuntimeScratch } from "../../scripts/lib/owned-runtime-scratch.mjs";
import { inspectStressHostMemory } from "../../scripts/lib/host-memory-preflight.mjs";
import timedTextFixture from "../../fixtures/media/timed-text-picker-small.json" with { type: "json" };

const projectRoot = path.resolve(import.meta.dirname, "..", "..");
const testPort = process.env.WITHIN_TEST_PORT ?? "3000";
const baseURL =
  process.env.WITHIN_TEST_BASE_URL ?? `http://127.0.0.1:${testPort}`;
const expectedOrigin = new URL(baseURL).origin;
declare global {
  interface Window {
    __withinDelayedDestination?: { pending: boolean; release(): void; readCount(): number };
  }
}
let runtime: Awaited<ReturnType<typeof createOwnedRuntimeScratch>> | undefined;
const installedChromePath =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const chromePath =
  process.env.WITHIN_CHROME_PATH ??
  (existsSync(installedChromePath)
    ? installedChromePath
    : chromium.executablePath());
const fixturePath = path.join(projectRoot, "fixtures", "data", "sample.csv");
const tarFixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.tar",
);
const tarGzFixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.tar.gz",
);
const tarBz2FixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.tar.bz2",
);
const tarXzFixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.tar.xz",
);
const zipFixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.zip",
);
const sevenZipFixturePath = path.join(
  projectRoot,
  "fixtures",
  "archives",
  "sample.7z",
);
const gzipFixturePath = path.join(
  projectRoot,
  "fixtures",
  "compression",
  "sample.txt.gz",
);
const bzip2FixturePath = path.join(
  projectRoot,
  "fixtures",
  "compression",
  "sample.txt.bz2",
);
const xzFixturePath = path.join(
  projectRoot,
  "fixtures",
  "compression",
  "sample.txt.xz",
);
const m2vFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "mpeg2-video-source.m2v",
);
const wavFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source.wav",
);
const mp3FixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source.mp3",
);
const flacFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source.flac",
);
const aiffFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source.aiff",
);
const aacFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source.aac",
);
const oggFixturePath = path.join(projectRoot, "fixtures", "media", "audio-source.ogg");
const opusFixturePath = path.join(projectRoot, "fixtures", "media", "audio-source.opus");
const amrFixturePath = path.join(projectRoot, "fixtures", "media", "audio-source.amr");
const m4aFixturePath = path.join(projectRoot, "fixtures", "media", "audio-source.m4a");
const alacFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "audio-source-alac.m4a",
);
const amrWbFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "amr-wb-source.awb",
);
const wmaFixturePath = path.join(projectRoot, "fixtures", "media", "audio-source.wma");
const movFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "quicktime-source.mov",
);
const threeGpFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "mobile-video-source.3gp",
);
const protectedMkvPath = path.join(projectRoot, "test.mkv");
const webmFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "webm-source.webm",
);
const flvFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "flash-video-source.flv",
);
const mpegTsFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "transport-source.mpegts",
);
const aviFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "legacy-video-source.avi",
);
const ogvFixturePath = path.join(
  projectRoot,
  "fixtures",
  "media",
  "theora-video-source.ogv",
);

let context: BrowserContext;
let page: Page;

async function waitForWorker() {
  await page.waitForFunction(
    () => window.__WITHIN_TEST__?.getState().workerStatus === "ready",
  );
}

test.beforeAll(async () => {
  if (process.platform === "win32") {
    const memory = await inspectStressHostMemory();
    expect(memory.safeToStart, JSON.stringify(memory)).toBe(true);
  }
  // Chromium adds its singleton socket below TMPDIR. A short owned prefix
  // keeps the full Linux socket path below108 bytes on the hosted checkout.
  runtime = await createOwnedRuntimeScratch("po-");
  if (process.platform === "linux") {
    const socketPath = path.join(runtime.directory, "org.chromium.Chromium.XXXXXX", "SingletonSocket");
    expect(Buffer.byteLength(socketPath), "Repository path is too long for Chromium's Unix socket").toBeLessThan(108);
  }
  context = await chromium.launchPersistentContext(path.join(runtime.directory, "profile"), {
    executablePath: chromePath,
    headless: true,
    env: runtime.env,
    baseURL,
    serviceWorkers: "allow",
  });
  await context.addInitScript(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: async (options?: { suggestedName?: string }) => {
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(options?.suggestedName ?? "within-output.bin", {
          create: true,
        });
      },
    });
  });
  // Leave browser-owned startup tabs alone; GX Corner can replace their navigation.
  page = await context.newPage();
});

test.afterAll(async () => {
  try {
    await context?.setOffline(false);
  } finally {
    try { await context?.close(); }
    finally { await runtime?.close(); }
  }
});

test("functional browser capability probes pass in production Chrome", async () => {
  await page.goto("/?test=1");
  await waitForWorker();
  await expect
    .poll(async () => page.evaluate(() => window.__WITHIN_TEST__?.getState().capabilities))
    .not.toBeNull();

  const capabilities = await page.evaluate(
    () => window.__WITHIN_TEST__!.getState().capabilities!,
  );
  expect(capabilities).toMatchObject({
    secure: true,
    wasm: true,
    wasmSimd: true,
    workers: true,
    fileSystemAccess: true,
    opfs: true,
    storageEstimate: true,
    compressionGzip: true,
    compressionDeflate: true,
    compressionDeflateRaw: true,
    sharedArrayBuffer: true,
    crossOriginIsolated: true,
    webCrypto: true,
    offscreenCanvas: true,
  });
  expect(capabilities.imageDecoderTypes["image/avif"]).toBe(true);
  expect(capabilities.imageDecoderTypes["image/heic"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/heic-sequence"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/heif"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/heif-sequence"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/png"]).toBe(true);
  expect(capabilities.imageDecoderTypes["image/x-adobe-dng"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/x-canon-cr2"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/x-nikon-nef"]).toBe(false);
  expect(capabilities.imageDecoderTypes["image/x-sony-arw"]).toBe(false);
  expect(typeof capabilities.webCodecsVideo).toBe("boolean");
  expect(typeof capabilities.webCodecsAudio).toBe("boolean");
  await expect(page.getByTestId("capability-blocker")).toHaveCount(0);
});

test("a failed functional Wasm probe blocks a Wasm profile with an exact reason", async () => {
  const blockedPage = await context.newPage();
  try {
    await blockedPage.addInitScript(() => {
      Object.defineProperty(WebAssembly, "validate", {
        configurable: true,
        value: () => false,
      });
    });
    await blockedPage.goto("/?test=1");
    await blockedPage.waitForFunction(
      () => window.__WITHIN_TEST__?.getState().workerStatus === "ready",
    );
    await blockedPage
      .locator('[data-testid="file-input"]')
      .setInputFiles(m2vFixturePath);
    await blockedPage
      .locator('[data-testid="format-select"]')
      .selectOption("m2v-to-webm-vp9");

    const blocker = blockedPage.getByTestId("capability-blocker");
    await expect(blocker).toContainText("WebAssembly");
    await expect(blocker).toContainText(
      "WebAssembly SIMD required by the media core",
    );
    await expect(blockedPage.getByTestId("convert-button")).toBeDisabled();
  } finally {
    await blockedPage.close();
  }
});

test("conversion transmits no filename or file content", async () => {
  const observed: Array<{
    method: string;
    url: string;
    body: string | null;
  }> = [];
  const observe = (request: {
    method(): string;
    url(): string;
    postData(): string | null;
  }) => {
    observed.push({
      method: request.method(),
      url: request.url(),
      body: request.postData(),
    });
  };
  page.on("request", observe);
  try {
    await page.goto("/?test=1");
    await waitForWorker();
    await page.locator('[data-testid="file-input"]').setInputFiles(fixturePath);
    const sourceInspection = page.getByTestId("source-inspection");
    await expect(sourceInspection).toContainText("CSV");
    await expect(sourceInspection).toContainText("data");
    await expect(sourceInspection).toContainText("Exact input bytes");
    await expect(sourceInspection).toContainText(
      "Delimited CSV records",
    );
    await expect(sourceInspection).toContainText(
      "Header columns",
    );
    await expect(sourceInspection).toContainText("3");
    await expect(sourceInspection).toContainText("bounded local UTF-8 read");
    await expect(sourceInspection).not.toContainText(
      "container streams and codecs",
    );
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("csv-to-tsv");
    await page.locator('[data-testid="convert-button"]').click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () => window.__WITHIN_TEST__?.getState().jobState ?? "missing",
          ),
        { timeout: 45_000 },
      )
      .toBe("complete");

    const state = await page.evaluate(() => window.__WITHIN_TEST__!.getState());
    expect(state.opfsName).toBeTruthy();
    await page.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(name!);
    }, state.opfsName);
  } finally {
    page.off("request", observe);
  }

  expect(observed.length).toBeGreaterThan(0);
  for (const request of observed) {
    expect(new URL(request.url).origin).toBe(expectedOrigin);
    expect(request.method).toBe("GET");
    expect(request.body).toBeNull();
    expect(request.url).not.toContain("sample.csv");
    expect(request.url).not.toContain("alpha");
  }
});

test("bounded source inspection reports structured data, document, and subtitle facts without source text", async () => {
  await page.goto("/?test=1");
  await waitForWorker();
  const inspection = page.getByTestId("source-inspection");

  for (const expected of [
    {
      fixture: path.join(projectRoot, "fixtures", "data", "sample.json"),
      structure: "JSON value",
      fact: "Array items",
      privateText: "comma, bracket",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "subtitles", "sample.srt"),
      structure: "SubRip cues",
      fact: "Cue timings",
      privateText: "Hello",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "documents", "sample.html"),
      structure: "HTML document",
      fact: "Root element",
      privateText: "Nothing is uploaded",
    },
  ]) {
    await page.locator('[data-testid="file-input"]').setInputFiles(expected.fixture);
    await expect(inspection).toContainText(expected.structure);
    await expect(inspection).toContainText(expected.fact);
    await expect(inspection).toContainText("Inspection read");
    await expect(inspection).toContainText("bounded local UTF-8 read");
    await expect(inspection).not.toContainText(expected.privateText);
  }

  await page.locator('[data-testid="file-input"]').setInputFiles({
    name: "bounded-large.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("alpha,beta\n".repeat(30_000), "utf8"),
  });
  await expect(inspection).toContainText("Delimited CSV records");
  await expect(inspection).toContainText("262,144 bytes");
  await expect(inspection).toContainText("At least");
  await expect(inspection).toContainText("Only the fixed-size source prefix was inspected");
});

test("bounded source inspection reports archive and package structure without reading payloads or displaying entry names", async () => {
  await page.goto("/?test=1");
  await waitForWorker();
  const inspection = page.getByTestId("source-inspection");

  for (const expected of [
    {
      fixture: path.join(projectRoot, "fixtures", "archives", "sample.zip"),
      structure: "ZIP archive package",
      fact: "Declared entries",
      privateName: "hello.txt",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "documents", "sample.docx"),
      structure: "WordprocessingML package",
      fact: "Main document part",
      privateName: "word/document.xml",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "spreadsheets", "sample.xlsx"),
      structure: "SpreadsheetML package",
      fact: "Worksheet parts",
      privateName: "xl/workbook.xml",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "presentations", "sample.pptx"),
      structure: "PresentationML package",
      fact: "Slide parts",
      privateName: "ppt/presentation.xml",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "open-documents", "sample.odt"),
      structure: "OpenDocument text package",
      fact: "Content document",
      privateName: "content.xml",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "open-documents", "sample.ods"),
      structure: "OpenDocument spreadsheet package",
      fact: "Package manifest",
      privateName: "META-INF/manifest.xml",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "open-documents", "sample.odp"),
      structure: "OpenDocument presentation package",
      fact: "Embedded object/media entries",
      privateName: "mimetype",
    },
    {
      fixture: path.join(projectRoot, "fixtures", "ebooks", "sample.epub"),
      structure: "EPUB publication package",
      fact: "Publication package documents",
      privateName: "OPS/package.opf",
    },
  ]) {
    await page.locator('[data-testid="file-input"]').setInputFiles(expected.fixture);
    await expect(inspection).toContainText(expected.structure);
    await expect(inspection).toContainText(expected.fact);
    await expect(inspection).toContainText("Inspection read");
    await expect(inspection).toContainText("bounded local archive-metadata reads");
    await expect(inspection).toContainText("were not decompressed");
    await expect(inspection).not.toContainText(expected.privateName);
  }

  for (const expected of [
    { fixture: path.join(projectRoot, "fixtures", "archives", "sample.tar"), structure: "TAR archive directory", fact: "Regular files" },
    { fixture: path.join(projectRoot, "fixtures", "archives", "sample.tar.gz"), structure: "GZIP-compressed TAR wrapper", fact: "Inner TAR directory" },
    { fixture: path.join(projectRoot, "fixtures", "archives", "sample.tar.bz2"), structure: "BZIP2-compressed TAR wrapper", fact: "Declared block size" },
    { fixture: path.join(projectRoot, "fixtures", "archives", "sample.tar.xz"), structure: "XZ-compressed TAR wrapper", fact: "Integrity check" },
    { fixture: path.join(projectRoot, "fixtures", "archives", "sample.7z"), structure: "7Z archive header", fact: "Header encoding" },
    { fixture: path.join(projectRoot, "fixtures", "compression", "sample.txt.gz"), structure: "GZIP compressed stream", fact: "Trailer CRC-32" },
    { fixture: path.join(projectRoot, "fixtures", "compression", "sample.txt.bz2"), structure: "BZIP2 compressed stream", fact: "First block marker" },
    { fixture: path.join(projectRoot, "fixtures", "compression", "sample.txt.xz"), structure: "XZ compressed stream", fact: "Stream-header CRC" },
  ]) {
    await page.locator('[data-testid="file-input"]').setInputFiles(expected.fixture);
    await expect(inspection).toContainText(expected.structure);
    await expect(inspection).toContainText(expected.fact);
    await expect(inspection).toContainText("bounded local archive-metadata reads");
    await expect(inspection).not.toContainText("hello.txt");
  }

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "archives", "unsafe-entry.zip"));
  await expect(inspection).toContainText("Unsafe entry paths");
  await expect(inspection).toContainText("Potentially unsafe");
  await expect(inspection).not.toContainText("../escape.txt");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "archives", "unsafe-entry.tar"));
  await expect(inspection).toContainText("TAR archive directory");
  await expect(inspection).toContainText("Unsafe entry paths");
  await expect(inspection).toContainText("1");
  await expect(inspection).not.toContainText("../escape.txt");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "archives", "many-entries.tar"));
  await expect(inspection).toContainText("131,072 bytes");
  await expect(inspection).toContainText("At least 256");
  await expect(inspection).toContainText("counts are lower bounds");

  const declaredEntries = 20_000;
  const nameLength = 11;
  const recordLength = 46 + nameLength;
  const directoryBytes = declaredEntries * recordLength;
  const oversizedDirectory = Buffer.alloc(directoryBytes + 22);
  for (let index = 0; index < declaredEntries; index += 1) {
    const offset = index * recordLength;
    const name = Buffer.from(`entry-${index.toString().padStart(5, "0")}`, "ascii");
    oversizedDirectory.writeUInt32LE(0x02014b50, offset);
    oversizedDirectory.writeUInt16LE(20, offset + 4);
    oversizedDirectory.writeUInt16LE(20, offset + 6);
    oversizedDirectory.writeUInt16LE(0x0800, offset + 8);
    oversizedDirectory.writeUInt16LE(name.length, offset + 28);
    name.copy(oversizedDirectory, offset + 46);
  }
  oversizedDirectory.writeUInt32LE(0x06054b50, directoryBytes);
  oversizedDirectory.writeUInt16LE(declaredEntries, directoryBytes + 8);
  oversizedDirectory.writeUInt16LE(declaredEntries, directoryBytes + 10);
  oversizedDirectory.writeUInt32LE(directoryBytes, directoryBytes + 12);
  oversizedDirectory.writeUInt32LE(0, directoryBytes + 16);
  await page.locator('[data-testid="file-input"]').setInputFiles({
    name: "bounded-large-directory.zip",
    mimeType: "application/zip",
    buffer: oversizedDirectory,
  });
  await expect(inspection).toContainText("1,114,133 bytes");
  await expect(inspection).toContainText("of 20,000 declared entries");
  await expect(inspection).toContainText(
    "Only the fixed-size central-directory prefix was inspected",
  );
  await expect(inspection).not.toContainText("entry-00000");
});

test("bounded source inspection reports image dimensions and animation without decoding pixels", async () => {
  await page.goto("/?test=1");
  await waitForWorker();
  const inspection = page.getByTestId("source-inspection");

  for (const expected of [
    { fixture: "test-pattern.png", structure: "PNG image header", animation: "Static" },
    { fixture: "animated-pattern.apng", structure: "PNG image header", animation: "Animated (8 declared frames)" },
    { fixture: "test-pattern.jpg", structure: "JPEG image header", animation: "Static" },
    { fixture: "animated-pattern.gif", structure: "GIF image header", animation: "Animated (8 frames found)" },
    { fixture: "animated-pattern.webp", structure: "WEBP image header", animation: "Animated (8 frame chunks found)" },
    { fixture: "test-pattern.avif", structure: "AVIF image header", animation: "Static AVIF brand" },
    { fixture: "test-pattern-deflate.tiff", structure: "TIFF image header", animation: "Single page" },
    { fixture: "test-pattern.bmp", structure: "BMP image header", animation: "Static" },
  ]) {
    await page
      .locator('[data-testid="file-input"]')
      .setInputFiles(path.join(projectRoot, "fixtures", "images", expected.fixture));
    await expect(inspection).toContainText(expected.structure);
    await expect(inspection).toContainText("1,024×768");
    await expect(inspection).toContainText(expected.animation);
    await expect(inspection).toContainText("pixel data was not decoded");
  }
  await expect(inspection).toContainText("1,048,576 bytes");
  await expect(inspection).toContainText("Only the fixed-size header prefix was inspected");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(
      path.join(projectRoot, "fixtures", "images", "test-pattern-multipage.tiff"),
    );
  await expect(inspection).toContainText("TIFF image header");
  await expect(inspection).toContainText("127×95");
  await expect(inspection).toContainText("Multipage (2 pages)");
  await expect(inspection).toContainText("compression:");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "images", "test-pattern.jxl"));
  await expect(inspection).toContainText("JPEG XL image header");
  await expect(inspection).toContainText("1,024×768");
  await expect(inspection).toContainText("RGB");
  await expect(inspection).toContainText("8-bit");
  await expect(inspection).toContainText("Static");
  await expect(inspection).toContainText("70,609 bytes (max 4,194,304)");
  await expect(inspection).toContainText("fixed-16,777,216-byte Wasm inspector");
  await expect(inspection).toContainText("pixel data was not decoded");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(
      path.join(projectRoot, "fixtures", "images", "test-pattern-gray16.jxl"),
    );
  await expect(inspection).toContainText("127×95");
  await expect(inspection).toContainText("Grayscale");
  await expect(inspection).toContainText("16-bit");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(
      path.join(projectRoot, "fixtures", "images", "animated-pattern.jxl"),
    );
  await expect(inspection).toContainText("Animated (8 displayed frames");
  await expect(inspection).toContainText("100/1 ticks/s");
  await expect(inspection).toContainText("infinite loop");
  await expect(inspection).toContainText("max 4,194,304");

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "images", "corrupt.jxl"));
  await expect(page.getByTestId("media-inspection-status")).toContainText(
    "JPEG XL header is invalid or unsupported",
  );

  await page
    .locator('[data-testid="file-input"]')
    .setInputFiles(path.join(projectRoot, "fixtures", "images", "test-pattern.svg"));
  await expect(inspection).toContainText("SVG document");
  await expect(inspection).toContainText("Root element");
  await expect(inspection).toContainText("svg");

  await page.locator('[data-testid="file-input"]').setInputFiles({
    name: "renamed.png",
    mimeType: "image/png",
    buffer: Buffer.from("This is not a PNG image.", "utf8"),
  });
  await expect(page.getByTestId("media-inspection-status")).toContainText(
    "missing a valid signature and IHDR header",
  );
});

test("source inspection displays genuine audio and multi-stream video families from bounded local reads", async () => {
  await page.goto("/?test=1");
  await waitForWorker();
  await page.locator('[data-testid="file-input"]').setInputFiles(wavFixturePath);

  const sourceInspection = page.getByTestId("source-inspection");
  const status = page.getByTestId("media-inspection-status");
  await expect(sourceInspection).toContainText("RIFF/WAVE");
  await expect(sourceInspection).toContainText("PCM");
  await expect(sourceInspection).toContainText("768 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("16-bit");
  await expect(sourceInspection).toContainText("RIFF LIST metadata");
  await expect(sourceInspection).toContainText("52 bytes (max 262,144)");
  await expect(status).toContainText("bounded local header reads");
  await expect(status).toContainText("no media payload was uploaded or decoded");

  await page.locator('[data-testid="file-input"]').setInputFiles(mp3FixturePath);
  await expect(sourceInspection).toContainText("MPEG audio");
  await expect(sourceInspection).toContainText("MPEG-1 Layer III (MP3)");
  await expect(sourceInspection).toContainText("192 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("ID3v2.4 tag");
  await expect(sourceInspection).toContainText("ID3 text frames (values not read)");
  await expect(sourceInspection).toContainText("Info frame index");
  await expect(sourceInspection).toContainText("4,254 bytes (max 4,874)");
  await expect(status).not.toContainText("Duration is estimated");

  await page.locator('[data-testid="file-input"]').setInputFiles(flacFixturePath);
  await expect(sourceInspection).toContainText("Native FLAC");
  await expect(sourceInspection).toContainText("129 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("16-bit");
  await expect(sourceInspection).toContainText("Vorbis comments");
  await expect(sourceInspection).toContainText("50 bytes (max 262,144)");
  await expect(status).toContainText("average file bitrate");

  await page.locator('[data-testid="file-input"]').setInputFiles(aiffFixturePath);
  await expect(sourceInspection).toContainText("AIFF");
  await expect(sourceInspection).toContainText("PCM (big-endian)");
  await expect(sourceInspection).toContainText("768 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("16-bit");
  await expect(sourceInspection).toContainText("Name");
  await expect(sourceInspection).toContainText("54 bytes (max 262,144)");

  await page.locator('[data-testid="file-input"]').setInputFiles(aacFixturePath);
  await expect(sourceInspection).toContainText("ADTS");
  await expect(sourceInspection).toContainText("AAC LC");
  await expect(sourceInspection).toContainText("268 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Stereo");
  await expect(sourceInspection).toContainText("234 bytes (max 874)");
  await expect(status).toContainText("estimated from up to 32 bounded ADTS frame headers");

  await page.locator('[data-testid="file-input"]').setInputFiles(oggFixturePath);
  await expect(sourceInspection).toContainText("Vorbis");
  await expect(sourceInspection).toContainText("96 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("Vorbis identification");
  await expect(sourceInspection).toContainText("Ogg text comments declared (values not shown)");
  await expect(sourceInspection).toContainText("9,036 bytes (max 72,123)");

  await page.locator('[data-testid="file-input"]').setInputFiles(opusFixturePath);
  await expect(sourceInspection).toContainText("Opus");
  await expect(sourceInspection).toContainText("155 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("OpusHead");
  await expect(sourceInspection).toContainText("Ogg text comments declared (values not shown)");
  await expect(sourceInspection).toContainText("67,726 bytes (max 72,123)");
  await expect(status).toContainText("average Ogg file bitrate");

  await page.locator('[data-testid="file-input"]').setInputFiles(amrFixturePath);
  await expect(sourceInspection).toContainText("AMR-NB storage");
  await expect(sourceInspection).toContainText("AMR-NB");
  await expect(sourceInspection).toContainText("12 kb/s");
  await expect(sourceInspection).toContainText("8,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("6,441 bytes (max 8,201)");
  await expect(status).toContainText("estimated from 201 frames");

  await page.locator('[data-testid="file-input"]').setInputFiles(m4aFixturePath);
  await expect(sourceInspection).toContainText("M4A / ISO-BMFF");
  await expect(sourceInspection).toContainText("AAC");
  await expect(sourceInspection).toContainText("125 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("User metadata box");
  // The M4A, MOV and video 3GP fixtures each add one 8-byte udta
  // child header for chapter detection. No metadata payload is read.
  await expect(sourceInspection).toContainText("1,130 bytes (max 65,536)");
  await expect(status).toContainText("encoded sample bytes");

  await page.locator('[data-testid="file-input"]').setInputFiles(alacFixturePath);
  await expect(sourceInspection).toContainText("ALAC");
  await expect(sourceInspection).toContainText("534 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Stereo");
  await expect(sourceInspection).toContainText("16-bit");
  await expect(sourceInspection).toContainText("788 bytes (max 65,536)");

  await page.locator('[data-testid="file-input"]').setInputFiles(amrWbFixturePath);
  await expect(sourceInspection).toContainText("3GP / ISO-BMFF");
  await expect(sourceInspection).toContainText("AMR-WB");
  await expect(sourceInspection).toContainText("24 kb/s");
  await expect(sourceInspection).toContainText("16,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("280 bytes (max 65,536)");
  await expect(status).toContainText("AMR codec mode");

  await page.locator('[data-testid="file-input"]').setInputFiles(wmaFixturePath);
  await expect(sourceInspection).toContainText("ASF");
  await expect(sourceInspection).toContainText("Windows Media Audio 2");
  await expect(sourceInspection).toContainText("320 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Stereo");
  await expect(sourceInspection).toContainText("Content description");
  await expect(sourceInspection).toContainText("Extended content description");
  await expect(sourceInspection).toContainText("326 bytes (max 65,536)");

  await page.locator('[data-testid="file-input"]').setInputFiles(movFixturePath);
  await expect(sourceInspection).toContainText("QuickTime / MOV");
  await expect(sourceInspection).toContainText("H.264/AVC");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("24.01 fps");
  await expect(sourceInspection).toContainText("Stream count");
  await expect(sourceInspection).toContainText("Stream 1 (Video)");
  await expect(sourceInspection).toContainText("Stream 2 (Audio)");
  await expect(sourceInspection).toContainText("AAC");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("1,852 bytes (max 65,536)");

  await page.locator('[data-testid="file-input"]').setInputFiles(threeGpFixturePath);
  await expect(sourceInspection).toContainText("3GP / ISO-BMFF");
  await expect(sourceInspection).toContainText("H.264/AVC");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("AAC");
  await expect(sourceInspection).toContainText("1,850 bytes (max 65,536)");

  await page.locator('[data-testid="file-input"]').setInputFiles(webmFixturePath);
  await expect(sourceInspection).toContainText("WebM");
  await expect(sourceInspection).toContainText("VP9");
  await expect(sourceInspection).toContainText("320×180");
  await expect(sourceInspection).toContainText("Opus");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("4,096 bytes (max 65,536)");

  if (existsSync(protectedMkvPath)) {
    await page.locator('[data-testid="file-input"]').setInputFiles(protectedMkvPath);
    await expect(sourceInspection).toContainText("Matroska");
    await expect(sourceInspection).toContainText("HEVC/H.265");
    await expect(sourceInspection).toContainText("1920×804");
    await expect(sourceInspection).toContainText("24.00 fps");
    await expect(sourceInspection).toContainText("Stream 1 (Video)");
    await expect(sourceInspection).toContainText("Stream 2 (Audio)");
    await expect(sourceInspection).toContainText("Stream 3 (Subtitle)");
    await expect(sourceInspection).toContainText("48,000 Hz");
    await expect(sourceInspection).toContainText("6 channels");
    await expect(sourceInspection).toContainText("SubRip subtitle");
    // The protected file's indexed inspection is bounded, but a more efficient
    // read plan must not be required to consume the entire allowance.
    const budget = sourceInspection.locator("dd").filter({ hasText: /^[\d,]+ bytes \(max 65,536\)$/ });
    await expect(budget).toHaveCount(1);
    const match = /^([\d,]+) bytes \(max 65,536\)$/.exec((await budget.textContent()) ?? "");
    expect(match).not.toBeNull();
    const actual = Number(match![1].replaceAll(",", ""));
    expect(actual).toBeGreaterThan(0);
    expect(actual).toBeLessThanOrEqual(65_536);
    await expect(status).toContainText("average whole-file rate");
  } else {
    test.info().annotations.push({
      type: "fixture",
      description: "test.mkv is an intentionally untracked local stress fixture",
    });
  }

  await page.locator('[data-testid="file-input"]').setInputFiles(flvFixturePath);
  await expect(sourceInspection).toContainText("FLV");
  await expect(sourceInspection).toContainText("H.264/AVC");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("24.00 fps");
  await expect(sourceInspection).toContainText("AAC");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("Script metadata");
  await expect(status).toContainText("FLV script metadata");

  await page.locator('[data-testid="file-input"]').setInputFiles(mpegTsFixturePath);
  await expect(sourceInspection).toContainText("MPEG transport stream");
  await expect(sourceInspection).toContainText("H.264/AVC");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("24.00 fps");
  await expect(sourceInspection).toContainText("AAC");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("PAT/PMT program map");
  await expect(sourceInspection).toContainText("131,072 bytes (max 131,072)");
  await expect(status).toContainText("head/tail PES timestamps");

  await page.locator('[data-testid="file-input"]').setInputFiles(aviFixturePath);
  await expect(sourceInspection).toContainText("AVI");
  await expect(sourceInspection).toContainText("MPEG-4 Part 2");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("24.00 fps");
  await expect(sourceInspection).toContainText("MP3");
  await expect(sourceInspection).toContainText("192 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("RIFF INFO metadata");
  await expect(sourceInspection).toContainText("394 bytes (max 262,144)");
  await expect(status).toContainText("movi payload is skipped");

  await page.locator('[data-testid="file-input"]').setInputFiles(ogvFixturePath);
  await expect(sourceInspection).toContainText("Ogg");
  await expect(sourceInspection).toContainText("Theora");
  await expect(sourceInspection).toContainText("640×360");
  await expect(sourceInspection).toContainText("24.00 fps");
  await expect(sourceInspection).toContainText("Vorbis");
  await expect(sourceInspection).toContainText("96 kb/s");
  await expect(sourceInspection).toContainText("48,000 Hz");
  await expect(sourceInspection).toContainText("Mono");
  await expect(sourceInspection).toContainText("133,120 bytes (max 133,120)");
  await expect(status).toContainText("final per-stream granules");
});

test("installed app shell loads offline without eagerly downloading engines", async () => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Big files. Small memory." }),
  ).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cachedPaths = await page.evaluate(async () => {
    const keys = await caches.keys();
    const requests = (
      await Promise.all(
        keys
          .filter((key) => key.startsWith("within-"))
          .map(async (key) => (await caches.open(key)).keys()),
      )
    ).flat();
    return requests.map((request) => new URL(request.url).pathname);
  });
  expect(cachedPaths).toContain("/");
  expect(cachedPaths).toContain("/manifest.webmanifest");
  expect(cachedPaths.some((pathname) => pathname.startsWith("/engines/"))).toBe(
    false,
  );

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test("cached VP9 media core performs a real conversion offline", async () => {
  test.setTimeout(120_000);
  const convert = async () => {
    await page.locator('[data-testid="file-input"]').setInputFiles(m2vFixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("m2v-to-webm-vp9");
    await page.locator('[data-testid="convert-button"]').click();
    await expect
      .poll(
        async () =>
          page.evaluate(() => window.__WITHIN_TEST__?.getState().jobState),
        { timeout: 60_000 },
      )
      .toBe("complete");
    const metrics = await page.evaluate(() => {
      const state = window.__WITHIN_TEST__!.getState();
      const selected = document.querySelector<HTMLInputElement>('[data-testid="file-input"]')?.files?.[0];
      return { ...state.metrics!, selectedBytes: selected?.size ?? 0 };
    });
    expect(metrics.selectedBytes).toBeGreaterThan(0);
    expect(metrics.mediaReadBytes).toBeGreaterThan(0);
    expect(metrics.inputBytes).toBe(Math.min(metrics.selectedBytes, metrics.mediaReadBytes!));
    const panel = page.locator(".progress-panel");
    await expect(panel.getByText("Read (includes rereads)", { exact: true })).toBeVisible();
    await expect(panel.getByText("100%", { exact: true })).toBeVisible();
    return page.evaluate(async () => {
      const state = window.__WITHIN_TEST__!.getState();
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(state.opfsName!);
      const file = await handle.getFile();
      const magic = Array.from(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
      await root.removeEntry(state.opfsName!);
      return { bytes: file.size, magic };
    });
  };
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("/?test=1");
  expect((await convert()).magic).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  const cachedVp9Paths = await page.evaluate(async () => {
    const keys = await caches.keys();
    return (
      await Promise.all(
        keys.map(async (key) =>
          (await (await caches.open(key)).keys()).map(
            (request) => new URL(request.url).pathname,
          ),
        ),
      )
    ).flat();
  });
  expect(cachedVp9Paths).toContain("/engines/remux/within-vp9.mjs");
  expect(cachedVp9Paths).toContain("/engines/remux/within-vp9.wasm");
  await page.reload();
  await expect
    .poll(
      async () =>
        page.evaluate(() => window.__WITHIN_TEST__?.getState().workerStatus),
      { timeout: 15_000 },
    )
    .toBe("ready");
  await context.setOffline(true);
  try {
    const result = await convert();
    expect(result.bytes).toBeGreaterThan(50_000);
    expect(result.magic).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
  } finally {
    await context.setOffline(false);
  }
});

test("cached direct destination writer converts while offline", async () => {
  const outputName = "sample.tsv";
  const convertDirect = async () => {
    await page.locator('[data-testid="file-input"]').setInputFiles(fixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("csv-to-tsv");
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await expect(page.getByRole("button", { name: new RegExp(outputName) })).toBeVisible();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(entryName);
      const text = await (await handle.getFile()).text();
      await root.removeEntry(entryName);
      return text;
    }, outputName);
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect(await convertDirect()).toContain("name\tnote\tcount");
  const writerCached = await page.evaluate(async () => {
    const requests = (
      await Promise.all(
        (await caches.keys())
          .filter((key) => key.startsWith("within-"))
          .map(async (key) => (await caches.open(key)).keys()),
      )
    ).flat();
    return requests.some((request) =>
      /\/assets\/direct-file-writer\.worker-[^/]+\.js$/.test(
        new URL(request.url).pathname,
      ),
    );
  });
  expect(writerCached).toBe(true);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await convertDirect()).toContain("name\tnote\tcount");
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(entryName).catch(() => {});
    }, outputName).catch(() => {});
  }
});

test("local timed-text picker retries cancelled selection and writes the exact selected track", async () => {
  const name = "synthetic-selected-track.mp4";
  const outputName = "reviewed-subtitle.vtt";
  const previous = "existing disposable destination";
  const storageName = `picker-timed-text-${randomUUID()}`;
  const input = Buffer.from(timedTextFixture.inputBase64, "base64");
  expect(input.byteLength).toBe(timedTextFixture.inputBytes);
  expect(createHash("sha256").update(input).digest("hex")).toBe(timedTextFixture.inputSha256);
  const view = await context.newPage();
  const unexpectedRequests: string[] = [];
  view.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== expectedOrigin || request.method() !== "GET" || request.postData() !== null ||
        request.url().includes(name) || request.url().includes(outputName)) {
      unexpectedRequests.push(request.method());
    }
  });
  const selectInput = () => view.getByTestId("file-input").setInputFiles({
    name, mimeType: "video/mp4", buffer: input,
  });
  const profile = view.getByTestId("format-select").locator('option[value="mp4-to-vtt"]');
  const convert = view.getByTestId("convert-button");
  const readOutput = () => view.evaluate(async ({ storageName, outputName }) => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle(storageName);
    const data = await (await directory.getFileHandle(outputName)).getFile();
    if (data.size > 4096) throw new Error("Synthetic picker output exceeds test bounds");
    return data.text();
  }, { storageName, outputName });

  try {
    await view.goto("/");
    await selectInput();
    await expect(view.getByTestId("format-select")).toBeVisible();
    await expect(profile).toHaveCount(0);
    await view.goto("/?timed-text-picker=1&fault=write&directory=1");
    await selectInput();
    await expect(profile).toHaveText(/local qualification/);
    expect(await view.evaluate(() => typeof window.__WITHIN_TEST__)).toBe("undefined");
    await view.getByTestId("format-select").selectOption("mp4-to-vtt");
    const tracks = view.getByTestId("timed-text-track-select");
    await expect(tracks.locator("option")).toHaveCount(3);
    await tracks.selectOption(String(timedTextFixture.trackId));
    await expect(convert).toBeDisabled();

    await view.evaluate(async ({ storageName, outputName, previous }) => {
      const root = await navigator.storage.getDirectory();
      const directory = await root.getDirectoryHandle(storageName, { create: true });
      const handle = await directory.getFileHandle(outputName, { create: true });
      const sentinel = await handle.createWritable();
      await sentinel.write(previous);
      await sentinel.close();
      let attempts = 0;
      Object.defineProperty(window, "showSaveFilePicker", {
        configurable: true,
        value: async (options?: { suggestedName?: string }) => {
          if (!options?.suggestedName?.endsWith(".vtt")) {
            throw new Error("The app did not suggest a WebVTT destination");
          }
          if (++attempts === 1) throw new DOMException("Picker cancelled", "AbortError");
          return handle;
        },
      });
    }, { storageName, outputName, previous });
    const picker = view.getByRole("button", { name: /Choose destination file/ });
    await picker.click();
    await expect(convert).toBeDisabled();
    expect(await readOutput()).toBe(previous);
    await picker.click();
    await expect(view.getByRole("button", { name: new RegExp(outputName) })).toBeVisible();
    await convert.click();
    await expect(convert).toHaveText(/Convert again/, { timeout: 25_000 });
    expect(await readOutput()).toBe(timedTextFixture.expectedVtt);
    expect(unexpectedRequests).toEqual([]);
    expect(await view.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      for await (const [name] of root.entries()) {
        if (/^within-(?:test|stage)-mp4-to-vtt/.test(name)) return true;
      }
      return false;
    })).toBe(false);
  } finally {
    try {
      await view.evaluate(async name => {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(name, { recursive: true }).catch(error => {
          if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
        });
      }, storageName);
    } finally {
      await view.close();
    }
  }
});

for (const delayedAt of ["picker return", "destination validation", "start preflight"] as const) {
  test(`a stale ${delayedAt} cannot attach or write an obsolete destination`, async () => {
    const view = await context.newPage();
    const directoryName = `within-destination-race-${randomUUID()}`;
    const oldName = "obsolete.tsv", newName = "selected.tsv", original = "disposable marker";
    const fileInput = view.getByTestId("file-input"), format = view.getByTestId("format-select");
    const choose = view.getByRole("button", { name: /Choose destination file/ });
    const convert = view.getByTestId("convert-button");
    try {
      await view.goto("/");
      await expect(view.getByText("Conversion worker running", { exact: true })).toHaveClass("yes");
      await fileInput.setInputFiles(fixturePath);
      await format.selectOption("csv-to-tsv");
      await view.evaluate(async ({ directoryName, oldName, newName, original, delayedAt }) => {
        const root = await navigator.storage.getDirectory();
        const directory = await root.getDirectoryHandle(directoryName, { create: true });
        const obsolete = await directory.getFileHandle(oldName, { create: true });
        const replacement = await directory.getFileHandle(newName, { create: true });
        const writer = await obsolete.createWritable();
        await writer.write(original);
        await writer.close();
        const file = await obsolete.getFile();
        let reads = 0, attempts = 0;
        const hold = <T>(value: T) => new Promise<T>(resolve => {
          window.__withinDelayedDestination = {
            pending: true,
            release() { this.pending = false; resolve(value); },
            readCount: () => reads,
          };
        });
        Object.defineProperty(obsolete, "getFile", { value: () => {
          reads++;
          if (delayedAt === "destination validation" || (delayedAt === "start preflight" && reads === 2)) return hold(file);
          return Promise.resolve(file);
        } });
        Object.defineProperty(window, "showSaveFilePicker", {
          configurable: true,
          value: () => {
            if (++attempts !== 1) return Promise.resolve(replacement);
            return delayedAt === "picker return" ? hold(obsolete) : Promise.resolve(obsolete);
          },
        });
      }, { directoryName, oldName, newName, original, delayedAt });
      await choose.click();
      if (delayedAt === "start preflight") {
        await expect(view.getByRole("button", { name: new RegExp(oldName) })).toBeVisible();
        await convert.click();
      }
      await view.waitForFunction(() => window.__withinDelayedDestination?.pending === true);
      if (delayedAt === "destination validation") {
        await format.selectOption("csv-to-json");
      } else {
        await fileInput.setInputFiles({
          name: "different-source.csv", mimeType: "text/csv", buffer: Buffer.from("name,count\nnew,7\n"),
        });
        await expect(view.getByText("different-source.csv", { exact: true })).toBeVisible();
      }
      const reads = await view.evaluate(async () => {
        const held = window.__withinDelayedDestination;
        if (!held?.pending) throw new Error("The test never held a picker or preflight reply");
        held.release();
        // Flush the resolved promise and React's commit without assuming a
        // fixed browser or storage speed.
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        return held.readCount();
      });
      expect(reads).toBe(delayedAt === "picker return" ? 0 : delayedAt === "destination validation" ? 1 : 2);
      await expect(choose).toBeVisible();
      await expect(convert).toBeDisabled();
      await format.selectOption("csv-to-tsv");
      await choose.click();
      await expect(view.getByRole("button", { name: new RegExp(newName) })).toBeVisible();
      await convert.click();
      await expect(convert).toHaveText(/Convert again/);
      const results = await view.evaluate(async ({ directoryName, oldName, newName }) => {
        const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(directoryName);
        const texts = [];
        for (const name of [oldName, newName]) {
          const item = await (await directory.getFileHandle(name)).getFile();
          if (item.size > 512) throw new Error("Unexpected test output size");
          texts.push(await item.text());
        }
        return texts;
      }, { directoryName, oldName, newName });
      expect(results[0]).toBe(original);
      expect(results[1]).toBe(delayedAt === "destination validation"
        ? "name\tnote\tcount\r\nalpha\t\"comma, quote \"\"and\"\" newline\ninside\"\t2\r\nβeta\tUnicode survives\t3\r\n"
        : "name\tcount\r\nnew\t7\r\n");
    } finally {
      try {
        await view.evaluate(async name => {
          await (await navigator.storage.getDirectory()).removeEntry(name, { recursive: true }).catch(error => {
            if (!(error instanceof DOMException) || error.name !== "NotFoundError") throw error;
          });
        }, directoryName);
      } finally { await view.close(); }
    }
  });
}

test("cached TAR-to-7Z engine converts offline and removes scratch", async () => {
  const outputName = "sample.7z";
  const convertTarDirect = async () => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page
      .locator('[data-testid="file-input"]')
      .setInputFiles(tarFixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("tar-to-sevenzip");
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(entryName);
      const file = await handle.getFile();
      const magic = Array.from(
        new Uint8Array(await file.slice(0, 6).arrayBuffer()),
      );
      const leftovers: string[] = [];
      for await (const [name] of root.entries()) {
        if (name.startsWith("within-sevenzip-scratch-")) leftovers.push(name);
      }
      await root.removeEntry(entryName);
      return { bytes: file.size, magic, leftovers };
    }, outputName);
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect((await convertTarDirect()).magic).toEqual([
    0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c,
  ]);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    const result = await convertTarDirect();
    expect(result.bytes).toBeGreaterThan(32);
    expect(result.magic).toEqual([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    expect(result.leftovers).toEqual([]);
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(entryName).catch(() => {});
      for await (const [name] of root.entries()) {
        if (name.startsWith("within-sevenzip-scratch-")) {
          await root.removeEntry(name).catch(() => {});
        }
      }
    }, outputName).catch(() => {});
  }
});

test("cached compressed-TAR and ZIP pipelines convert to 7Z offline", async () => {
  const routes = [
    { fixture: tarGzFixturePath, profileId: "tar-gz-to-sevenzip" },
    { fixture: tarBz2FixturePath, profileId: "tar-bz2-to-sevenzip" },
    { fixture: tarXzFixturePath, profileId: "tar-xz-to-sevenzip" },
    { fixture: zipFixturePath, profileId: "zip-to-sevenzip" },
  ] as const;
  const outputName = "sample.7z";

  const convertDirect = async (route: (typeof routes)[number]) => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page.locator('[data-testid="file-input"]').setInputFiles(route.fixture);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption(route.profileId);
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(entryName);
      const file = await handle.getFile();
      const magic = Array.from(
        new Uint8Array(await file.slice(0, 6).arrayBuffer()),
      );
      const leftovers: string[] = [];
      for await (const [name] of root.entries()) {
        if (name.startsWith("within-sevenzip-scratch-")) leftovers.push(name);
      }
      await root.removeEntry(entryName);
      return { bytes: file.size, magic, leftovers };
    }, outputName);
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  for (const route of routes) {
    expect((await convertDirect(route)).magic).toEqual([
      0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c,
    ]);
  }

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    for (const route of routes) {
      const result = await convertDirect(route);
      expect(result.bytes).toBeGreaterThan(32);
      expect(result.magic).toEqual([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
      expect(result.leftovers).toEqual([]);
    }
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(entryName).catch(() => {});
      for await (const [name] of root.entries()) {
        if (name.startsWith("within-sevenzip-scratch-")) {
          await root.removeEntry(name).catch(() => {});
        }
      }
    }, outputName).catch(() => {});
  }
});

test("cached compressed TAR transcoding pipelines convert offline", async () => {
  test.setTimeout(120_000);
  const routes = [
    {
      fixture: tarGzFixturePath,
      profileId: "tar-gz-to-tar-bz2",
      outputName: "sample.tar.bz2",
      signature: [0x42, 0x5a, 0x68],
    },
    {
      fixture: tarGzFixturePath,
      profileId: "tar-gz-to-tar-xz",
      outputName: "sample.tar.xz",
      signature: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00],
    },
    {
      fixture: tarBz2FixturePath,
      profileId: "tar-bz2-to-tar-gz",
      outputName: "sample.tar.gz",
      signature: [0x1f, 0x8b],
    },
    {
      fixture: tarBz2FixturePath,
      profileId: "tar-bz2-to-tar-xz",
      outputName: "sample.tar.xz",
      signature: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00],
    },
    {
      fixture: tarXzFixturePath,
      profileId: "tar-xz-to-tar-gz",
      outputName: "sample.tar.gz",
      signature: [0x1f, 0x8b],
    },
    {
      fixture: tarXzFixturePath,
      profileId: "tar-xz-to-tar-bz2",
      outputName: "sample.tar.bz2",
      signature: [0x42, 0x5a, 0x68],
    },
  ] as const;

  const convertDirect = async (route: (typeof routes)[number]) => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page.locator('[data-testid="file-input"]').setInputFiles(route.fixture);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption(route.profileId);
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async ({ outputName, signatureBytes }) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(outputName);
      const file = await handle.getFile();
      const signature = Array.from(
        new Uint8Array(await file.slice(0, signatureBytes).arrayBuffer()),
      );
      await root.removeEntry(outputName);
      return { bytes: file.size, signature };
    }, { outputName: route.outputName, signatureBytes: route.signature.length });
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  for (const route of routes) {
    expect((await convertDirect(route)).signature).toEqual(route.signature);
  }

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    for (const route of routes) {
      const result = await convertDirect(route);
      expect(result.bytes).toBeGreaterThan(100);
      expect(result.signature).toEqual(route.signature);
    }
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (names) => {
      const root = await navigator.storage.getDirectory();
      for (const name of names) {
        await root.removeEntry(name).catch(() => {});
      }
    }, routes.map((route) => route.outputName)).catch(() => {});
  }
});

test("cached raw compression transcoding pipelines convert offline", async () => {
  test.setTimeout(120_000);
  const routes = [
    { fixture: gzipFixturePath, profileId: "gzip-to-bzip2", outputName: "sample.txt.bz2", signature: [0x42, 0x5a, 0x68] },
    { fixture: gzipFixturePath, profileId: "gzip-to-xz", outputName: "sample.txt.xz", signature: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] },
    { fixture: bzip2FixturePath, profileId: "bzip2-to-gzip", outputName: "sample.txt.gz", signature: [0x1f, 0x8b] },
    { fixture: bzip2FixturePath, profileId: "bzip2-to-xz", outputName: "sample.txt.xz", signature: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] },
    { fixture: xzFixturePath, profileId: "xz-to-gzip", outputName: "sample.txt.gz", signature: [0x1f, 0x8b] },
    { fixture: xzFixturePath, profileId: "xz-to-bzip2", outputName: "sample.txt.bz2", signature: [0x42, 0x5a, 0x68] },
  ] as const;

  const convertDirect = async (route: (typeof routes)[number]) => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page.locator('[data-testid="file-input"]').setInputFiles(route.fixture);
    await page.locator('[data-testid="format-select"]').selectOption(route.profileId);
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async ({ outputName, signatureBytes }) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(outputName);
      const file = await handle.getFile();
      const signature = Array.from(
        new Uint8Array(await file.slice(0, signatureBytes).arrayBuffer()),
      );
      await root.removeEntry(outputName);
      return { bytes: file.size, signature };
    }, { outputName: route.outputName, signatureBytes: route.signature.length });
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  for (const route of routes) {
    expect((await convertDirect(route)).signature).toEqual(route.signature);
  }

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    for (const route of routes) {
      const result = await convertDirect(route);
      expect(result.bytes).toBeGreaterThan(100);
      expect(result.signature).toEqual(route.signature);
    }
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (names) => {
      const root = await navigator.storage.getDirectory();
      for (const name of names) await root.removeEntry(name).catch(() => {});
    }, routes.map((route) => route.outputName)).catch(() => {});
  }
});

test("cached TAR.XZ-to-ZIP pipeline converts offline", async () => {
  const outputName = "sample.zip";
  const convertTarXzDirect = async () => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page
      .locator('[data-testid="file-input"]')
      .setInputFiles(tarXzFixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("tar-xz-to-zip");
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(entryName);
      const file = await handle.getFile();
      const signature = Array.from(
        new Uint8Array(await file.slice(0, 4).arrayBuffer()),
      );
      await root.removeEntry(entryName);
      return { bytes: file.size, signature };
    }, outputName);
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect((await convertTarXzDirect()).signature).toEqual([
    0x50, 0x4b, 0x03, 0x04,
  ]);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    const result = await convertTarXzDirect();
    expect(result.bytes).toBeGreaterThan(100);
    expect(result.signature).toEqual([0x50, 0x4b, 0x03, 0x04]);
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(entryName).catch(() => {});
    }, outputName).catch(() => {});
  }
});

test("cached ZIP-to-TAR.XZ pipeline converts offline", async () => {
  const outputName = "sample.tar.xz";
  const convertZipDirect = async () => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page.locator('[data-testid="file-input"]').setInputFiles(zipFixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption("zip-to-tar-xz");
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(entryName);
      const file = await handle.getFile();
      const signature = Array.from(
        new Uint8Array(await file.slice(0, 6).arrayBuffer()),
      );
      await root.removeEntry(entryName);
      return { bytes: file.size, signature };
    }, outputName);
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect((await convertZipDirect()).signature).toEqual([
    0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00,
  ]);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    const result = await convertZipDirect();
    expect(result.bytes).toBeGreaterThan(100);
    expect(result.signature).toEqual([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]);
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (entryName) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(entryName).catch(() => {});
    }, outputName).catch(() => {});
  }
});

test("cached 7Z-to-compressed-TAR pipelines convert offline", async () => {
  const routes = [
    {
      profileId: "sevenzip-to-tar-bz2",
      outputName: "sample.tar.bz2",
      signature: [0x42, 0x5a, 0x68],
    },
    {
      profileId: "sevenzip-to-tar-xz",
      outputName: "sample.tar.xz",
      signature: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00],
    },
  ] as const;

  const convertDirect = async (route: (typeof routes)[number]) => {
    await expect(
      page.getByRole("heading", { name: "Big files. Small memory." }),
    ).toBeVisible();
    await page
      .locator('[data-testid="file-input"]')
      .setInputFiles(sevenZipFixturePath);
    await page
      .locator('[data-testid="format-select"]')
      .selectOption(route.profileId);
    await page.getByRole("button", { name: /Choose destination file/ }).click();
    await page.locator('[data-testid="convert-button"]').click();
    await expect(page.locator('[data-testid="convert-button"]')).toHaveText(
      /Convert again/,
      { timeout: 45_000 },
    );
    return page.evaluate(async ({ outputName, signatureBytes }) => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(outputName);
      const file = await handle.getFile();
      const signature = Array.from(
        new Uint8Array(
          await file.slice(0, signatureBytes).arrayBuffer(),
        ),
      );
      await root.removeEntry(outputName);
      return { bytes: file.size, signature };
    }, { outputName: route.outputName, signatureBytes: route.signature.length });
  };

  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  for (const route of routes) {
    expect((await convertDirect(route)).signature).toEqual(route.signature);
  }

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    for (const route of routes) {
      const result = await convertDirect(route);
      expect(result.bytes).toBeGreaterThan(100);
      expect(result.signature).toEqual(route.signature);
    }
  } finally {
    await context.setOffline(false);
    await page.evaluate(async (names) => {
      const root = await navigator.storage.getDirectory();
      for (const name of names) {
        await root.removeEntry(name).catch(() => {});
      }
    }, routes.map((route) => route.outputName)).catch(() => {});
  }
});

test("static codec assets preserve cross-origin isolation for pthread workers", async () => {
  const response = await page.request.get("/engines/remux/within-remux.mjs");
  expect(response.ok()).toBe(true);
  expect(response.headers()["cross-origin-embedder-policy"]).toBe(
    "require-corp",
  );
  expect(response.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(response.headers()["cross-origin-resource-policy"]).toBe("same-origin");
});
