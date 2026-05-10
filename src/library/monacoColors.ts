export const toMonacoColor = (hex: string, fallback = "D4D4D4") => {
  const raw = (hex || "").trim();
  if (!raw) return fallback;

  const withoutHash = raw.startsWith("#") ? raw.slice(1) : raw;
  if (/^[0-9a-fA-F]{3}$/.test(withoutHash)) {
    return withoutHash
      .split("")
      .map((character) => `${character}${character}`)
      .join("")
      .toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(withoutHash)) {
    return withoutHash.toUpperCase();
  }
  if (/^[0-9a-fA-F]{8}$/.test(withoutHash)) {
    return withoutHash.slice(0, 6).toUpperCase();
  }

  return fallback;
};