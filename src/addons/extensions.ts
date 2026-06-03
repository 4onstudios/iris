export type ExtensionStatus = "Installed" | "Available";

export type ExtensionAddon = {
  id: string;
  name: string;
  publisher: string;
  description: string;
  docsUrl: string;
  status: ExtensionStatus;
  supportsInstallCheck?: boolean;
};

export const EXTENSION_TAB_PREFIX = "extension://";

export const getExtensionTabPath = (extensionId: string): string =>
  `${EXTENSION_TAB_PREFIX}${extensionId}`;

export const isExtensionTabPath = (path?: string | null): boolean =>
  typeof path === "string" && path.startsWith(EXTENSION_TAB_PREFIX);

export const buildExtensionTabMarkdown = (extension: {
  name: string;
  publisher?: string;
  description?: string;
  docsUrl: string;
  status?: string;
}): string => {
  const lines = [
    `# Extensions: ${extension.name}`,
    "",
    extension.description || "No description provided.",
    "",
    `- Publisher: ${extension.publisher || "unknown"}`,
    `- Status: ${extension.status || "Available"}`,
    `- Docs: ${extension.docsUrl}`,
  ];

  return `${lines.join("\n")}\n`;
};

export const EXTENSIONS: ExtensionAddon[] = [
  {
    id: "spec-kit",
    name: "Spec Kit",
    publisher: "github",
    description:
      "Spec-driven development workflow for requirements, planning, tasks, and implementation.",
    docsUrl: "https://github.com/github/spec-kit",
    status: "Available",
    supportsInstallCheck: true,
  },
];
