const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { requireAuth,requirePasswordReady,requireAdmin,isAdminProfessor } = require('../middleware/auth');
const Assignment = require('../models/assignmentModel');
const Semester = require('../models/semesterModel');
const Department = require('../department/model');
const model = require('../academic/model');
const storage = require('../academic/storage');
const names = require('../academic/names');
const signatures = require('../academic/signatureModel');
const signatureName = require('../utils/signatureName');
const pdf = require('../academic/pdf');
const withLock = require('../academic/lock');
const { periodText,validatePeriod,dateOnly } = require('../academic/period');
const { gradeUpload,evidenceUpload,cleanup } = require('../academic/upload');
const { tempUploadRoot } = require('../config/paths');
const { MAX_UPLOAD_MB,MAX_FILES_PER_UPLOAD_FIELD } = require('../utils/uploadLimits');
const catalog = require('../../data/complementary-activities.json').slice().sort((a,b) => a[1].localeCompare(b[1],'es',{sensitivity:'base'}));
const router = express.Router();
const handle = (fn) => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const fail = (message,status=422) => Object.assign(new Error(message), { status });
const missing = () => fail('No se encontró esta entrega o no tienes acceso a ella.',404);
const uuid = (value) => typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const number = (value) => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : 0;
const textFields = ['objective','description','goals','activities','conclusions'];

router.use((req,res,next) => ['/sabanas','/actividades','/firmas','/admin/configuracion'].some((prefix) => req.path===prefix || req.path.startsWith(prefix+'/')) ? next() : next('router'));
router.use(requireAuth,requirePasswordReady,handle(async (req,res,next) => {
  req.semester=await Semester.current();
  const head=await Department.getHead();
  req.academicHead=head;
  req.academicActor={ admin:isAdminProfessor(req.session.professor),head:Boolean(head?.active && head.id===req.session.professor.id) };
  req.academicActor.review=req.academicActor.admin || req.academicActor.head;
  res.locals.academicActor=req.academicActor;
  res.locals.academicPage=true;
  res.locals.maxUpload=MAX_UPLOAD_MB;
  res.locals.maxFiles=MAX_FILES_PER_UPLOAD_FIELD;
  res.locals.token=crypto.randomUUID;
  req.session.signatureCsrf ||= crypto.randomBytes(32).toString('hex');
  res.locals.signatureCsrf=req.session.signatureCsrf;
  res.locals.dateOnly=dateOnly;
  res.locals.activityStem=names.activityStem;
  res.locals.gradeName=names.gradeName;
  res.set('Cache-Control','private, no-store');
  return next();
}));
router.use('/firmas',require('./signatureRoutes'));

async function selectedSemester(req) {
  const code=String(req.query.semestre || req.semester.code);
  if (code!==req.semester.code && !req.academicActor.review) throw missing();
  const semesters=await Semester.listAll();
  if (!semesters.some((semester) => semester.code===code)) throw missing();
  return { code,semesters };
}
async function gradeAssignment(req,res,next) {
  const id=number(req.params.id);
  if (!id) throw missing();
  const assignment=req.academicActor.review ? await Assignment.findDetailAdmin(id)
    : await Assignment.findByIdForProfessor(id,req.session.professor.id);
  if (!assignment) throw missing();
  req.assignment=assignment;
  req.gradeOwner=Boolean(await Assignment.findByIdForProfessor(id,req.session.professor.id));
  return next();
}
router.get('/sabanas',handle(async (req,res) => {
  const { code,semesters }=await selectedSemester(req);
  const rows=req.academicActor.review ? (await Assignment.listAllAdmin()).filter((row) => row.semester===code)
    : await Assignment.listForProfessor(req.session.professor.id);
  return res.render('academic-grades.html',{ title:'Sábanas de calificaciones',overview:true,rows,summary:await model.gradeSummary(),code,semesters });
}));
async function versionRows(req,kind,rows) {
  return Promise.all(rows.map(async (row,index) => {
    const signed=await signatures.list(kind,row.id);
    const context=index===0 ? await signatures.context(kind,row.id) : null;
    return {...row,professorSigned:signed.some((s) => s.signer_role==='professor'),headSigned:signed.some((s) => s.signer_role==='head'),
      signedStorageProvider:signed.at(-1)?.storage_provider || null,
      signRole:context ? signatures.nextRole(context,signed,req.session.professor.id,req.academicHead) : null};
  }));
}
router.use('/sabanas/materias/:id',handle(gradeAssignment));
router.get('/sabanas/materias/:id',handle(async (req,res) => res.render('academic-grades.html',{
  title:'Sábana de calificaciones',overview:false,assignment:req.assignment,versions:await versionRows(req,'grade',await model.grades(req.assignment.id)),
  canUpload:req.gradeOwner,saved:req.query.guardado==='1',signed:req.query.firmado==='1'
})));
router.post('/sabanas/materias/:id', (req,res,next) => req.gradeOwner ? next() : next(fail('Solo el profesor de la materia puede subir su sábana.',403)), gradeUpload, handle(async (req,res) => {
  let stored,versionId;
  try {
    if (!uuid(req.body.token) || req.files?.length!==1) throw fail('Selecciona un PDF y vuelve a intentar la carga.');
    const file=req.files[0];
    if (req.body.signed==='1' && (typeof req.body.csrf!=='string' || req.body.csrf!==req.session.signatureCsrf)) throw fail('Vuelve a abrir la sábana antes de registrar su firma.',403);
    if (!file.size || file.originalname.length>255 || /[\x00-\x1f\x7f]/.test(file.originalname)) throw fail('El nombre o el contenido del archivo no es válido.');
    try { await withLock('pdf-validation',() => pdf.validatePdf(file)); } catch (error) { throw fail(error.message); }
    await withLock('grade-'+req.assignment.id,async () => {
      const previous=(await model.grades(req.assignment.id)).find((row) => row.upload_token===req.body.token);
      if (previous) {versionId=previous.id;return;}
      const hash=req.body.signed==='1' ? crypto.createHash('sha256').update(await fs.readFile(file.path)).digest('hex') : null;
      file.originalname=names.gradeName(req.assignment);
      stored=await storage.store('grade',req.assignment,file);
      const signature=hash ? {previous_signature_id:null,signer_id:req.session.professor.id,signer_name:req.assignment.professor_name,
        signer_role:'professor',method:'upload',request_token:req.body.token,source_sha256:hash,result_sha256:hash,placement_json:null,
        ...stored,original_name:names.signedName(stored.original_name,'professor')} : null;
      versionId=await model.addGrade({ assignment_id:req.assignment.id,professor_id:req.assignment.professor_id,subject_id:req.assignment.subject_id,
        group_code:req.assignment.group_code,semester:req.assignment.semester,upload_token:req.body.token,...stored,signature });
      stored=null;
    });
    const signed=(await signatures.list('grade',versionId)).some((row) => row.signer_role==='professor');
    if (!signed) return res.redirect('/firmas/grade/'+versionId+'?cargado=1');
    req.session.reportSuccessMessage=`Sábana de calificaciones guardada y firmada: ${req.assignment.subject_name} (${req.assignment.group_code}).`;
    return res.redirect('/dashboard');
  } catch (error) { if (stored) await storage.remove(stored); throw error; }
  finally { await cleanup(req.files || []); }
}));
router.get('/sabanas/materias/:id/versiones/:version',handle(async (req,res) => {
  const file=(await model.grades(req.assignment.id)).find((row) => row.id===number(req.params.version));
  if (!file) throw missing();
  const signatures=await require('../academic/signatureModel').list('grade',file.id);
  return storage.download(req.query.original==='1' ? file : signatures.at(-1) || file,res);
}));

router.get('/actividades',handle(async (req,res) => {
  const { code,semesters }=await selectedSemester(req);
  return res.render('academic-activities.html',{ title:'Actividades Complementarias',department:false,rows:await model.listActivities(code,req.session.professor.id),
    signedPending:await model.signedDrafts(code,req.session.professor.id),catalog,code,semesters,current:code===req.semester.code,error:null });
}));
router.get('/actividades/departamento',handle(async (req,res) => {
  if (!req.academicActor.review) throw fail('No tienes acceso a las actividades del departamento.',403);
  const { code,semesters }=await selectedSemester(req);
  return res.render('academic-activities.html',{ title:'Actividades Complementarias',department:true,rows:await model.listActivities(code),
    signedPending:await model.signedDrafts(code),catalog,code,semesters,current:code===req.semester.code,error:null });
}));
router.post('/actividades',handle(async (req,res) => {
  const code=String(req.body.activity_code || '');
  const selected=catalog.find(([key]) => key===code);
  const name=selected?.[1] || (code==='otro' ? String(req.body.project_name || '').trim() : '');
  if (!name || name.length>220 || /[\x00-\x1f\x7f]/.test(name)) throw fail('Selecciona una actividad o escribe su nombre en Otro (hasta 220 caracteres).');
  const key=selected ? code : 'otro_'+crypto.createHash('sha256').update(name.normalize('NFKC').toLocaleLowerCase('es-MX')).digest('hex');
  const id=await model.createActivity({ professor_id:req.session.professor.id,semester:req.semester.code,activity_code:code,activity_key:key,project_name:name });
  return res.redirect('/actividades/'+id);
}));
router.use('/actividades/:id',handle(async (req,res,next) => {
  const activity=await model.findActivity(number(req.params.id));
  if (!activity) throw missing();
  req.activity=activity;
  req.activityOwner=activity.professor_id===req.session.professor.id && activity.semester===req.semester.code;
  if (!req.activityOwner && !req.academicActor.review) throw missing();
  if (!['GET','HEAD'].includes(req.method) && !req.activityOwner) throw fail('Solo el profesor puede modificar sus actividades del semestre actual.',403);
  return next();
}));
async function activityView(req,res) {
  const all=await versionRows(req,'activity',await model.versions(req.activity.id));
  const prepared=all[0]?.delivery_state==='prepared' && all[0].prepared_revision===req.activity.revision ? all[0] : null;
  const versions=all.filter((row) => row.delivery_state!=='prepared');
  const frozen=req.activity.status==='submitted' && versions[0] ? JSON.parse(versions[0].snapshot_json) : prepared ? JSON.parse(prepared.snapshot_json) : null;
  return res.render('academic-activity.html',{
    title:req.activity.project_name,activity:req.activity,evidence:await model.evidence(req.activity.id),versions,prepared,
    archivedPrepared:all.filter((row) => row.delivery_state==='prepared' && row.id!==prepared?.id),
    editable:req.activityOwner && req.activity.status==='draft',canReopen:req.activityOwner && req.activity.status==='submitted',
    periodLabel:frozen?.period || periodText(await Semester.findByCode(req.activity.semester)),saved:req.query.guardado==='1',signed:req.query.firmado==='1'
  });
}
router.get('/actividades/:id',handle(activityView));
function formData(body,required) {
  const data={};
  const progress=String(body.progress ?? '');
  if (!/^(?:[1-9]0|100)$/.test(progress)) throw fail('Selecciona un porcentaje de avance: 10, 20, 30, 40, 50, 60, 70, 80, 90 o 100.');
  data.progress=Number(progress);
  for (const field of textFields) {
    data[field]=String(body[field] || '').trim();
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(data[field])) throw fail('El texto contiene caracteres no válidos. Revisa los campos del reporte.');
    if (data[field].length>5000 || (required && !data[field])) throw fail('Completa objetivo, descripción, metas, actividades y conclusiones (hasta 5000 caracteres por campo).');
  }
  return data;
}
router.post('/actividades/:id',handle(async (req,res) => {
  if (!['draft','sign','sign_external','submit'].includes(req.body.action) || !/^\d+$/.test(String(req.body.revision))) throw fail('Vuelve a abrir el reporte antes de guardarlo.');
  const data=formData(req.body,req.body.action!=='draft');
  const preparingSignature=['sign','sign_external'].includes(req.body.action);
  let stored,signatureVersion;
  let generated;
  try {
    await withLock('activity-'+req.activity.id,async () => {
      const head=req.body.action!=='draft' ? await Department.getHead() : null;
      if (req.body.action!=='draft' && !head?.active) throw fail('El administrador debe designar al jefe de departamento antes de firmar o entregar el reporte final. Puedes guardar un borrador.');
      await model.saveDraft(req.activity.id,Number(req.body.revision),data);
      if (req.body.action==='draft') return;
      const activity=await model.findActivity(req.activity.id);
      const evidence=await model.evidence(activity.id);
      const previous=await model.versions(activity.id);
      const prepared=previous[0];
      const frozen=prepared ? JSON.parse(prepared.snapshot_json) : null;
      const preserveSigned=prepared && (await signatures.list('activity',prepared.id)).length>0;
      if (prepared?.delivery_state==='prepared' && prepared.prepared_revision===activity.revision && frozen.head_id===head.id && frozen.head_name===head.full_name
        && (frozen.signature_name_order==='given_first' || preserveSigned)) {
        if (preparingSignature) signatureVersion=prepared.id;
        else await model.publishPrepared(activity.id,activity.revision,prepared.id);
        return;
      }
      const version=previous.length+1;
      const semester=await Semester.findByCode(activity.semester);
      const snapshot={ professor_name:activity.full_name,head_name:head.full_name,head_id:head.id,project_name:activity.project_name,period:periodText(semester),
        professor_signature_name:signatureName(activity.full_name),head_signature_name:signatureName(head.full_name),signature_name_order:'given_first',
        progress:data.progress,...data,semester:activity.semester,period_start:dateOnly(semester.period_start),period_end:dateOnly(semester.period_end),
        attachments:evidence.map((file,index) => `${index+1}. ${file.original_name}`).join('\n') || 'Sin documentos anexados.',
        evidence:evidence.map((file) => ({ id:file.id,name:file.original_name })),
        prepared_at:preparingSignature ? new Date().toISOString() : null,submitted_at:req.body.action==='submit' ? new Date().toISOString() : null };
      try {
        const bytes=await pdf.createPdf(snapshot);
        generated=path.join(tempUploadRoot,'activity-'+crypto.randomUUID()+'.pdf');
        await fs.writeFile(generated,bytes);
        const name=names.reportName(activity,version);
        stored=await storage.store('pdf',activity,{ path:generated,originalname:name,mimetype:'application/pdf',size:bytes.length });
        const row={version_number:version,snapshot_json:JSON.stringify(snapshot),...stored};
        if (preparingSignature) signatureVersion=await model.prepare(activity.id,activity.revision,row);
        else await model.submit(activity.id,activity.revision,row);
        stored=null;
      } catch (error) {
        if (stored) { await storage.remove(stored); stored=null; }
        if (error.status===409) throw error;
        throw fail('El borrador quedó guardado, pero no fue posible generar o guardar el PDF. Abre de nuevo el reporte e intenta entregarlo.',503);
      }
    });
    if (req.body.action==='draft' && req.get('Accept')==='application/json') {
      return res.json({ revision:(await model.findActivity(req.activity.id)).revision });
    }
    if (signatureVersion) return res.redirect('/firmas/activity/'+signatureVersion+(req.body.action==='sign_external' ? '?metodo=upload' : ''));
    return res.redirect('/actividades/'+req.activity.id+'?guardado=1');
  } finally { if (generated) await fs.rm(generated,{ force:true }).catch(() => {}); }
}));
router.post('/actividades/:id/corregir',handle(async (req,res) => {
  await withLock('activity-'+req.activity.id,() => model.reopen(req.activity.id));
  return res.redirect('/actividades/'+req.activity.id);
}));
router.post('/actividades/:id/evidencias',(req,res,next) => req.activity.status==='draft' ? next() : next(fail('Prepara una corrección antes de agregar evidencias a un reporte entregado.',409)),evidenceUpload,handle(async (req,res) => {
  const stored=[];
  try {
    if (!uuid(req.body.token) || !req.files?.length) throw fail('Selecciona al menos un archivo.');
    if (req.files.some((file) => !file.size || file.originalname.length>255 || /[\x00-\x1f\x7f]/.test(file.originalname))) throw fail('Revisa los nombres y el contenido de los archivos seleccionados.');
    await withLock('activity-'+req.activity.id,async () => {
      const old=await model.evidence(req.activity.id);
      const rows=[];
      for (let index=0;index<req.files.length;index++) {
        const token=crypto.createHash('sha256').update(req.body.token+':'+index).digest('hex').slice(0,36);
        if (old.some((file) => file.upload_token===token)) continue;
        req.files[index].originalname=names.evidenceName(req.activity,old.length+rows.length+1,req.files[index].originalname);
        const file=await storage.store('evidence',req.activity,req.files[index]);
        stored.push(file); rows.push({ activity_id:req.activity.id,upload_token:token,...file });
      }
      if (rows.length) await model.addEvidenceBatch(req.activity.id,rows);
      stored.length=0;
    });
    return res.redirect('/actividades/'+req.activity.id+'?guardado=1#evidencias');
  } catch (error) { for (const file of stored) await storage.remove(file); throw error; }
  finally { await cleanup(req.files || []); }
}));
router.get('/actividades/:id/evidencias/:file',handle(async (req,res) => {
  const file=(await model.evidence(req.activity.id)).find((row) => row.id===number(req.params.file));
  if (!file) throw missing(); return storage.download(file,res);
}));
router.get('/actividades/:id/pdf/:version',handle(async (req,res) => {
  const file=(await model.versions(req.activity.id)).find((row) => row.id===number(req.params.version));
  if (!file) throw missing();
  const signatures=await require('../academic/signatureModel').list('activity',file.id);
  return storage.download(req.query.original==='1' ? file : signatures.at(-1) || file,res);
}));

async function renderSettings(req,res,error=null,values=null) {
  const semesters=await Semester.listAll();
  const code=String(req.query.semestre || req.params.code || req.semester.code);
  const semester=semesters.find((row) => row.code===code);
  if (!semester) throw missing();
  return res.render('academic-settings.html',{ title:'Configuración de semestres',semesters,semester:{ ...semester,...values },error,saved:req.query.guardado==='1' });
}
router.get('/admin/configuracion',requireAdmin,handle((req,res) => renderSettings(req,res)));
router.post('/admin/configuracion/semestres/:code',requireAdmin,handle(async (req,res) => {
  if (!(await Semester.listAll()).some((row) => row.code===req.params.code)) throw missing();
  let period;
  try { period=validatePeriod(req.body); } catch (error) { res.status(422); return renderSettings(req,res,error.message,req.body); }
  await Semester.savePeriod(req.params.code,period);
  return res.redirect('/admin/configuracion?semestre='+encodeURIComponent(req.params.code)+'&guardado=1');
}));
router.use((error,req,res,next) => {
  if (!(error.status>=400 && error.status<500) && error.status!==503) return next(error);
  return res.status(error.status).render('error.html',{ title:error.status===404 ? 'Entrega no disponible' : 'Revisa la entrega',message:error.message });
});
module.exports=router;
