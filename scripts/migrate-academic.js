require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../src/config/database');
async function migrate() {
  const definitions = { period_start:'DATE NULL', period_end:'DATE NULL', period_label:"VARCHAR(120) NOT NULL DEFAULT ''" };
  const [columns] = await db.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='academic_semesters'");
  const names = new Set(columns.map((row) => row.COLUMN_NAME));
  for (const [column, type] of Object.entries(definitions)) {
    if (!names.has(column)) await db.query(`ALTER TABLE academic_semesters ADD COLUMN ${column} ${type}`);
  }
  const sql = await fs.readFile(path.join(__dirname, '../db/migrations/20261211_academic_deliverables.sql'), 'utf8');
  for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) await db.query(statement);
}
if (require.main === module) migrate().then(() => console.log('Sábanas, periodos y actividades complementarias listos.'))
  .catch((error) => { console.error(error.message); process.exitCode=1; }).finally(() => db.end());
module.exports = migrate;
