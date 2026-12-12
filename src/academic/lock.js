const db = require('../config/database');
const { withDemoFallback } = require('../utils/dbFallback');
const queues = new Map();
async function withLock(key, work) {
  const previous = queues.get(key) || Promise.resolve();
  let release;
  const pending = new Promise((resolve) => { release=resolve; });
  queues.set(key, pending);
  await previous;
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
    release();
    if (queues.get(key) === pending) queues.delete(key);
  }
}
module.exports = withLock;
