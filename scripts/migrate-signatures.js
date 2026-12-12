require('dotenv').config();
const fs=require('node:fs/promises');
const path=require('node:path');
const db=require('../src/config/database');
async function migrate() {
  const sql=await fs.readFile(path.join(__dirname,'../db/migrations/20261211_document_signatures.sql'),'utf8');
  for (const statement of sql.split(';').map((part) => part.trim()).filter(Boolean)) await db.query(statement);
}
if (require.main===module) migrate().then(() => console.log('Firmas de documentos listas. Datos y documentos anteriores conservados.'))
  .catch((error) => { console.error(error.message); process.exitCode=1; }).finally(() => db.end());
module.exports=migrate;
