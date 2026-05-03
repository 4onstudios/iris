const normalizeError = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    return (err as { message: string }).message;
  }
  return err == null ? "Unknown error" : String(err);
};

export const getWorkspaceBoundaryErrorMessage = (fileName: string): string => {
  return `Cannot open ${fileName}.\n\nThis file is outside the selected workspace folder.`;
};

export const getWorkspaceSelectionErrorMessage = (): string => {
  return "For desktop safety, Iris only opens folders inside your home directory.";
};

export const getFileOpenErrorMessage = (
  err: unknown,
  fileName: string,
): string => {
  const errorMessage = normalizeError(err);
  const normalizedMessage = errorMessage.toLowerCase();

  if (normalizedMessage.includes("path not allowed on the configured scope")) {
    return getWorkspaceBoundaryErrorMessage(fileName);
  }

  const isHandleAccessError =
    normalizedMessage.includes("not found") ||
    /\bfile handle\b|\bhandle not found\b|\binvalid handle\b|\bstale handle\b/.test(
      normalizedMessage,
    );

  if (isHandleAccessError) {
    return `File not accessible: ${fileName}\n\nThis usually happens after restarting the app. Please reopen the folder to refresh file access.`;
  }

  return `Error: ${errorMessage}`;
};
