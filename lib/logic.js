// Category definitions, ported from the original Apps Script CONFIG.
// valPool / chqPool are labels — staff are tagged with the pools they belong
// to (see user.valPool / user.chqPool, comma-separated), and assignment
// round-robins only over PRESENT staff tagged for that pool.
const CATEGORIES = {
  BPS:         { label: 'BPS',         valPool: 'bps',    chqPool: 'common' },
  ENG:         { label: 'ENG',         valPool: 'eng',    chqPool: 'eng' },
  Electricity: { label: 'Electricity', valPool: 'common', chqPool: 'common' },
  Telephone:   { label: 'Telephone',   valPool: 'common', chqPool: 'common' },
  EMD:         { label: 'EMD',         valPool: 'common', chqPool: 'common' },
  Pension:     { label: 'Pension',     valPool: 'common', chqPool: 'pension' }
};

// Pick the next present staff member in a pool, round-robin, persisting
// the pointer in db.roundRobin so assignment keeps cycling across restarts.
function pickNextStaff(db, role, pool, category) {
  const key = `${role}:${pool}:${category}`;
  const candidates = db.users
    .filter(u => u.role === role && u.present)
    .filter(u => (role === 'validation' ? u.valPool : u.chqPool) === pool)
    .sort((a, b) => a.id - b.id);

  if (candidates.length === 0) return null;

  const lastIdx = db.roundRobin[key] === undefined ? -1 : db.roundRobin[key];
  const nextIdx = (lastIdx + 1) % candidates.length;
  db.roundRobin[key] = nextIdx;
  return candidates[nextIdx];
}

module.exports = { CATEGORIES, pickNextStaff };
