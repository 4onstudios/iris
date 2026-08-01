import {
  estimateContextEntryTokens,
  getContextEntryKind,
  getContextPreviewSource,
  stripContextPreviewFields,
} from "../src/containers/chat/contextEntry";

describe("chat context entry helpers", () => {
  it("detects folder, image, and file entries", () => {
    expect(getContextEntryKind({ type: "folder" })).toBe("folder");
    expect(getContextEntryKind({ type: "image" })).toBe("image");
    expect(getContextEntryKind({ type: "image/png" })).toBe("image");
    expect(getContextEntryKind({ type: "text/plain" })).toBe("file");
  });

  it("prefers preview sources over raw paths for images", () => {
    expect(
      getContextPreviewSource({
        type: "image/png",
        imageDataUrl: "data:image/png;base64,AAAA",
        previewUrl: "blob:preview",
        path: "/workspace/chart.png",
      }),
    ).toBe("data:image/png;base64,AAAA");

    expect(
      getContextPreviewSource({
        type: "image/png",
        previewUrl: "blob:preview",
        path: "/workspace/chart.png",
      }),
    ).toBe("blob:preview");

    expect(
      getContextPreviewSource({
        type: "image/png",
        path: "/workspace/chart.png",
      }),
    ).toBeNull();
  });

  it("estimates image and file tokens from content, image data, or size", () => {
    expect(estimateContextEntryTokens({ content: "abcd" })).toBe(1);
    expect(estimateContextEntryTokens({ imageDataUrl: "data:image/png;base64,AAAA" })).toBeGreaterThan(0);
    expect(estimateContextEntryTokens({ size: 4000 })).toBe(1000);
  });

  it("strips preview-only fields before persistence", () => {
    expect(
      stripContextPreviewFields({
        name: "chart.png",
        path: "blob:preview",
        previewUrl: "blob:preview",
      }),
    ).toEqual({
      name: "chart.png",
      path: "blob:preview",
    });
  });
});
