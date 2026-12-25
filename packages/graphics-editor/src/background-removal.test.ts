import { describe, expect, it, vi } from "vitest";
import { removeImageBackground } from "./background-removal";

describe("background removal client", () => {
  it("reads the selected image, posts PNG bytes, and returns a data URL", async () => {
    const source = new Blob([Uint8Array.from([1, 2, 3])], { type: "image/png" });
    const cutout = new Blob([Uint8Array.from([137, 80, 78, 71])], { type: "image/png" });
    const fetchImage = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(source, { status: 200 }))
      .mockResolvedValueOnce(new Response(cutout, { status: 200 }));

    const result = await removeImageBackground(
      "http://render.test/",
      "data:image/png;base64,AAAA",
      fetchImage,
    );

    expect(result).toBe(`data:image/png;base64,${btoa("\u0089PNG")}`);
    expect(fetchImage).toHaveBeenNthCalledWith(1, "data:image/png;base64,AAAA");
    expect(fetchImage).toHaveBeenNthCalledWith(
      2,
      "http://render.test/cutout",
      expect.objectContaining({ method: "POST", body: source }),
    );
  });

  it("surfaces the render host error", async () => {
    const fetchImage = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(new Blob(["image"], { type: "image/png" }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "model unavailable" }), {
          status: 503,
          headers: { "content-type": "application/json" },
        }),
      );
    await expect(
      removeImageBackground("http://render.test", "data:image/png;base64,AAAA", fetchImage),
    ).rejects.toThrow("model unavailable");
  });
});
