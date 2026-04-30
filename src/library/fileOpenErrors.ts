const normalizeError = (err: unknown): string => {
  if (err instanceof Error) return err.message;
  return String(err || "Unknown error");
};

export const getFileOpenErrorMessage = (
  err: unknown,
  fileName: string,
): string => {
  const errorMessage = normalizeError(err);

  if (errorMessage.includes("path not allowed on the configured scope")) {
    return `Cannot open ${fileName}.\n\nThis file is outside the app's allowed file scope. Reopen the project folder from the app and try again.`;
  }

  if (errorMessage.includes("not found") || errorMessage.includes("handle")) {
    return `File not accessible: ${fileName}\n\nThis usually happens after restarting the app. Please reopen the folder to refresh file access.`;
  }

  return `Error: ${errorMessage}`;
};
