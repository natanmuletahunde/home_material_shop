import path from 'node:path';
import compression from 'compression';
import express, { type Express } from 'express';

/**
 * Delivers the built websites from the same address as the API: the app at "/" and the administration
 * at "/admin". One address means no extra hosting and no cookies between different sites.
 */
export function serveWebsites(app: Express, folder: string): void {
  // The app is several times smaller this way, which matters on a slow mobile connection.
  app.use(compression());
  for (const [address, name] of [
    ['/admin', 'admin'],
    ['/', 'app'],
  ] as const) {
    const root = path.resolve(folder, name);
    app.use(
      address,
      express.static(root, {
        index: false,
        setHeaders: (res, file) => {
          // Built files have a fingerprint in their name, so they never change.
          const lasting = /[.-][\w-]{8,}\.\w+$/.test(path.basename(file));
          res.setHeader('Cache-Control', lasting ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
    // Every other page address belongs to the website itself. Unknown API addresses stay "not found".
    app.get(address === '/' ? '/{*page}' : `${address}{/*page}`, (req, res, next) => {
      const isPage = req.accepts(['html', 'json']) === 'html' && !req.path.startsWith('/api/');
      if (!isPage || path.extname(req.path)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(root, 'index.html'));
    });
  }
}
