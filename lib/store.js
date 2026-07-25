const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'db.json');

function defaultData() {
  return {
    users: [],       // {id, username, passwordHash, salt, role, name, present, valPool, chqPool}
    bills: [],        // {id, category, srNo, batchNo, amount, docNo, valStaffId, chqStaffId, verStatus, valStatus, chqStatus, createdAt, updatedAt}
    sessions: {},      // token -> userId
    counters: { billId: 0 },
    roundRobin: {}     // poolKey -> last index used
  };
}

function load() {
  if (!fs.existsSync(DB_PATH)) {
    save(defaultData());
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  return JSON.parse(raw);
}

function save(data) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  // write to temp then rename - avoids corruption on crash mid-write
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

module.exports = { load, save, DB_PATH };
