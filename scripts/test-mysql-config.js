const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

for (const socket of [undefined, '', '   ', '/var/run/mysqld/mysqld.sock', ' /tmp/mysql-test.sock ']) {
  test('MySQL shared configuration: ' + JSON.stringify(socket ?? 'unset'), () => {
    const env = { ...process.env, DB_HOST: '127.0.0.1', DB_PORT: '3307', DB_USER: 'test-user',
      DB_PASSWORD: 'test-only-secret', DB_NAME: 'test-db', SESSION_STORE: 'mysql' };
    delete env.DB_SOCKET_PATH;
    if (socket !== undefined) env.DB_SOCKET_PATH = socket;
    const result = spawnSync(process.execPath, ['-e', `
      const assert = require('node:assert/strict');
      const expected = String(process.env.DB_SOCKET_PATH || '').trim();
      const config = require('./src/config/mysql');
      assert.equal(config.host, '127.0.0.1');
      assert.equal(config.port, 3307);
      assert.equal(config.user, 'test-user');
      assert.equal(config.password, 'test-only-secret');
      assert.equal(config.database, 'test-db');
      assert.equal(config.socketPath, expected || undefined);
      assert(!('allowPublicKeyRetrieval' in config));
      assert(!('authPlugins' in config));
      const mysql = require('mysql2/promise');
      const pools = [];
      mysql.createPool = (options) => {
        assert.equal(options.socketPath, expected || undefined);
        for (const key of Object.keys(config)) assert.equal(options[key], config[key]);
        const pool = { query: async () => [[], []], end: async () => { pool.ended = true; } };
        pools.push(pool);
        return pool;
      };
      require('./src/config/database');
      const sessions = require('./src/config/sessionStore').createSessionStore(require('express-session'));
      (async () => {
        await sessions.onReady();
        assert.equal(pools.length, 2);
        assert.equal(sessions.connection, pools[1]);
        assert.equal(sessions.options.schema.tableName, 'sessions');
        await sessions.close();
        assert(pools[1].ended);
      })().catch((error) => { console.error(error); process.exitCode = 1; });
    `], { cwd: path.join(__dirname, '..'), env, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  });
}
