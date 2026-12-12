const db=require('../config/database');
const { withDemoFallback }=require('../utils/dbFallback');
const academic=require('./model');
const Semester=require('../models/semesterModel');
const Assignment=require('../models/assignmentModel');
const Professor=require('../models/professorModel');
const Department=require('../department/model');
const { currentAssignmentCondition }=require('../utils/semesterAccess');
const memory=[];
const conflict=() => Object.assign(new Error('El documento, el semestre o el firmante cambió. Vuelve a abrirlo antes de firmar.'),{status:409});
function column(kind) { if (!['activity','grade'].includes(kind)) throw conflict(); return kind==='activity' ? 'activity_version_id' : 'grade_version_id'; }
async function list(kind,id) {
  const key=column(kind);
  return withDemoFallback(async () => { const [rows]=await db.execute(`SELECT * FROM document_signatures WHERE ${key}=? ORDER BY id`,[id]); return rows; },
    () => memory.filter((row) => row[key]===id));
}
async function context(kind,id,connection=null) {
  column(kind);
  return withDemoFallback(async () => {
    const query=connection || db;
    const sql=kind==='activity'
      ? `SELECT v.*,a.professor_id,a.semester,a.status,a.revision,a.project_name,a.activity_code,p.full_name,p.employee_number,
          (SELECT MAX(v2.id) FROM activity_versions v2 WHERE v2.activity_id=a.id) AS latest_id,
          s.is_current FROM activity_versions v JOIN complementary_activities a ON a.id=v.activity_id
          JOIN professors p ON p.id=a.professor_id JOIN academic_semesters s ON s.code=a.semester WHERE v.id=?`
      : `SELECT v.*,a.professor_id,a.semester,a.subject_id,a.group_code,p.full_name,p.full_name AS professor_name,p.employee_number,
          t.name AS subject_name,(SELECT MAX(v2.id) FROM grade_sheet_versions v2 WHERE v2.assignment_id=a.id) AS latest_id,
          (${currentAssignmentCondition}) AS is_current
          FROM grade_sheet_versions v JOIN teaching_assignments a ON a.id=v.assignment_id JOIN professors p ON p.id=a.professor_id
          JOIN subjects t ON t.id=a.subject_id WHERE v.id=?`;
    const [rows]=await query.execute(sql+(connection ? ' FOR UPDATE' : ''),[id]);
    return rows[0] || null;
  },async () => {
    if (kind==='activity') {
      for (const item of await academic.listActivities((await Semester.current()).code)) {
        const versions=await academic.versions(item.id),version=versions.find((v) => v.id===id);
        if (version) return {...item,...version,professor_id:item.professor_id,latest_id:versions[0].id,is_current:1};
      }
      return null;
    }
    const rows=await Assignment.listAllAdmin();
    for (const assignment of rows) {
      const versions=await academic.grades(assignment.id),version=versions.find((v) => v.id===id);
      if (version) return {...assignment,...version,latest_id:versions[0].id,is_current:Boolean(await Assignment.findByIdForProfessor(assignment.id,assignment.professor_id))};
    }
    return null;
  });
}
function nextRole(doc,signatures,actorId,head) {
  if (!doc?.is_current || doc.latest_id!==doc.id) return null;
  const prepared=doc.activity_id && doc.delivery_state==='prepared';
  if (doc.activity_id && (prepared ? doc.status!=='draft' || doc.prepared_revision!==doc.revision : doc.status!=='submitted')) return null;
  if (!signatures.some((row) => row.signer_role==='professor')) return doc.professor_id===actorId ? 'professor' : null;
  if (!doc.activity_id || prepared || signatures.some((row) => row.signer_role==='head')) return null;
  const snapshot=JSON.parse(doc.snapshot_json);
  return head?.active && head.id===actorId && (snapshot.head_id ? snapshot.head_id===head.id : snapshot.head_name===head.full_name) ? 'head' : null;
}
async function register(kind,id,row) {
  const key=column(kind);
  const validate=async (doc,rows,head,signer) => {
    if (!signer?.active || nextRole(doc,rows,row.signer_id,head)!==row.signer_role || (rows.at(-1)?.id || null)!==row.previous_signature_id) throw conflict();
  };
  return withDemoFallback(async () => {
    const connection=await db.getConnection();
    try {
      await connection.beginTransaction();
      const doc=await context(kind,id,connection);
      const [rows]=await connection.execute(`SELECT * FROM document_signatures WHERE ${key}=? ORDER BY id FOR UPDATE`,[id]);
      const [[head]]=await connection.query('SELECT p.id,p.full_name,p.active FROM department_leadership l JOIN professors p ON p.id=l.professor_id WHERE l.id=1 FOR UPDATE');
      const [[signer]]=await connection.execute('SELECT id,active FROM professors WHERE id=? FOR UPDATE',[row.signer_id]);
      await validate(doc,rows,head,signer);
      const inserted=await insertRecord(connection,kind,id,row);
      await connection.commit(); return inserted;
    } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  },async () => {
    await validate(await context(kind,id),await list(kind,id),await Department.getHead(),await Professor.findById(row.signer_id));
    return insertRecord(null,kind,id,row);
  });
}
async function insertRecord(connection,kind,id,row) {
  const values={activity_version_id:null,grade_version_id:null,...row,[column(kind)]:id};
  if (!connection) { const record={...values,id:memory.length+1,created_at:new Date()};memory.push(record);return record.id; }
  const keys=Object.keys(values);
  const [result]=await connection.execute(`INSERT INTO document_signatures (${keys.join(',')}) VALUES (${keys.map((key) => ':'+key).join(',')})`,values);
  return result.insertId;
}
module.exports={list,context,nextRole,register,insertRecord};
