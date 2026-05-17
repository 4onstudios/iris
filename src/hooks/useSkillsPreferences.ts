import { useState, useEffect } from "react";
import { resolveApiUrl, agentHeaders, initDesktopConnection } from "../library/agentApi";

export interface Skill {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

export const SKILLS_STORAGE_KEY = "airis_skills_preferences";
export const SKILLS_PREFERENCES_CHANGED_EVENT = "skillsPreferencesChanged";

const SLUG_ACRONYMS: Record<string, string> = {
  pr: "PR",
  github: "GitHub",
  typescript: "TypeScript",
  api: "API",
  ci: "CI",
};

/** Convert a kebab-case slug to Title Case for display (e.g. "pr-comments" → "PR Comments"). */
const slugToTitle = (slug: string): string =>
  slug
    .split("-")
    .map((w) => SLUG_ACRONYMS[w.toLowerCase()] ?? (w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");

/**
 * Returns the IDs of currently-enabled skills from localStorage, or `undefined`
 * if no preference has been saved yet. `undefined` tells the server to include
 * all skills (no-preference / default-all semantics).
 */
export const getEnabledSkillIdsFromStorage = (): string[] | undefined => {
  try {
    const stored = localStorage.getItem(SKILLS_STORAGE_KEY);
    if (!stored) return undefined;
    const preferences: Record<string, boolean> = JSON.parse(stored);
    return Object.entries(preferences)
      .filter(([, enabled]) => enabled)
      .map(([id]) => id);
  } catch {
    return undefined;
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

interface SkillMeta {
  id: string;
  description: string;
}

/** Merge a canonical skills list with stored enable/disable preferences. */
const applyPreferences = (metas: SkillMeta[], stored: string | null): Skill[] => {
  let preferences: Record<string, boolean> = {};
  if (stored) {
    try { preferences = JSON.parse(stored); } catch { /* ignore */ }
  }
  return metas.map((s) => ({
    id: s.id,
    name: slugToTitle(s.id),
    description: s.description,
    enabled: preferences[s.id] !== false,
  }));
};

export const useSkillsPreferences = () => {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const fetchAndApply = async () => {
      try {
        await initDesktopConnection();
        const res = await fetch(resolveApiUrl("/api/agent/skills"), {
          headers: agentHeaders(),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        const metas: SkillMeta[] = data.skills ?? [];
        setSkills(applyPreferences(metas, localStorage.getItem(SKILLS_STORAGE_KEY)));
      } catch {
        if (!cancelled) setSkills([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    /** Re-apply stored preferences over the already-fetched skills list. */
    const reloadPreferences = () => {
      setSkills((prev) => {
        if (prev.length === 0) return prev;
        const metas = prev.map(({ id, description }) => ({ id, description }));
        return applyPreferences(metas, localStorage.getItem(SKILLS_STORAGE_KEY));
      });
    };

    // Reload when another tab/window changes the storage key.
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === SKILLS_STORAGE_KEY) reloadPreferences();
    };

    fetchAndApply();

    // Keep all same-page instances in sync (e.g., Settings + ChatBot mounted together).
    window.addEventListener(SKILLS_PREFERENCES_CHANGED_EVENT, reloadPreferences);
    // Keep cross-tab/window instances in sync via the native storage event.
    window.addEventListener("storage", handleStorageEvent);

    return () => {
      cancelled = true;
      window.removeEventListener(SKILLS_PREFERENCES_CHANGED_EVENT, reloadPreferences);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  const savePreferences = (updated: Skill[]) => {
    const preferences: Record<string, boolean> = {};
    updated.forEach((skill) => {
      preferences[skill.id] = skill.enabled;
    });
    localStorage.setItem(SKILLS_STORAGE_KEY, JSON.stringify(preferences));
    notifySkillsPreferencesChanged();
  };

  const toggleSkill = (skillId: string) => {
    setSkills((prev) => {
      const updated = prev.map((skill) =>
        skill.id === skillId ? { ...skill, enabled: !skill.enabled } : skill
      );
      savePreferences(updated);
      return updated;
    });
  };

  const enableAll = () => {
    const updated = skills.map((skill) => ({ ...skill, enabled: true }));
    setSkills(updated);
    savePreferences(updated);
  };

  const disableAll = () => {
    const updated = skills.map((skill) => ({ ...skill, enabled: false }));
    setSkills(updated);
    savePreferences(updated);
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
