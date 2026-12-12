const db = require('../config/database');
const { withDemoFallback } = require('../utils/dbFallback');
const queues = new Map();
let active = 0;
const slots = [];
async function acquireSlot() {
  if (active < 3) { active++; return; }
  await new Promise((resolve) => slots.push(resolve));
}
function releaseSlot() {
  const next = slots.shift();
  if (next) next();
  else active--;
}
async function withLock(key, work) {
  const previous = queues.get(key) || Promise.resolve();
  let release;
  const pending = new Promise((resolve) => { release=resolve; });
  queues.set(key, pending);
  await previous;
  // Advisory locks retain connections; reserve capacity for the queries inside each job.
  await acquireSlot();
  let connection;
  try {
    connection = await withDemoFallback(() => db.getConnection(), () => null);
    if (connection) {
      const [[lock]] = await connection.execute('SELECT GET_LOCK(?,30) AS acquired', ['gd-academic-' + key]);
      if (!lock.acquired) throw Object.assign(new Error('Esta entrega está siendo guardada. Intenta de nuevo.'), { status:409 });
    }
    return await work();
  } finally {
    if (connection) {
      await connection.execute('SELECT RELEASE_LOCK(?)', ['gd-academic-' + key]).catch(() => {});
      connection.release();
    }
    releaseSlot();
    release();
    if (queues.get(key) === pending) queues.delete(key);
  }
}
module.exports = withLock;
