const db = require('../config/database');
const { withDemoFallback } = require('../utils/dbFallback');
const Semester = require('../models/semesterModel');
const Professor = require('../models/professorModel');
const Assignment = require('../models/assignmentModel');
const { currentAssignmentCondition } = require('../utils/semesterAccess');
const memory = { grade_sheet_versions:[], complementary_activities:[], activity_evidence:[], activity_versions:[] };
const files = ['original_name','stored_name','mime_type','size_bytes','path','storage_provider','storage_key'];
const activitySelect = 'SELECT a.*,p.full_name,p.employee_number FROM complementary_activities a JOIN professors p ON p.id=a.professor_id';
function conflict() { return Object.assign(new Error('El semestre o el reporte cambió. Vuelve a abrirlo antes de guardar.'), { status:409 }); }
function put(table, row) { const item={ ...row, id:memory[table].length+1, created_at:new Date() }; memory[table].push(item); return item.id; }
function metadata(row) { return Object.fromEntries(files.map((key) => [key,row[key]])); }
async function insertFile(table, parent, row) {
  const keys=[parent, ...(table === 'activity_versions' ? ['version_number','snapshot_json'] : ['upload_token']), ...files];
  return withDemoFallback(async () => {
    const connection=await db.getConnection();
    try {
    await connection.beginTransaction();
    const [result] = await connection.execute(`INSERT INTO ${table} (${keys.join(',')})
      SELECT ${keys.map((key) => ':'+key).join(',')} FROM teaching_assignments a JOIN professors p ON p.id=a.professor_id
      WHERE a.id=:assignment_id AND a.professor_id=:professor_id AND a.subject_id=:subject_id
        AND a.group_code=:group_code AND a.semester=:semester AND p.active=1 AND ${currentAssignmentCondition}`, row);
    if (!result.affectedRows) throw conflict();
    if (row.signature) await require('./signatureModel').insertRecord(connection,'grade',result.insertId,row.signature);
    await connection.commit();
    return result.insertId;
    } catch (error) { await connection.rollback();throw error; } finally { connection.release(); }
  }, async () => {
    const assignment=await Assignment.findByIdAdmin(row.assignment_id);
    if (!assignment || ['professor_id','subject_id','group_code','semester'].some((key) => String(assignment[key])!==String(row[key]))
      || !(await Professor.findById(assignment.professor_id))?.active || !await Assignment.findByIdForProfessor(assignment.id,assignment.professor_id)) throw conflict();
    const id=put(table, row);
    if (row.signature) await require('./signatureModel').insertRecord(null,'grade',id,row.signature);
    return id;
  });
}
async function grades(assignmentId) {
  return withDemoFallback(async () => {
    const [rows]=await db.execute('SELECT * FROM grade_sheet_versions WHERE assignment_id=? ORDER BY id DESC',[assignmentId]); return rows;
  }, () => memory.grade_sheet_versions.filter((row) => row.assignment_id===assignmentId).slice().reverse());
}
async function gradeCounts(professorId = null) {
  return withDemoFallback(async () => {
    const [rows]=await db.execute(`SELECT g.assignment_id,COUNT(*) AS count FROM grade_sheet_versions g
      JOIN teaching_assignments a ON a.id=g.assignment_id ${professorId === null ? '' : 'WHERE a.professor_id=?'} GROUP BY g.assignment_id`, professorId === null ? [] : [professorId]);
    return Object.fromEntries(rows.map((row) => [row.assignment_id,row.count]));
  }, async () => {
    const counts={};
    for (const row of memory.grade_sheet_versions) {
      const assignment = professorId === null ? null : await Assignment.findByIdAdmin(row.assignment_id);
      if (professorId === null || assignment?.professor_id===professorId) counts[row.assignment_id]=(counts[row.assignment_id] || 0)+1;
    }
    return counts;
  });
}
async function findActivity(id) {
  return withDemoFallback(async () => { const [rows]=await db.execute(activitySelect+' WHERE a.id=?',[id]); return rows[0] || null; }, async () => {
    const row=memory.complementary_activities.find((item) => item.id===id);
    if (!row) return null;
    const professor=await Professor.findById(row.professor_id);
    return { ...row, full_name:professor.full_name, employee_number:professor.employee_number };
  });
}
async function listActivities(semester, professorId = null) {
  return withDemoFallback(async () => {
    const [rows]=await db.execute(activitySelect+' WHERE a.semester=?'+(professorId === null ? '' : ' AND a.professor_id=?')+' ORDER BY p.full_name,a.project_name,a.id', professorId === null ? [semester] : [semester,professorId]); return rows;
  }, async () => {
    const rows=memory.complementary_activities.filter((row) => row.semester===semester && (professorId === null || row.professor_id===professorId));
    return Promise.all(rows.map((row) => findActivity(row.id)));
  });
}
async function createActivity(row) {
  return withDemoFallback(async () => {
    const [result]=await db.execute(`INSERT INTO complementary_activities
      (professor_id,semester,activity_code,activity_key,project_name,objective,description,goals,activities,conclusions)
      SELECT :professor_id,s.code,:activity_code,:activity_key,:project_name,'','','','','' FROM academic_semesters s WHERE s.code=:semester AND s.is_current=1
      ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`, row);
    if (!result.insertId) throw conflict();
    return result.insertId;
  }, async () => {
    if ((await Semester.current()).code!==row.semester) throw conflict();
    const existing=memory.complementary_activities.find((item) => item.professor_id===row.professor_id && item.semester===row.semester && item.activity_key===row.activity_key);
    return existing?.id || put('complementary_activities',{ ...row, objective:'',description:'',goals:'',activities:'',conclusions:'',progress:0,revision:0,status:'draft' });
  });
}
async function changeDraft(id, sqlWork, demoWork) {
  return withDemoFallback(async () => {
    const connection=await db.getConnection();
    try {
      await connection.beginTransaction();
      const [[row]]=await connection.execute(`SELECT a.* FROM complementary_activities a JOIN academic_semesters s ON s.code=a.semester
        WHERE a.id=? AND s.is_current=1 AND a.status='draft' FOR UPDATE`,[id]);
      if (!row) throw conflict();
      const result=await sqlWork(connection,row);
      await connection.commit(); return result;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  }, async () => {
    const row=memory.complementary_activities.find((item) => item.id===id);
    if (!row || row.status!=='draft' || row.semester!==(await Semester.current()).code) throw conflict();
    return demoWork(row);
  });
}
async function saveDraft(id, revision, data) {
  const check=(row) => { if (row.revision!==revision) throw conflict(); };
  return changeDraft(id, async (connection,row) => {
    check(row);
    await connection.execute(`UPDATE complementary_activities SET progress=:progress,objective=:objective,description=:description,
      goals=:goals,activities=:activities,conclusions=:conclusions,revision=revision+1 WHERE id=:id`,{ id,...data });
  }, (row) => { check(row); Object.assign(row,data,{ revision:row.revision+1 }); });
}
async function addEvidenceBatch(id, rows) {
  return changeDraft(id, async (connection) => {
    const keys=['activity_id','upload_token',...files];
    for (const row of rows) await connection.execute(`INSERT INTO activity_evidence (${keys.join(',')}) VALUES (${keys.map((key) => ':'+key).join(',')})`,row);
    await connection.execute('UPDATE complementary_activities SET revision=revision+1 WHERE id=?',[id]);
  }, (activity) => { rows.forEach((row) => put('activity_evidence',row)); activity.revision++; });
}
async function evidence(id) {
  return withDemoFallback(async () => { const [rows]=await db.execute('SELECT * FROM activity_evidence WHERE activity_id=? ORDER BY id',[id]); return rows; }, () => memory.activity_evidence.filter((row) => row.activity_id===id));
}
async function versions(id) {
  return withDemoFallback(async () => { const [rows]=await db.execute('SELECT * FROM activity_versions WHERE activity_id=? ORDER BY version_number DESC',[id]); return rows; }, () => memory.activity_versions.filter((row) => row.activity_id===id).slice().reverse());
}
async function submit(id, revision, row) {
  const check=(item) => { if (item.revision!==revision) throw conflict(); };
  return changeDraft(id, async (connection,item) => {
    check(item);
    const keys=['activity_id','version_number','snapshot_json',...files];
    const [result]=await connection.execute(`INSERT INTO activity_versions (${keys.join(',')}) VALUES (${keys.map((key) => ':'+key).join(',')})`,{ activity_id:id,...row });
    await connection.execute("UPDATE complementary_activities SET status='submitted',submitted_at=NOW(),revision=revision+1 WHERE id=?",[id]);
    return result.insertId;
  }, (item) => { check(item); const result=put('activity_versions',{ activity_id:id,...row }); item.status='submitted'; item.revision++; return result; });
}
async function reopen(id) {
  return withDemoFallback(async () => {
    const [result]=await db.execute(`UPDATE complementary_activities a JOIN academic_semesters s ON s.code=a.semester
      SET a.status='draft',a.revision=a.revision+1 WHERE a.id=? AND a.status='submitted' AND s.is_current=1`,[id]);
    if (!result.affectedRows) throw conflict();
  }, async () => {
    const row=memory.complementary_activities.find((item) => item.id===id);
    if (!row || row.status!=='submitted' || row.semester!==(await Semester.current()).code) throw conflict();
    row.status='draft'; row.revision++;
  });
}
module.exports = { grades,gradeCounts,addGrade:(row) => insertFile('grade_sheet_versions','assignment_id',row),
  findActivity,listActivities,createActivity,saveDraft,addEvidenceBatch,evidence,versions,submit,reopen,metadata };
