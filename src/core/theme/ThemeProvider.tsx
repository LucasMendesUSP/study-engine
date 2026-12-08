import { createContext, useContext, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { DomainConfig, SubjectTheme } from '../../../orchestrator/CONTRACTS.ts';

export const DEFAULT_NEUTRAL_THEME: SubjectTheme = {
  name: 'Geral',
  primaryHex: '#0f172a',
  surfaceHex: '#f8fafc',
  borderHex: '#cbd5e1',
  textOnSurfaceHex: '#0f172a',
};

interface ThemeContextValue {
  config: DomainConfig;
  activeTheme: SubjectTheme;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  config: DomainConfig;
  activeSubjectId?: string | null | undefined;
  className?: string | undefined;
  children: ReactNode;
}

export function ThemeProvider({
  config,
  activeSubjectId,
  className,
  children,
}: ThemeProviderProps) {
  const activeTheme = useMemo<SubjectTheme>(() => {
    if (!activeSubjectId) {
      return DEFAULT_NEUTRAL_THEME;
    }
    return config.subjects[activeSubjectId] ?? DEFAULT_NEUTRAL_THEME;
  }, [config, activeSubjectId]);

  const contextValue = useMemo<ThemeContextValue>(
    () => ({ config, activeTheme }),
    [config, activeTheme],
  );

  const cssVariables = useMemo<CSSProperties>(
    () =>
      ({
        '--subject-primary': activeTheme.primaryHex,
        '--subject-surface': activeTheme.surfaceHex,
        '--subject-border': activeTheme.borderHex,
        '--subject-text-on-surface': activeTheme.textOnSurfaceHex,
        '--home-bg': config.homeAppearance.backgroundHex ?? '#f8fafc',
        '--home-accent': config.homeAppearance.accentHex ?? '#0f172a',
        '--home-border': config.homeAppearance.surfaceBorderHex ?? '#e2e8f0',
      }) as CSSProperties,
    [activeTheme, config.homeAppearance],
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      <div
        style={cssVariables}
        className={className}
        data-pack-id={config.packId}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useDomainConfig(): DomainConfig {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useDomainConfig must be used within a ThemeProvider');
  }
  return context.config;
}

export function useSubjectTheme(subjectId?: string | null): SubjectTheme {
  const context = useContext(ThemeContext);
  if (!context) {
    return DEFAULT_NEUTRAL_THEME;
  }
  if (subjectId === undefined) {
    return context.activeTheme;
  }
  if (subjectId === null || subjectId === '') {
    return DEFAULT_NEUTRAL_THEME;
  }
  return context.config.subjects[subjectId] ?? DEFAULT_NEUTRAL_THEME;
}
