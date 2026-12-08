/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module 'virtual:embedded-packs' {
  export interface EmbeddedPackSummary {
    packId: string;
    title: string;
    version: string;
  }
  export const embeddedPacks: EmbeddedPackSummary[];
}
