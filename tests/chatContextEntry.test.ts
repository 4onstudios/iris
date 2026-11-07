import {
  estimateContextEntryTokens,
  getContextEntryKind,
  getContextPreviewSource,
  stripContextPreviewFields,
} from "../src/containers/chat/contextEntry";
import {
  buildContextFilePayload,
  getContextFileReference,
} from "../src/containers/chat/contextFiles";
import { resolveAttachmentPreviewUrl } from "../src/containers/chat/useChatConversationController";

describe("chat context entry helpers", () => {
  it.each(["/workspace/photo.png", "C:\\workspace\\photo.png", "\\\\server\\share\\photo.png"])(
    "passes a filesystem path without reading or encoding the file: %s",
    async (filePath) => {
      const fileObject = {
        size: 100 * 1024 * 1024,
        type: "image/png",
        arrayBuffer: jest.fn(),
        text: jest.fn(),
      };
      await expect(buildContextFilePayload(fileObject, {
        name: "photo.png", path: filePath, fileObject,
      })).resolves.toEqual({
        name: "photo.png", path: filePath,
        size: fileObject.size, type: "image/png", content: null,
      });
      expect(fileObject.arrayBuffer).not.toHaveBeenCalled();
      expect(fileObject.text).not.toHaveBeenCalled();
    },
  );

  it.each(["photo.png", "blob:preview", "data:image/png;base64,AAAA", "https://example.com/photo.png"])(
    "does not treat a browser-only location as an agent filesystem path: %s",
    (filePath) => {
      expect(getContextFileReference({ path: filePath })).toBeNull();
    },
  );

  it("still reads browser uploads that have no agent-accessible path", async () => {
    const fileObject = { name: "notes.txt", type: "text/plain", text: jest.fn().mockResolvedValue("notes") };
    await expect(buildContextFilePayload(fileObject, { name: "notes.txt", path: "notes.txt" }))
      .resolves.toMatchObject({ content: "notes" });
    expect(fileObject.text).toHaveBeenCalledTimes(1);
  });

  it("preserves existing small inline content such as unsaved editor text", () => {
    expect(getContextFileReference({
      path: "/workspace/notes.txt", content: "Unsaved notes",
    })).toBeNull();
  });

  it("preserves explicitly supplied empty and oversized text snapshots", () => {
    expect(getContextFileReference({
      path: "/workspace/empty.txt", content: "",
    })).toBeNull();
    expect(getContextFileReference({
      path: "/workspace/large.txt", content: "x".repeat(1024 * 1024 + 1),
    })).toBeNull();
  });

  it("keeps explicit snapshots in payloads without reading the saved file", async () => {
    for (const content of ["", "x".repeat(1024 * 1024 + 1)]) {
      const fileObject = { type: "text/plain", text: jest.fn() };
      await expect(buildContextFilePayload(fileObject, {
        path: "/workspace/notes.txt", content,
      })).resolves.toMatchObject({ content });
      expect(fileObject.text).not.toHaveBeenCalled();
    }
  });

  it("keeps metadata from a file object without reading large text files", async () => {
    const fileObject = {
      size: 2 * 1024 * 1024, type: "text/csv", text: jest.fn(),
    };
    await expect(buildContextFilePayload(fileObject, {
      name: "large.csv", path: "/workspace/large.csv",
    })).resolves.toEqual({
      name: "large.csv", path: "/workspace/large.csv",
      size: fileObject.size, type: "text/csv", content: null,
    });
    expect(fileObject.text).not.toHaveBeenCalled();
  });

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

  it("keeps image previews for filesystem-backed attachments", async () => {
    const imageDataUrl = "data:image/png;base64,AAAA";
    await expect(resolveAttachmentPreviewUrl({
      type: "image/png",
      path: "/workspace/chart.png",
      imageDataUrl,
    })).resolves.toBe(imageDataUrl);
  });

  it("skips blob and oversized preview conversion for filesystem references", async () => {
    const imageSpy = jest.spyOn(window, "Image");
    const fetchSpy = jest.spyOn(global, "fetch");
    try {
      for (const previewUrl of ["blob:preview", `data:image/png;base64,${"A".repeat(180_000)}`]) {
        await expect(resolveAttachmentPreviewUrl({
          path: "/workspace/chart.png", type: "image/png", previewUrl,
        })).resolves.toBeUndefined();
      }
      expect(imageSpy).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      imageSpy.mockRestore();
      fetchSpy.mockRestore();
    }
  });

  it("retains a small thumbnail even when the original image data is oversized", async () => {
    const previewUrl = "data:image/png;base64,AAAA";
    await expect(resolveAttachmentPreviewUrl({
      path: "/workspace/chart.png", type: "image/png",
      imageDataUrl: `data:image/png;base64,${"A".repeat(180_000)}`,
      previewUrl,
    })).resolves.toBe(previewUrl);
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
