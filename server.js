const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const store = require('./lib/store');
const { hashPassword, verifyPassword, newToken, parseCookies } = require('./lib/auth');
const { CATEGORIES, pickNextStaff } = require('./lib/logic');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- first-run seed: create a default admin/manager login ----------
(function seed() {
  const db = store.load();
  if (db.users.length === 0) {
    const { salt, hash } = hashPassword('admin123');
    db.users.push({
      id: 1, username: 'admin', salt, passwordHash: hash,
      role: 'manager', name: 'Administrator', present: true,
      valPool: null, chqPool: null
    });
    db.counters.userId = 1;
    store.save(db);
    console.log('Seeded default manager login -> username: admin  password: admin123 (CHANGE THIS)');
  }
})();

// ---------- helpers ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 1e6) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function getCurrentUser(req, db) {
  const cookies = parseCookies(req);
  const token = cookies.session;
  if (!token) return null;
  const userId = db.sessions[token];
  if (!userId) return null;
  return db.users.find(u => u.id === userId) || null;
}

function requireRole(user, roles) {
  return user && roles.includes(user.role);
}

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json' };

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/login.html' : pathname;
  filePath = path.join(PUBLIC_DIR, filePath);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ---------- API route handlers ----------
async function handleApi(req, res, pathname) {
  const db = store.load();
  const user = getCurrentUser(req, db);

  // --- auth ---
  if (pathname === '/api/login' && req.method === 'POST') {
    const { username, password } = await readBody(req);
    const u = db.users.find(x => x.username === username);
    if (!u || !verifyPassword(password || '', u.salt, u.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid username or password' });
    }
    const token = newToken();
    db.sessions[token] = u.id;
    store.save(db);
    res.setHeader('Set-Cookie', `session=${token}; HttpOnly; Path=/; SameSite=Lax`);
    return sendJson(res, 200, { ok: true, role: u.role, name: u.name });
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    const cookies = parseCookies(req);
    if (cookies.session) { delete db.sessions[cookies.session]; store.save(db); }
    res.setHeader('Set-Cookie', 'session=; HttpOnly; Path=/; Max-Age=0');
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/me' && req.method === 'GET') {
    if (!user) return sendJson(res, 401, { error: 'Not logged in' });
    return sendJson(res, 200, { id: user.id, username: user.username, role: user.role, name: user.name });
  }

  // everything below requires login
  if (!user) return sendJson(res, 401, { error: 'Not logged in' });

  if (pathname === '/api/categories' && req.method === 'GET') {
    return sendJson(res, 200, Object.keys(CATEGORIES));
  }

  // --- bills ---
  if (pathname === '/api/bills' && req.method === 'GET') {
    let bills = db.bills;
    if (user.role === 'validation') bills = bills.filter(b => b.valStaffId === user.id);
    else if (user.role === 'cheque') bills = bills.filter(b => b.chqStaffId === user.id);
    // manager sees all
    bills = bills.slice().sort((a, b) => b.id - a.id);
    const withNames = bills.map(b => ({
      ...b,
      valStaffName: (db.users.find(u => u.id === b.valStaffId) || {}).name || '',
      chqStaffName: (db.users.find(u => u.id === b.chqStaffId) || {}).name || ''
    }));
    return sendJson(res, 200, withNames);
  }

  if (pathname === '/api/bills' && req.method === 'POST') {
    if (!requireRole(user, ['manager'])) return sendJson(res, 403, { error: 'Managers only' });
    const { category, batchNo } = await readBody(req);
    const cat = CATEGORIES[category];
    if (!cat) return sendJson(res, 400, { error: 'Unknown category' });
    const valStaff = pickNextStaff(db, 'validation', cat.valPool, category);
    db.counters.billId = (db.counters.billId || 0) + 1;
    const bill = {
      id: db.counters.billId,
      category, batchNo: batchNo || '',
      amount: null, docNo: '',
      valStaffId: valStaff ? valStaff.id : null,
      chqStaffId: null,
      verStatus: 'Not Verified',
      valStatus: 'Not Validated',
      chqStatus: 'Pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.bills.push(bill);
    store.save(db);
    return sendJson(res, 201, bill);
  }

  const validateMatch = pathname.match(/^\/api\/bills\/(\d+)\/validate$/);
  if (validateMatch && req.method === 'POST') {
    if (!requireRole(user, ['validation', 'manager'])) return sendJson(res, 403, { error: 'Validation staff only' });
    const id = Number(validateMatch[1]);
    const bill = db.bills.find(b => b.id === id);
    if (!bill) return sendJson(res, 404, { error: 'Bill not found' });
    if (user.role === 'validation' && bill.valStaffId !== user.id) {
      return sendJson(res, 403, { error: 'This bill is not assigned to you' });
    }
    const { amount } = await readBody(req);
    if (amount === undefined || amount === null || amount === '') {
      return sendJson(res, 400, { error: 'Amount is required' });
    }
    bill.amount = Number(amount);
    bill.valStatus = 'Validated';
    const cat = CATEGORIES[bill.category];
    const chqStaff = pickNextStaff(db, 'cheque', cat.chqPool, bill.category);
    bill.chqStaffId = chqStaff ? chqStaff.id : null;
    bill.updatedAt = new Date().toISOString();
    store.save(db);
    return sendJson(res, 200, bill);
  }

  const payMatch = pathname.match(/^\/api\/bills\/(\d+)\/pay$/);
  if (payMatch && req.method === 'POST') {
    if (!requireRole(user, ['cheque', 'manager'])) return sendJson(res, 403, { error: 'Cheque staff only' });
    const id = Number(payMatch[1]);
    const bill = db.bills.find(b => b.id === id);
    if (!bill) return sendJson(res, 404, { error: 'Bill not found' });
    if (bill.valStatus !== 'Validated') return sendJson(res, 400, { error: 'Bill has not been validated yet' });
    if (user.role === 'cheque' && bill.chqStaffId !== user.id) {
      return sendJson(res, 403, { error: 'This bill is not assigned to you' });
    }
    const { docNo } = await readBody(req);
    if (!docNo) return sendJson(res, 400, { error: 'Document number is required' });
    bill.docNo = docNo;
    bill.chqStatus = 'Paid';
    bill.updatedAt = new Date().toISOString();
    store.save(db);
    return sendJson(res, 200, bill);
  }

  // --- staff / attendance management (manager only) ---
  if (pathname === '/api/staff' && req.method === 'GET') {
    if (!requireRole(user, ['manager'])) return sendJson(res, 403, { error: 'Managers only' });
    const staff = db.users.map(u => ({
      id: u.id, username: u.username, name: u.name, role: u.role,
      present: u.present, valPool: u.valPool, chqPool: u.chqPool
    }));
    return sendJson(res, 200, staff);
  }

  if (pathname === '/api/staff' && req.method === 'POST') {
    if (!requireRole(user, ['manager'])) return sendJson(res, 403, { error: 'Managers only' });
    const { username, password, name, role, valPool, chqPool } = await readBody(req);
    if (!username || !password || !name || !role) return sendJson(res, 400, { error: 'username, password, name, role are required' });
    if (!['manager', 'validation', 'cheque'].includes(role)) return sendJson(res, 400, { error: 'Invalid role' });
    if (db.users.find(u => u.username === username)) return sendJson(res, 400, { error: 'Username already exists' });
    const { salt, hash } = hashPassword(password);
    db.counters.userId = (db.counters.userId || 0) + 1;
    const newUser = {
      id: db.counters.userId, username, salt, passwordHash: hash,
      role, name, present: true,
      valPool: role === 'validation' ? (valPool || 'common') : null,
      chqPool: role === 'cheque' ? (chqPool || 'common') : null
    };
    db.users.push(newUser);
    store.save(db);
    return sendJson(res, 201, { id: newUser.id });
  }

  const attMatch = pathname.match(/^\/api\/staff\/(\d+)\/attendance$/);
  if (attMatch && req.method === 'POST') {
    if (!requireRole(user, ['manager'])) return sendJson(res, 403, { error: 'Managers only' });
    const id = Number(attMatch[1]);
    const staffUser = db.users.find(u => u.id === id);
    if (!staffUser) return sendJson(res, 404, { error: 'Staff not found' });
    const { present } = await readBody(req);
    staffUser.present = !!present;
    store.save(db);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

// ---------- server ----------
const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url);
  const pathname = parsed.pathname;

  if (pathname.startsWith('/api/')) {
    handleApi(req, res, pathname).catch(err => {
      console.error(err);
      sendJson(res, 500, { error: 'Server error' });
    });
    return;
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`Bill workflow app running at http://localhost:${PORT}`);
});
