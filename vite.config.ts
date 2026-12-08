import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

interface EmbeddedPackSummary {
  packId: string;
  title: string;
  version: string;
}

const VIRTUAL_MODULE_ID = 'virtual:embedded-packs';
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`;

function scanEmbeddedPacks(packsDir: string): EmbeddedPackSummary[] {
  if (!fs.existsSync(packsDir)) {
    return [];
  }

  const entries = fs.readdirSync(packsDir, { withFileTypes: true });
  const packs: EmbeddedPackSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const configPath = path.join(packsDir, entry.name, 'domain_config.json');
    if (!fs.existsSync(configPath)) {
      continue;
    }

    try {
      const raw = fs.readFileSync(configPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<EmbeddedPackSummary>;
      if (
        typeof parsed.packId === 'string' &&
        parsed.packId.length > 0 &&
        typeof parsed.title === 'string' &&
        parsed.title.length > 0 &&
        typeof parsed.version === 'string' &&
        parsed.version.length > 0
      ) {
        packs.push({
          packId: parsed.packId,
          title: parsed.title,
          version: parsed.version,
        });
      }
    } catch {
      // Ignora diretórios com domain_config.json malformado durante a varredura
    }
  }

  return packs.sort((a, b) => a.packId.localeCompare(b.packId));
}

function embeddedPacksPlugin(): Plugin {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const packsDir = path.join(rootDir, 'public', 'packs');

  return {
    name: 'study-engine-embedded-packs',
    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) {
        return RESOLVED_VIRTUAL_MODULE_ID;
      }
      return undefined;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) {
        return undefined;
      }
      const packs = scanEmbeddedPacks(packsDir);
      return `export const embeddedPacks = ${JSON.stringify(packs)};`;
    },
    configureServer(server) {
      if (fs.existsSync(packsDir)) {
        server.watcher.add(packsDir);
      }

      const handlePacksChange = (changedPath: string) => {
        const normalizedChanged = path.resolve(changedPath);
        const normalizedDir = path.resolve(packsDir);
        if (!normalizedChanged.startsWith(normalizedDir)) {
          return;
        }

        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_MODULE_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };

      server.watcher.on('add', handlePacksChange);
      server.watcher.on('change', handlePacksChange);
      server.watcher.on('unlink', handlePacksChange);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    embeddedPacksPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['pwa-icon.svg'],
      manifest: {
        name: 'Study Engine',
        short_name: 'Study Engine',
        description: 'PWA offline-first white-label study engine',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        icons: [
          {
            src: 'pwa-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf,json}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: /\/packs\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'domain-packs-cache',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
    }),
  ],
});
