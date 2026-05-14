import { useState, useEffect } from "react";

export interface Skill {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export const SKILLS_STORAGE_KEY = "airis_skills_preferences";
export const SKILLS_PREFERENCES_CHANGED_EVENT = "skillsPreferencesChanged";

const SKILLS: Omit<Skill, "enabled">[] = [
  {
    id: "project-setup",
    name: "Project Setup",
    description: "Create complete project structures with scaffolding, configuration files, and proper setup for various frameworks.",
  },
  {
    id: "search-integration",
    name: "Search Integration",
    description: "Search across workspace files with real-time filtering and result navigation.",
  },
  {
    id: "agent-customization",
    name: "Agent Customization",
    description: "Create, update, review, fix, or debug VS Code agent customization files and workflows.",
  },
  {
    id: "github-summary",
    name: "GitHub Summary",
    description: "Automatically summarize GitHub issues and pull requests with key details and context extraction.",
  },
  {
    id: "fix-suggestions",
    name: "Fix Suggestions",
    description: "Get intelligent fix recommendations for code issues with explanations and implementation guidance.",
  },
  {
    id: "github-search",
    name: "GitHub Search",
    description: "Form and execute advanced GitHub search queries with support for complex filters and operators.",
  },
  {
    id: "search-results",
    name: "Search Results",
    description: "Display and format GitHub search results in readable, actionable tables and summaries.",
  },
  {
    id: "pr-comments",
    name: "PR Comments",
    description: "Address and manage pull request review comments efficiently with automated responses.",
  },
  {
    id: "create-pr",
    name: "Create PR",
    description: "Generate and submit pull requests with proper formatting, descriptions, and configuration options.",
  },
  {
    id: "typescript-upgrade",
    name: "TypeScript Upgrade",
    description: "Upgrade dependencies and resolve breaking changes automatically with version compatibility checks.",
  },
  {
    id: "integration-tests",
    name: "Integration Tests",
    description: "Generate multi-layer integration tests with TestContainers, smoke tests, and behavioral validation.",
  },
  {
    id: "dev-server",
    name: "Dev Server",
    description: "Launch and manage development servers with automatic reloading, port management, and service orchestration.",
  },
];

export const getDefaultSkillIds = (): string[] => SKILLS.map((skill) => skill.id);

export const getEnabledSkillIdsFromStorage = (): string[] => {
  try {
    const stored = localStorage.getItem(SKILLS_STORAGE_KEY);
    if (!stored) {
      return getDefaultSkillIds();
    }

    const preferences: Record<string, boolean> = JSON.parse(stored);
    return SKILLS.filter((skill) => preferences[skill.id] !== false).map(
      (skill) => skill.id,
    );
  } catch {
    return getDefaultSkillIds();
  }
};

const notifySkillsPreferencesChanged = () => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(SKILLS_PREFERENCES_CHANGED_EVENT, {
      detail: { enabledSkillIds: getEnabledSkillIdsFromStorage() },
    }),
  );
};

export const useSkillsPreferences = () => {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadPreferences = () => {
      try {
        const stored = localStorage.getItem(SKILLS_STORAGE_KEY);
        if (stored) {
          const preferences: Record<string, boolean> = JSON.parse(stored);
          setSkills(
            SKILLS.map((skill) => ({
              ...skill,
              enabled: preferences[skill.id] !== false,
            }))
          );
        } else {
          // Default: all enabled
          setSkills(SKILLS.map((skill) => ({ ...skill, enabled: true })));
        }
      } catch {
        // Fallback to defaults
        setSkills(SKILLS.map((skill) => ({ ...skill, enabled: true })));
      }
      setLoading(false);
    };

    // Reload when another tab/window changes the storage key.
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === SKILLS_STORAGE_KEY) {
        loadPreferences();
      }
    };

    loadPreferences();

    // Keep all same-page instances in sync (e.g., Settings + ChatBot mounted together).
    window.addEventListener(SKILLS_PREFERENCES_CHANGED_EVENT, loadPreferences);
    // Keep cross-tab/window instances in sync via the native storage event.
    window.addEventListener("storage", handleStorageEvent);

    return () => {
      window.removeEventListener(SKILLS_PREFERENCES_CHANGED_EVENT, loadPreferences);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  const toggleSkill = (skillId: string) => {
    setSkills((prev) => {
      const updated = prev.map((skill) =>
        skill.id === skillId ? { ...skill, enabled: !skill.enabled } : skill
      );

      // Save to localStorage
      const preferences: Record<string, boolean> = {};
      updated.forEach((skill) => {
        preferences[skill.id] = skill.enabled;
      });
      localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(preferences));
      notifySkillsPreferencesChanged();

      return updated;
    });
  };

  const enableAll = () => {
    const updated = skills.map((skill) => ({ ...skill, enabled: true }));
    setSkills(updated);
    const preferences: Record<string, boolean> = {};
    updated.forEach((skill) => {
      preferences[skill.id] = true;
    });
    localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(preferences));
    notifySkillsPreferencesChanged();
  };

  const disableAll = () => {
    const updated = skills.map((skill) => ({ ...skill, enabled: false }));
    setSkills(updated);
    const preferences: Record<string, boolean> = {};
    updated.forEach((skill) => {
      preferences[skill.id] = false;
    });
    localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(preferences));
    notifySkillsPreferencesChanged();
  };

  const getEnabledSkills = () => skills.filter((skill) => skill.enabled);

  return {
    skills,
    loading,
    toggleSkill,
    enableAll,
    disableAll,
    getEnabledSkills,
  };
};
