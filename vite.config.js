import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function walkDir(dir, baseDir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(full, baseDir));
    } else {
      const rel = '/' + path.relative(baseDir, full).replace(/\\/g, '/');
      if (
        rel === '/sw.js' ||
        rel === '/firebase-messaging-sw.js' ||
        rel === '/precache-manifest.json' ||
        rel.endsWith('.map')
      ) {
        continue;
      }
      results.push(rel);
    }
  }
  return results;
}

function globalsOfflinePrecache() {
  return {
    name: 'globals-offline-precache',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;
      const urls = walkDir(distDir, distDir);
      const manifest = {
        version: Date.now().toString(36),
        urls
      };
      fs.writeFileSync(
        path.join(distDir, 'precache-manifest.json'),
        JSON.stringify(manifest, null, 2),
        'utf8'
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), globalsOfflinePrecache()],
  server: {
    allowedHosts: true
  }
});
