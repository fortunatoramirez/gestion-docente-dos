require('dotenv').config();
const db=require('../src/config/database');
async function migrate() {
  const [columns]=await db.execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='activity_versions'");
  const names=new Set(columns.map((row) => row.COLUMN_NAME));
  if (!names.has('delivery_state')) await db.query("ALTER TABLE activity_versions ADD COLUMN delivery_state ENUM('prepared','submitted') NOT NULL DEFAULT 'submitted'");
  if (!names.has('prepared_revision')) await db.query('ALTER TABLE activity_versions ADD COLUMN prepared_revision INT UNSIGNED NULL');
}
if (require.main===module) migrate().then(() => console.log('Flujo de firma previo a la entrega listo. Reportes anteriores conservados.'))
  .catch((error) => {console.error(error.message);process.exitCode=1;}).finally(() => db.end());
module.exports=migrate;
