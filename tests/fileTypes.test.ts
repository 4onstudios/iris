jest.mock("../src/components/icons", () => ({
  Code: "Code",
  Atom: "Atom",
  Globe: "Globe",
  Palette: "Palette",
  Gear: "Gear",
  FileText: "FileText",
  Image: "Image",
  Files: "Files",
}));

import {
  resolveFileViewerType,
  isBinaryPreviewFile,
  isImageFile,
  getFileConfig,
  isTextFile,
} from "../src/library/fileTypes";

describe("resolveFileViewerType", () => {
  describe("image extensions", () => {
    const imageFiles = [
      "photo.png",
      "photo.jpg",
      "photo.jpeg",
      "animation.gif",
      "icon.svg",
      "banner.webp",
      "bitmap.bmp",
      "favicon.ico",
      "modern.avif",
    ];
    it.each(imageFiles)('returns "image" for %s', (file) => {
      expect(resolveFileViewerType(file)).toBe("image");
    });
  });

  describe("video extensions", () => {
    const videoFiles = [
      "clip.mp4",
      "clip.webm",
      "clip.ogg",
      "clip.mov",
      "clip.m4v",
    ];
    it.each(videoFiles)('returns "video" for %s', (file) => {
      expect(resolveFileViewerType(file)).toBe("video");
    });
  });

  describe("audio extensions", () => {
    const audioFiles = [
      "song.mp3",
      "song.wav",
      "song.aac",
      "song.flac",
      "song.m4a",
    ];
    it.each(audioFiles)('returns "audio" for %s', (file) => {
      expect(resolveFileViewerType(file)).toBe("audio");
    });
  });

  describe("pdf extension", () => {
    it('returns "pdf" for document.pdf', () => {
      expect(resolveFileViewerType("document.pdf")).toBe("pdf");
    });
  });

  describe("code/text extensions", () => {
    const codeFiles = [
      "app.ts",
      "app.tsx",
      "index.js",
      "styles.css",
      "README.md",
      "data.json",
      "config.yaml",
      "main.py",
      "main.go",
      "main.rs",
    ];
    it.each(codeFiles)('returns "code" for %s', (file) => {
      expect(resolveFileViewerType(file)).toBe("code");
    });
  });

  describe("edge cases", () => {
    it('returns "code" for undefined', () => {
      expect(resolveFileViewerType(undefined)).toBe("code");
    });

    it('returns "code" for empty string', () => {
      expect(resolveFileViewerType("")).toBe("code");
    });

    it('returns "code" for a file with no extension', () => {
      expect(resolveFileViewerType("Makefile")).toBe("code");
    });

    it("is case-insensitive for extensions", () => {
      expect(resolveFileViewerType("photo.PNG")).toBe("image");
      expect(resolveFileViewerType("video.MP4")).toBe("video");
      expect(resolveFileViewerType("doc.PDF")).toBe("pdf");
    });

    it("handles filenames with multiple dots", () => {
      expect(resolveFileViewerType("archive.tar.gz")).toBe("code");
      expect(resolveFileViewerType("photo.backup.png")).toBe("image");
    });
  });
});

describe("isBinaryPreviewFile", () => {
  it("returns true for image files", () => {
    expect(isBinaryPreviewFile("photo.png")).toBe(true);
    expect(isBinaryPreviewFile("photo.jpg")).toBe(true);
  });

  it("returns true for video files", () => {
    expect(isBinaryPreviewFile("clip.mp4")).toBe(true);
  });

  it("returns true for audio files", () => {
    expect(isBinaryPreviewFile("song.mp3")).toBe(true);
  });

  it("returns true for pdf files", () => {
    expect(isBinaryPreviewFile("doc.pdf")).toBe(true);
  });

  it("returns false for code/text files", () => {
    expect(isBinaryPreviewFile("app.ts")).toBe(false);
    expect(isBinaryPreviewFile("README.md")).toBe(false);
    expect(isBinaryPreviewFile("data.json")).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isBinaryPreviewFile(undefined)).toBe(false);
  });
});

describe("isImageFile", () => {
  it("returns true for image extensions", () => {
    expect(isImageFile("photo.png")).toBe(true);
    expect(isImageFile("photo.jpg")).toBe(true);
    expect(isImageFile("photo.svg")).toBe(true);
    expect(isImageFile("photo.webp")).toBe(true);
  });

  it("returns false for non-image files", () => {
    expect(isImageFile("clip.mp4")).toBe(false);
    expect(isImageFile("doc.pdf")).toBe(false);
    expect(isImageFile("app.ts")).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isImageFile(undefined)).toBe(false);
  });
});

describe("getFileConfig", () => {
  it("returns image language and preview:true for png", () => {
    const config = getFileConfig("photo.png");
    expect(config.language).toBe("image");
    expect(config.preview).toBe(true);
  });

  it("returns pdf language and preview:true for pdf", () => {
    const config = getFileConfig("document.pdf");
    expect(config.language).toBe("pdf");
    expect(config.preview).toBe(true);
  });

  it("returns video language and preview:true for mp4", () => {
    const config = getFileConfig("clip.mp4");
    expect(config.language).toBe("video");
    expect(config.preview).toBe(true);
  });

  it("returns video language and preview:true for ogg", () => {
    const config = getFileConfig("clip.ogg");
    expect(config.language).toBe("video");
    expect(config.preview).toBe(true);
  });

  it("returns audio language and preview:true for mp3", () => {
    const config = getFileConfig("song.mp3");
    expect(config.language).toBe("audio");
    expect(config.preview).toBe(true);
  });

  it("returns typescript language and no preview for .ts", () => {
    const config = getFileConfig("app.ts");
    expect(config.language).toBe("typescript");
    expect(config.preview).toBeUndefined();
  });

  it("returns plaintext fallback for unknown extension", () => {
    const config = getFileConfig("archive.xyz");
    expect(config.language).toBe("plaintext");
    expect(config.preview).toBeUndefined();
  });
});

describe("isTextFile", () => {
  it("returns true for code/text extensions", () => {
    expect(isTextFile("app.ts")).toBe(true);
    expect(isTextFile("README.md")).toBe(true);
    expect(isTextFile("data.json")).toBe(true);
  });

  it("returns false for binary preview files", () => {
    expect(isTextFile("photo.png")).toBe(false);
    expect(isTextFile("doc.pdf")).toBe(false);
    expect(isTextFile("clip.mp4")).toBe(false);
    expect(isTextFile("clip.ogg")).toBe(false);
    expect(isTextFile("song.mp3")).toBe(false);
  });
});
