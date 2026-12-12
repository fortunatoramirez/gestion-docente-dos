const db = require('../config/database');
const { withDemoFallback } = require('../utils/dbFallback');
const demoPeriods = new Map();

async function current() {
  return withDemoFallback(async () => {
    const [rows] = await db.execute('SELECT * FROM academic_semesters WHERE is_current = 1');
    if (rows.length !== 1) throw new Error('Debe existir exactamente un semestre actual.');
    return rows[0];
  }, () => {
    const code = process.env.ACTIVE_SEMESTER || require('../../scripts/seed').semester;
    return { code, ...demoPeriods.get(code) };
  });
}

async function findByCode(code) {
  return withDemoFallback(async () => {
    const [rows] = await db.execute('SELECT * FROM academic_semesters WHERE code = ?', [code]);
    if (!rows[0]) throw new Error(`El semestre ${code} no tiene un destino configurado.`);
    return rows[0];
  }, () => ({ code, legacy_layout: 1, drive_folder_id: process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID, ...demoPeriods.get(code) }));
}

async function listAll() {
  return withDemoFallback(async () => {
    const [rows] = await db.execute('SELECT * FROM academic_semesters ORDER BY is_current DESC,code DESC');
    return rows;
  }, async () => {
    const active = (await current()).code;
    const assignments = require('./demoStore').listAssignmentsAdmin();
    const codes = [...new Set([active, ...assignments.map((assignment) => assignment.semester)])];
    return codes.map((code) => ({ code, is_current: code === active ? 1 : 0, ...demoPeriods.get(code) }));
  });
}

async function savePeriod(code, period) {
  return withDemoFallback(async () => {
    const [result] = await db.execute('UPDATE academic_semesters SET period_start=:period_start,period_end=:period_end,period_label=:period_label WHERE code=:code', { code, ...period });
    if (!result.affectedRows) throw Object.assign(new Error('No se encontró el semestre.'), { status:404 });
  }, () => { demoPeriods.set(code, period); });
}
module.exports = { current, findByCode, listAll, savePeriod };
