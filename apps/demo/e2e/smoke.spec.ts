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

  // Open Tools menu and add a rectangle, then drag the title layer and undo the drag.
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ Rectangle", exact: true }).click();
  await expect.poll(async () => (await documentJson(page)).layers.length).toBe(2);

  // Verify zoom controls work on the viewport.
  const zoomBefore = await page.locator(".ge-zoom-readout").textContent();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.locator(".ge-zoom-readout")).not.toHaveText(zoomBefore ?? "");
  await page.getByRole("button", { name: "Fit", exact: true }).click();

  // Verify right-click on the canvas opens the Canvas actions context menu.
  const box = (await artboard.boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + 20, { button: "right" });
  await expect(page.getByRole("menu", { name: "Canvas actions" })).toBeVisible();
  await page.keyboard.press("Escape");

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

test("2D editor opens and closes the embedded 3D workspace", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ 3D View", exact: true }).click();
  await page.getByRole("button", { name: "Edit 3D World", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "3D world editor" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("canvas")).toHaveCount(2);
  await dialog.getByText("+ Add Mesh", { exact: true }).click();
  await dialog.getByRole("button", { name: "Add sphere", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Sphere", exact: true })).toBeVisible();
  await dialog.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: "embedded-texture.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='2' height='2'/>"),
  });
  await expect
    .poll(async () =>
      (await documentJson(page)).assets.some(
        (asset: { name: string }) => asset.name === "embedded-texture.svg",
      ),
    )
    .toBe(true);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await documentJson(page)).worlds3d?.[0].meshes.length).toBe(2);
  await page.getByRole("button", { name: "Create new 3D World", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(async () => (await documentJson(page)).worlds3d?.length).toBe(2);
  expect(errors).toEqual([]);
});

test("3D workspace modeling and unified history work", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=3d");

  await expect(page.locator("canvas")).toHaveCount(2);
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
  const canvas = (await page.locator("canvas").first().boundingBox())!;
  // The box sits in the middle of the default editor view.
  await page.mouse.click(canvas.x + canvas.width * 0.54, canvas.y + canvas.height * 0.48);
  await page.getByRole("button", { name: "Extrude", exact: true }).click();
  expect((await boxMesh()).geometry.vertices.length).toBeGreaterThan(before);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect((await boxMesh()).geometry.vertices.length).toBe(before);

  await page.getByRole("button", { name: "Faces", exact: true }).click();
  await page.mouse.click(canvas.x + canvas.width * 0.54, canvas.y + canvas.height * 0.48);
  await page.getByRole("button", { name: "Extract", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(3);

  // Object changes share the same reversible world history as mesh edits.
  await page.getByText("+ Add Mesh", { exact: true }).click();
  await page.getByRole("button", { name: "Add torus", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(3);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(4);

  await page.getByRole("button", { name: "Torus", exact: true }).click();
  await page.getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect.poll(async () => (await world()).meshes.length).toBe(5);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await world()).meshes.length).toBe(4);

  await page.getByRole("button", { name: "Torus", exact: true }).click();
  await page.getByRole("button", { name: "+ Material", exact: true }).click();
  await page.getByLabel("Material editor").selectOption({ label: "Material 1" });
  await page.getByRole("combobox", { name: "Base texture" }).selectOption({ label: "Demo grid texture" });
  await expect.poll(async () => (await world()).materials[0]?.textureAssetId).toBe("demo-grid-texture");
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: "3d-texture.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='2' height='2'/>"),
  });
  await expect.poll(async () => (await world()).materials[0]?.textureAssetId).toContain("3d-texture.svg");
  const torusMesh = async () =>
    (await world()).meshes.find((mesh: { name?: string }) => mesh.name === "Torus");
  const uvBeforeProjection = (await torusMesh()).geometry.uv;
  await page.getByText("UV editor", { exact: true }).click();
  await page.getByLabel("UV projection").selectOption("spherical");
  await expect.poll(async () => (await torusMesh()).geometry.uv).not.toEqual(uvBeforeProjection);
  await expect(page.getByLabel("UV island preview")).toBeVisible();
  await page.getByRole("button", { name: "+ Material", exact: true }).click();
  await page.getByRole("button", { name: "box", exact: true }).click();
  await page.getByRole("checkbox", { name: "Use Material 1 slot" }).check();
  await page.getByRole("checkbox", { name: "Use Material 2 slot" }).check();
  await page.getByRole("button", { name: "Faces", exact: true }).click();
  await page.mouse.click(canvas.x + canvas.width * 0.54, canvas.y + canvas.height * 0.48);
  await page.getByLabel("Face material slot").selectOption("1");
  await page.getByRole("button", { name: "Assign material", exact: true }).click();
  await expect.poll(async () => (await boxMesh()).geometry.faceMaterials?.includes(1)).toBe(true);

  await page.getByRole("button", { name: "Shadows", exact: true }).click();
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.getByRole("button", { name: "Front", exact: true }).click();
  await page.getByRole("button", { name: /directional · key/ }).click();
  await expect(page.getByRole("button", { name: "Delete light", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit World Animation", exact: true }).click();
  const timeline = page.getByRole("region", { name: "World timeline" });
  await timeline.getByLabel("World timeline target type").selectOption("light");
  await timeline.getByLabel("World timeline target", { exact: true }).selectOption("key");
  await timeline.getByLabel("World timeline property").selectOption("intensity");
  await timeline.getByRole("button", { name: "+ Add track", exact: true }).click();
  await timeline.getByRole("button", { name: "+ keyframe", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await world()).timeline?.tracks.find(
          (track: { targetType: string; property: string }) =>
            track.targetType === "light" && track.property === "intensity",
        )?.keyframes.length,
    )
    .toBe(1);
  await page.getByRole("button", { name: "◆ Keyframe intensity", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await world()).timeline?.tracks.find(
          (track: { targetType: string; property: string }) =>
            track.targetType === "light" && track.property === "intensity",
        )?.keyframes.length,
    )
    .toBe(1);
  await timeline.getByLabel("World timeline scrubber").fill("1");
  await timeline.getByRole("button", { name: "▶", exact: true }).click();
  await expect
    .poll(async () => timeline.getByText(/s \/ 10\.00s/).textContent())
    .not.toContain("1.00s / 10.00s");
  await page.getByText("Import / Export", { exact: true }).click();
  const glbDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export GLB", exact: true }).click();
  const glb = await glbDownload;
  const glbPath = await glb.path();
  expect(glbPath).toBeTruthy();
  await page.getByLabel("Import GLB/glTF").setInputFiles(glbPath!);
  await expect.poll(async () => (await world()).meshes.length).toBeGreaterThan(0);
  await expect
    .poll(async () =>
      (await world()).materials?.some((material: { textureAssetId?: string }) =>
        Boolean(material.textureAssetId),
      ),
    )
    .toBe(true);
  const wegraDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .wegra3d", exact: true }).click();
  const wegra = await wegraDownload;
  expect(await wegra.path()).toBeTruthy();

  expect(errors).toEqual([]);
});

test("image panel picks and uploads assets from mocked hosts", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d");
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ Image", exact: true }).click();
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

test("2D 3D-view rendering reuses one shared offscreen WebGL context", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d&mode=motion");
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ 3D View", exact: true }).click();
  await expect(page.locator("img[alt='']")).toHaveCount(1);
  const offscreen = page.locator("body > div:not(#root) canvas");
  await expect(offscreen).toHaveCount(1);
  const timeline = page.getByRole("region", { name: "Scene timeline" });
  for (let index = 0; index < 3; index++)
    await timeline.getByRole("button", { name: "▶", exact: true }).click();
  await expect(offscreen).toHaveCount(1);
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
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ Image", exact: true }).click();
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
  await page.getByRole("button", { name: "Tools menu" }).click();
  await page.getByRole("button", { name: "＋ Rectangle", exact: true }).click();
  await expect.poll(async () => (await documentJson(page)).layers.length).toBe(2);
  expect(errors).toEqual([]);
});

test("2D animations support In/Out presets and draggable timeline clips", async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto("/?editor=2d&mode=motion");

  // Select the default title layer so the Animations inspector appears.
  const artboard = page.locator(".ge-artboard");
  await expect(artboard).toBeVisible();
  await artboard.getByText("Hello graphics editor").click({ force: true });

  // Verify at least 10 basic animation presets are offered and pick an In + Out animation.
  const inSelect = page.locator('select[aria-label="in animation preset"]');
  await expect(inSelect).toBeVisible();
  const optionCount = await inSelect.locator("option").count();
  expect(optionCount).toBeGreaterThanOrEqual(11); // None + >=10 basic animations
  await inSelect.selectOption("slide-up");

  await page.getByRole("tab", { name: /^Out/ }).click();
  await page.locator('select[aria-label="out animation preset"]').selectOption("zoom-out");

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
