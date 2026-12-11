const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('./db/schema');
const { seedDatabase } = require('./db/seed');
const { InventoryService } = require('./services/inventoryService');
const { AuthService } = require('./services/authService');
const { createApiHandler } = require('./routes/api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function resolveRequestUrl(req) {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (urlObj.searchParams.has('__path')) {
    const originalPath = urlObj.searchParams.get('__path');
    urlObj.searchParams.delete('__path');
    if (originalPath && originalPath.startsWith('/')) {
      urlObj.pathname = originalPath;
    }
  }
  return urlObj;
}

function createApp(options = {}) {
  const db = openDatabase(options.dbPath);
  seedDatabase(db);

  const inv = new InventoryService(db);
  const auth = new AuthService(db, inv.writeBitacora);
  const apiHandler = createApiHandler(db, auth, inv);
  const publicDir = fs.existsSync(path.join(__dirname, '..', 'public'))
    ? path.join(__dirname, '..', 'public')
    : path.join(process.cwd(), 'public');

  const requestHandler = async (req, res) => {
    const urlObj = resolveRequestUrl(req);

    if (urlObj.pathname.startsWith('/api/')) {
      return apiHandler(req, res, urlObj);
    }

    // Serve static frontend files
    let relPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
    relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(publicDir, relPath);

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(publicDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(filePath).pipe(res);
  };

  const server = http.createServer(requestHandler);

  // Job periodico solo en modo servidor continuo (no en Vercel serverless)
  let syncTimer = null;
  if (!process.env.VERCEL && !options.disableTimer) {
    syncTimer = setInterval(() => {
      try {
        inv.syncLotStatesAndAlerts();
      } catch (err) {
        console.error('[SyncJob]', err);
      }
    }, 60_000);
    syncTimer.unref();
  }

  return {
    db,
    inv,
    auth,
    apiHandler,
    requestHandler,
    server,
    close() {
      if (syncTimer) clearInterval(syncTimer);
      server.close();
      db.close();
    },
  };
}

let cachedApp = null;
async function vercelHandler(req, res) {
  try {
    if (!cachedApp) {
      cachedApp = createApp({ disableTimer: true });
    }
    return await cachedApp.requestHandler(req, res);
  } catch (err) {
    console.error('[VercelHandlerError]', err);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message || 'Error interno en servidor' }));
  }
}

vercelHandler.createApp = createApp;
vercelHandler.resolveRequestUrl = resolveRequestUrl;
vercelHandler.getVercelHandler = () => vercelHandler;

if (require.main === module) {
  const PORT = Number.parseInt(process.env.PORT || '3000', 10);
  const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const app = createApp();

  app.server.listen(PORT, HOST, () => {
    console.log('');
    console.log('===================================================================');
    console.log('  SISTEMA DE CONTROL DE INVENTARIOS FARMACEUTICOS (MVP)');
    console.log('  Hospital General de los Yungas de Coroico');
    console.log('===================================================================');
    console.log(`  Servidor local activo: http://localhost:${PORT}`);
    console.log('  Base de datos local:   data/inventario_farmacia.sqlite');
    console.log('  Presione Ctrl+C para detener el servidor.');
    console.log('===================================================================');
    console.log('');
  });
}

module.exports = vercelHandler;
