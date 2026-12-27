import { expect, test, type Page } from "@playwright/test";

/** Collects uncaught page errors and console errors, ignoring GPU driver noise from software WebGL. */
function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
  page.on("console", message => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/GL Driver Message|GroupMarkerNotSet|swiftshader/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

const documentJson = async (page: Page) =>
  JSON.parse((await page.locator("details pre").textContent()) ?? "{}");

test("2D editor loads and edits a layer", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");

  const artboard = page.locator(".ge-artboard");
  await expect(artboard).toBeVisible();
  await expect(artboard.getByText("Hello graphics editor")).toBeVisible();

  // Add a rectangle, then drag the title layer and undo the drag.
  await page.locator(".ge-toolbar button", { hasText: "Rectangle" }).first().click();
  await expect.poll(async () => (await documentJson(page)).layers.length).toBe(2);

  const box = (await artboard.boundingBox())!;
  const scale = box.width / 1920;
  const start = { x: box.x + 400 * scale, y: box.y + 340 * scale };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 50, start.y + 25, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(
      async () => (await documentJson(page)).layers.find((layer: { id: string }) => layer.id === "title")?.x,
    )
    .toBeGreaterThan(160);

  await page.getByRole("button", { name: /Undo/ }).first().click();
  await expect
    .poll(
      async () => (await documentJson(page)).layers.find((layer: { id: string }) => layer.id === "title")?.x,
    )
    .toBe(160);

  expect(errors).toEqual([]);
});

test("3D workspace loads, selects and extrudes", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=3d");

  await expect(page.locator("canvas")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "box", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Select the sphere from the scene list, then back to the box and extrude one of its faces.
  await page.getByRole("button", { name: "sphere", exact: true }).click();
  await expect(page.getByRole("button", { name: "sphere", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "box", exact: true }).click();

  const world = async () => JSON.parse((await page.locator("details pre").textContent()) ?? "{}");
  const boxMesh = async () => (await world()).meshes.find((mesh: { id: string }) => mesh.id === "box");
  const before = (await boxMesh()).geometry.vertices.length;

  await page.getByRole("button", { name: "Faces", exact: true }).click();
  const canvas = (await page.locator("canvas").boundingBox())!;
  // The box sits in the middle of the default editor view.
  await page.mouse.click(canvas.x + canvas.width * 0.54, canvas.y + canvas.height * 0.48);
  await page.getByRole("button", { name: "Extrude", exact: true }).click();
  expect((await boxMesh()).geometry.vertices.length).toBeGreaterThan(before);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await boxMesh()).geometry.vertices.length).toBe(before);

  expect(errors).toEqual([]);
});

test("image panel picks and uploads assets from mocked hosts", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");
  await page.locator(".ge-toolbar button", { hasText: "Image" }).first().click();
  await page.getByRole("button", { name: "Choose image" }).click();
  await page.getByRole("button", { name: "Demo landscape" }).click();
  await expect
    .poll(
      async () =>
        (await documentJson(page)).layers.find((layer: { type: string }) => layer.type === "image").src,
    )
    .toContain("data:image/svg+xml");

  const upload = page.locator('input[type="file"][accept="image/*"]');
  await upload.setInputFiles({
    name: "uploaded.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='2' height='2'/>"),
  });
  await expect
    .poll(
      async () =>
        (await documentJson(page)).layers.find((layer: { type: string }) => layer.type === "image").src,
    )
    .toContain("data:image/svg+xml;base64");
  await expect
    .poll(async () =>
      (await documentJson(page)).assets.some((asset: { name: string }) => asset.name === "uploaded.svg"),
    )
    .toBe(true);
  await page.getByRole("button", { name: /Undo/ }).first().click();
  await expect
    .poll(async () =>
      (await documentJson(page)).assets.some((asset: { name: string }) => asset.name === "uploaded.svg"),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test("image panel uses the render host for background removal", async ({ page }) => {
  test.skip(!process.env.VITE_RENDER_URL, "set VITE_RENDER_URL to show background removal");
  const errors = trackErrors(page);
  const transparentPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  await page.route("**/cutout", route =>
    route.fulfill({ status: 200, contentType: "image/png", body: transparentPng }),
  );
  await page.goto("/?editor=2d");
  await page.locator(".ge-toolbar button", { hasText: "Image" }).first().click();
  await page.getByRole("button", { name: "Choose image" }).click();
  await page.getByRole("button", { name: "Demo landscape" }).click();
  await page.getByRole("button", { name: "Remove background" }).click();
  await expect
    .poll(
      async () =>
        (await documentJson(page)).layers.find((layer: { type: string }) => layer.type === "image").src,
    )
    .toContain("data:image/png;base64");
  await page.getByRole("button", { name: "Export PNG" }).click();
  await expect(page.locator("img[alt='Exported PNG']")).toBeVisible();
  expect(errors).toEqual([]);
});

test("editor remains usable when the mocked media library is offline", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d&media-library=offline");
  await expect(page.getByRole("alert")).toContainText("media library is unavailable");
  await page.locator(".ge-toolbar button", { hasText: "Rectangle" }).first().click();
  await expect.poll(async () => (await documentJson(page)).layers.length).toBe(2);
  expect(errors).toEqual([]);
});

test("2D animations support In/Out presets and draggable timeline clips", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");

  // Select the default title layer so the Animations inspector appears.
  const artboard = page.locator(".ge-artboard");
  await expect(artboard).toBeVisible();
  await artboard.getByText("Hello graphics editor").click();

  // Verify at least 10 basic animation presets are offered and pick an In + Out animation.
  const inSelect = page.getByLabel("in animation preset");
  await expect(inSelect).toBeVisible();
  const optionCount = await inSelect.locator("option").count();
  expect(optionCount).toBeGreaterThanOrEqual(11); // None + >=10 basic animations
  await inSelect.selectOption("slide-up");

  await page.getByRole("tab", { name: /^Out/ }).click();
  await page.getByLabel("out animation preset").selectOption("zoom-out");

  await expect.poll(async () => (await documentJson(page)).layers[0].animations?.in?.preset).toBe("slide-up");
  await expect
    .poll(async () => (await documentJson(page)).layers[0].animations?.out?.preset)
    .toBe("zoom-out");

  // Add a clip for the title layer and drag it right on the timeline lane.
  const lane = page.locator(".ge-clip-lane").first();
  await lane.getByRole("button", { name: "+ clip" }).click();
  await expect.poll(async () => (await documentJson(page)).timeline.clips.length).toBe(1);

  const moveHandle = lane.locator(".ge-clip-move-handle");
  const handleBox = (await moveHandle.boundingBox())!;
  const beforeStart = (await documentJson(page)).timeline.clips[0].start;
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 80, handleBox.y + handleBox.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await documentJson(page)).timeline.clips[0].start)
    .toBeGreaterThan(beforeStart);

  expect(errors).toEqual([]);
});
