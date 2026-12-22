import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
let cachedApp = null;
let loadError = null;

function getApp() {
  if (cachedApp) return cachedApp;
  if (loadError) throw loadError;
  try {
    let mod;
    try {
      mod = require('./_server.cjs');
    } catch (relativeErr) {
      if (relativeErr && relativeErr.code === 'MODULE_NOT_FOUND') {
        mod = require(path.join(process.cwd(), 'api', '_server.cjs'));
      } else {
        throw relativeErr;
      }
    }
    cachedApp = mod && (mod.default || mod.app || mod);
    if (typeof cachedApp !== 'function') {
      throw new Error('Server bundle did not export an Express application.');
    }
    return cachedApp;
  } catch (err) {
    loadError = err;
    throw err;
  }
}

export default function handler(req, res) {
  try {
    const app = getApp();
    return app(req, res);
  } catch (err) {
    console.error('[api/index] Startup error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error:
            err && err.message
              ? `API startup failed: ${err.message}`
              : 'API startup failed unexpectedly.',
          code: (err && err.code) || 'SERVER_BOOT_ERROR',
          nodeVersion: process.version,
        })
      );
    }
  }
}
