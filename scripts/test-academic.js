const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const { PDFDocument }=require('pdf-lib');

test('sábanas PDF, periodos y actividades complementarias por HTTP',async (t) => {
  const sql=process.env.ACADEMIC_TEST_SQL==='1';
  const realPdf=process.env.ACTIVITY_PDF_REAL==='1';
  const uploads=await fs.mkdtemp(path.join(os.tmpdir(),'gd-academic-test-'));
  const database='gd_dept_test_'+crypto.randomBytes(8).toString('hex');
  Object.assign(process.env,{ NODE_ENV:'test',DB_NAME:database,DB_DEMO_FALLBACK:sql ? 'false' : 'true',SESSION_STORE:'memory',APP_BASE_PATH:'/prueba',
    APP_SESSION_SECRET:'academic-tests-only',ACTIVE_SEMESTER:'2026-3',STORAGE_DRIVER:'local',ADMIN_EMPLOYEE_NUMBERS:'TEST-A',UPLOAD_DIR:uploads,MAX_UPLOAD_MB:'1' });
  if (!sql) Object.assign(process.env,{ DB_HOST:'127.0.0.1',DB_PORT:'1' });
  let connection,server,pool;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (pool) await pool.end();
    if (connection) { await connection.query('DROP DATABASE IF EXISTS '+database); await connection.end(); }
    assert.equal(path.dirname(uploads),os.tmpdir());
    assert(path.basename(uploads).startsWith('gd-academic-test-'));
    await fs.rm(uploads,{ recursive:true,force:true });
  });
  if (sql) {
    const mysql=require('mysql2/promise');
    connection=await mysql.createConnection({ ...require('../src/config/mysql'),database:undefined,multipleStatements:true });
    await connection.query('CREATE DATABASE '+database+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await connection.query('USE '+database);
    const schema=await fs.readFile(path.join(__dirname,'../db/schema.sql'),'utf8');
    await connection.query(schema.slice(schema.indexOf('CREATE TABLE')));
    await connection.execute("INSERT INTO academic_semesters(code,label,is_current) VALUES ('2026-3','Agosto-diciembre 2026',1),('2027-1','Siguiente',0)");
    await connection.query('ALTER TABLE academic_semesters DROP COLUMN period_start,DROP COLUMN period_end,DROP COLUMN period_label');
    await require('./migrate-academic')(); await require('./migrate-academic')();
    await require('./migrate-signatures')(); await require('./migrate-signatures')();
    await connection.query('ALTER TABLE activity_versions DROP COLUMN delivery_state,DROP COLUMN prepared_revision');
    await require('./migrate-signing-flow')(); await require('./migrate-signing-flow')();
  }
  pool=require('../src/config/database');
  const model=require('../src/academic/model');
  const pdf=require('../src/academic/pdf');
  const storage=require('../src/academic/storage');
  const Professor=require('../src/models/professorModel');
  const Assignment=require('../src/models/assignmentModel');
  const Subject=require('../src/models/subjectModel');
  const Department=require('../src/department/model');
  const { validDate,periodText }=require('../src/academic/period');
  assert(!validDate('2026-02-30')); assert(validDate('2028-02-29'));
  assert.equal(periodText({ code:'2026-3',period_label:'AGOSTO-DICIEMBRE' }),'AGOSTO-DICIEMBRE');
  async function makePdf(label) { const doc=await PDFDocument.create(); doc.addPage().drawText(label); return Buffer.from(await doc.save()); }
  if (!realPdf) pdf.createPdf=async () => makePdf('Institutional report test');
  const app=require('../src/app');
  server=await new Promise((resolve) => { const instance=app.listen(0,'127.0.0.1',() => resolve(instance)); });
  const prefix='/prueba',origin='http://127.0.0.1:'+server.address().port;
  const request=(route,user,body) => fetch(origin+prefix+route,{ redirect:'manual',headers:user ? { Cookie:user.cookie } : {},
    method:body ? 'POST' : 'GET',body:body instanceof FormData ? body : body ? new URLSearchParams(body) : undefined });
  async function account(number,name) {
    const id=await Professor.create({ employee_number:number,full_name:name,email:null,department:'Prueba',active:1,temporary_password:'temporal-de-prueba' });
    await Professor.setPassword(id,'academic-test-password',{ mustChange:false });
    const login=await request('/login',null,{ employee_number:number,password:'academic-test-password' });
    assert.equal(login.status,302);
    return { id,cookie:login.headers.get('set-cookie').split(';')[0] };
  }
  const admin=await account('TEST-A','ADMINISTRACION DE PRUEBA');
  const teacher=await account('TEST-P','DOCENTE DE PRUEBA');
  const head=await account('TEST-H','JEFE DE PRUEBA');
  const other=await account('TEST-O','OTRO DOCENTE');
  const subject=await Subject.create({ name:'MATERIA DE PRUEBA',subject_code:'TEST',credits:4 });
  const course=await Assignment.create({ professor_id:teacher.id,subject_id:subject,group_code:'BT1',career:null,semester:'2026-3',active:1 });
  const gradePath='/sabanas/materias/'+course;
  let activityId,activityPath,firstVersion,firstBytes;
  const fields={ progress:'80',objective:'Objetivo del proyecto.',description:'Descripción completa del proyecto.',goals:'Dos metas cuantificables.',activities:'Actividades realizadas y documentadas.',conclusions:'Conclusiones del trabajo realizado.' };
  function filesForm(files,token=crypto.randomUUID()) {
    const form=new FormData(); form.set('token',token);
    for (const [name,bytes] of files) form.append('files',new Blob([bytes]),name);
    return form;
  }
  async function currentRevision() { return (await model.findActivity(activityId)).revision; }
  async function switchSemester(code) {
    if (sql) { await connection.execute('UPDATE academic_semesters SET is_current=0 WHERE is_current=1'); await connection.execute('UPDATE academic_semesters SET is_current=1 WHERE code=?',[code]); }
    else process.env.ACTIVE_SEMESTER=code;
  }

  await t.test('periodos solo para administración y campos seguros',async () => {
    let running=0,peak=0;
    const withLock=require('../src/academic/lock');
    await Promise.all(Array.from({length:12},(_,index) => withLock('capacity-test-'+index,async () => {
      running++; peak=Math.max(peak,running); await new Promise((resolve) => setTimeout(resolve,10)); running--;
    })));
    assert(peak<=3,'Concurrent jobs must leave database pool capacity for their own queries');
    assert.equal((await request('/actividades')).status,302);
    assert.equal((await request('/admin/configuracion',teacher)).status,403);
    assert.equal((await request('/admin/configuracion',head)).status,403);
    assert.equal((await request('/admin/configuracion',admin)).status,200);
    assert.equal((await request('/admin/configuracion/semestres/2026-3',admin,{ period_start:'2026-12-31',period_end:'2026-01-01' })).status,422);
    assert.equal((await request('/admin/configuracion/semestres/2026-3',admin,{ period_label:'AGOSTO-DICIEMBRE 2026' })).status,302);
    assert.equal((await request('/admin/configuracion/semestres/no-existe',admin,{ period_label:'OTRO' })).status,404);
  });
  await t.test('PDF reales, versiones, reintentos, permisos y asociación por materia/grupo',async () => {
    const v1=await makePdf('Grade sheet v1'),v2=await makePdf('Grade sheet v2');
    assert.equal((await request(gradePath,other)).status,404);
    assert.equal((await request(gradePath,teacher,filesForm([['mal.pdf','not a pdf']]))).status,422);
    assert.equal((await request(gradePath,teacher,filesForm([['mal.txt',v1]]))).status,422);
    assert.equal((await request(gradePath,teacher,filesForm([['uno.pdf',v1],['dos.pdf',v2]]))).status,422);
    assert.equal((await request(gradePath,teacher,filesForm([['grande.pdf',Buffer.alloc(2*1024*1024)]]))).status,422);
    const token=crypto.randomUUID();
    const repeated=await Promise.all([request(gradePath,teacher,filesForm([['sabana.pdf',v1]],token)),request(gradePath,teacher,filesForm([['sabana.pdf',v1]],token))]);
    assert(repeated.every((response) => response.status===302));
    assert.equal((await model.grades(course)).length,1);
    assert.equal((await request(gradePath,teacher,filesForm([['sabana.pdf',v2]]))).status,302);
    const versions=await model.grades(course);
    assert.equal(versions.length,2); assert.equal(versions[0].assignment_id,course);
    assert.deepEqual(Buffer.from(await (await request(gradePath+'/versiones/'+versions[1].id,teacher)).arrayBuffer()),v1);
    assert.deepEqual(Buffer.from(await (await request(gradePath+'/versiones/'+versions[0].id,teacher)).arrayBuffer()),v2);
    assert.equal((await request(gradePath+'/versiones/'+versions[0].id,other)).status,404);
    assert.match(await (await request('/dashboard',teacher)).text(),/Firmar sábana/);
    assert.equal((await request(gradePath,admin,filesForm([['sabana.pdf',v1]]))).status,403);
    await Department.setHead(head.id);
    assert.equal((await request(gradePath,head)).status,200);
    assert.equal((await request(gradePath,head,filesForm([['sabana.pdf',v1]]))).status,403);
    const assignment=await Assignment.findByIdAdmin(course);
    await assert.rejects(Assignment.update(course,{...assignment,professor_id:other.id}),{status:409},'A grade sheet preserves its original professor, subject and group');
    const moving=await Assignment.create({professor_id:teacher.id,subject_id:subject,group_code:'BT2',career:null,semester:'2026-3',active:1});
    const originalStore=storage.store;
    storage.store=async (...args) => {const result=await originalStore(...args);const row=await Assignment.findByIdAdmin(moving);await Assignment.update(moving,{...row,professor_id:other.id});return result;};
    try {assert.equal((await request('/sabanas/materias/'+moving,teacher,filesForm([['cambio.pdf',v1]]))).status,409);}
    finally {storage.store=originalStore;}
    assert.equal((await model.grades(moving)).length,0,'An upload cannot be registered after assignment ownership changes');
  });
  await t.test('catálogo, Otro, un reporte por actividad y sin exigir tiempo completo',async () => {
    const page=await (await request('/actividades',teacher)).text();
    const options=[...page.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].filter((match) => !['','otro'].includes(match[1]));
    const labels=options.map((match) => match[2]);
    assert.deepEqual(labels,labels.slice().sort((a,b) => a.localeCompare(b,'es',{sensitivity:'base'})));
    assert(labels.includes('SECRETARIADO DE ACADEMIA (SAC)'));assert(labels.includes('COORDINACION DE POSGRADO (73)'));
    assert.match(page,/<details class="academic-section" open>/);
    const response=await request('/actividades',teacher,{ activity_code:'R721' });
    assert.equal(response.status,302); activityPath=response.headers.get('location').slice(prefix.length); activityId=Number(activityPath.split('/').at(-1));
    assert.equal((await request('/actividades',teacher,{ activity_code:'R721' })).headers.get('location'),prefix+activityPath);
    assert.equal((await request('/actividades',teacher,{ activity_code:'otro',project_name:'' })).status,422);
    const custom=await request('/actividades',teacher,{ activity_code:'otro',project_name:'Diseño de recursos propios' });
    assert.equal(custom.status,302); assert.notEqual(custom.headers.get('location'),prefix+activityPath);
    const code=await request('/actividades',teacher,{ activity_code:'7.1' });
    const row=await model.findActivity(Number(code.headers.get('location').split('/').at(-1)));
    assert.equal(row.activity_code,'7.1');
    assert.equal((await request(activityPath,other)).status,404);
    assert.equal((await request('/actividades/departamento',teacher)).status,403);
    assert.equal((await request('/actividades/departamento',head)).status,200);
    assert.equal((await request(activityPath,head,{ ...fields,action:'draft',revision:'0' })).status,403);
  });
  await t.test('evidencias acumulativas, borrador y control de conflictos',async () => {
    const upload=activityPath+'/evidencias';
    const token=crypto.randomUUID();
    const first=() => request(upload,teacher,filesForm([['uno.txt','evidencia 1'],['dos.txt','evidencia 2']],token));
    assert((await Promise.all([first(),first()])).every((response) => response.status===302));
    assert.equal((await model.evidence(activityId)).length,2);
    assert.equal((await request(upload,teacher,filesForm([['tres.txt','evidencia 3']]))).status,302);
    assert.equal((await model.evidence(activityId)).length,3);
    assert.equal((await request(activityPath,teacher,{ ...fields,action:'draft',revision:'0' })).status,409);
    for (const progress of ['0','1','11','85','101','20.5']) assert.equal((await request(activityPath,teacher,{ ...fields,progress,action:'draft',revision:String(await currentRevision()) })).status,422);
    assert.equal((await request(activityPath,teacher,{ ...fields,objective:'',action:'submit',revision:String(await currentRevision()) })).status,422);
    assert.equal((await request(activityPath,teacher,{ ...fields,action:'draft',revision:String(await currentRevision()) })).status,302);
    const autosave=await fetch(origin+prefix+activityPath,{ method:'POST',headers:{ Cookie:teacher.cookie,Accept:'application/json' },body:new URLSearchParams({ ...fields,action:'draft',revision:String(await currentRevision()) }) });
    assert.equal(autosave.status,200); assert.equal((await autosave.json()).revision,await currentRevision());
    const item=(await model.evidence(activityId))[0];
    assert.equal(await (await request(activityPath+'/evidencias/'+item.id,head)).text(),'evidencia 1');
    assert.equal((await request(activityPath+'/evidencias/'+item.id,other)).status,404);
    const original=storage.store;
    const before=await model.evidence(activityId);
    const filesBefore=(await fs.readdir(uploads,{ recursive:true })).sort();
    let count=0;
    storage.store=async (...args) => { if (++count===2) throw new Error('Expected storage failure'); return original(...args); };
    try { assert.equal((await request(upload,teacher,filesForm([['cuatro.txt','4'],['cinco.txt','5']]))).status,500); }
    finally { storage.store=original; }
    assert.deepEqual(await model.evidence(activityId),before,'Failed batch must not partially register files');
    assert.deepEqual((await fs.readdir(uploads,{ recursive:true })).sort(),filesBefore,'Failed batch must remove every newly stored file');
  });
  await t.test('entrega final PDF, datos congelados y corrección sin sobrescribir',async () => {
    await Department.setHead(null);
    assert.equal((await request(activityPath,teacher,{ ...fields,action:'submit',revision:String(await currentRevision()) })).status,422);
    await Department.setHead(head.id);
    assert.equal((await request(activityPath,teacher,{ ...fields,action:'submit',revision:String(await currentRevision()) })).status,302);
    const versions=await model.versions(activityId); assert.equal(versions.length,1); firstVersion=versions[0];
    const snapshot=JSON.parse(firstVersion.snapshot_json);
    assert.equal(snapshot.professor_name,'DOCENTE DE PRUEBA'); assert.equal(snapshot.head_name,'JEFE DE PRUEBA');
    assert.equal(snapshot.period,'AGOSTO-DICIEMBRE 2026'); assert.equal(snapshot.evidence.length,3); assert(snapshot.attachments.includes('R721_PROYECTOS_DE_INVESTIGACION_TEST-P_2026-3_evidencia_03.txt'));
    firstBytes=Buffer.from(await (await request(activityPath+'/pdf/'+firstVersion.id,head)).arrayBuffer());
    const document=await PDFDocument.load(firstBytes); assert(document.getPageCount()>0);
    if (realPdf) { assert(document.getPageCount()>=2); assert(document.getTitle().includes('Actividades Complementarias')); }
    assert.equal((await request(activityPath+'/pdf/'+firstVersion.id,other)).status,404);
    assert.equal((await request(activityPath+'/evidencias',teacher,filesForm([['tarde.txt','late']]))).status,409);
    await request('/admin/configuracion/semestres/2026-3',admin,{ period_start:'2026-08-17',period_end:'2026-12-18',period_label:'' });
    await Department.setHead(other.id);
    const frozen=await (await request(activityPath,teacher)).text(); assert(frozen.includes('AGOSTO-DICIEMBRE 2026'));
    assert.deepEqual(Buffer.from(await (await request(activityPath+'/pdf/'+firstVersion.id,teacher)).arrayBuffer()),firstBytes);
    assert.equal((await request(activityPath+'/corregir',teacher,{})).status,302);
    assert.equal((await request(activityPath,teacher,{ ...fields,progress:'100',action:'submit',revision:String(await currentRevision()) })).status,302);
    const corrected=await model.versions(activityId); assert.equal(corrected.length,2);
    const latest=JSON.parse(corrected[0].snapshot_json); assert.equal(latest.head_name,'OTRO DOCENTE'); assert(latest.period.includes('17 de agosto'));
    assert.deepEqual(Buffer.from(await (await request(activityPath+'/pdf/'+firstVersion.id,teacher)).arrayBuffer()),firstBytes);
    if (sql) { await require('./migrate-academic')(); assert.equal((await model.versions(activityId)).length,2); }
    assert.equal((await request('/admin',other)).status,403,'Head remains non-administrator');
  });
  await t.test('firmas visuales, PDF externos intactos, permisos y versiones inmutables',async () => {
    const signatures=require('../src/academic/signatureModel');
    const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAHgAAAAoAQMAAAAPJKxmAAAABlBMVEUAAAAAAAClZ7nPAAAAAnRSTlMA/1uRIrUAAACrSURBVHic3VAxDsIwDHSUqmFALWMHBDyBsUOl8pQ8oSOjn5an9Akd2cB3TnkCA1Zl+3yXOFeRH0SvyHHd8cyuf+14W5CnS4WhnFGWVHGUDqUEddzaxFQqxfERPWbZ8SCiUMndsZUHVCAQmZ+Bg+NCyUmk8fVK8sYruJ6Hs3c+bXkKygacMXxcATPwjlQ3RX/FSgsjzNH8c0SG4zddXDfkZNzMJYnT8P1l/xofItobtRkSpHEAAAAASUVORK5CYII=','base64');
    const grade=(await model.grades(course))[0];
    const gradeSignature='/firmas/grade/'+grade.id;
    const document=await PDFDocument.load(await storage.read(grade));
    const {width,height}=document.getPage(0).getSize();
    const placement=JSON.stringify({page:1,x:.15,y:.6,width:.25,height:.25*width/height/3});
    async function signatureForm(route,user,method='draw',file=null) {
      const response=await request(route,user); assert.equal(response.status,200);
      const html=await response.text(),form=new FormData();
      for (const name of ['csrf','token','source_hash','source_id']) { const value=html.match(new RegExp('name="'+name+'" value="([^"]*)"'));assert(value,'Missing '+name);form.set(name,value[1]); }
      form.set('consent','1');form.set('method',method);
      if (method==='draw') form.set('image_data','data:image/png;base64,'+image.toString('base64'));
      form.set('placement',placement);
      if (file) form.set('files',new Blob([file[1]]),file[0]);
      return form;
    }
    assert.equal((await request(gradeSignature,other)).status,200,'Current head may inspect but not sign other grade sheets');
    assert.equal((await request(gradeSignature,other,new FormData())).status,403);
    const denied=await signatureForm(gradeSignature,teacher);denied.set('csrf','invalid');
    assert.equal((await request(gradeSignature,teacher,denied)).status,403);
    const stale=await signatureForm(gradeSignature,teacher);stale.set('source_hash','0'.repeat(64));
    assert.equal((await request(gradeSignature,teacher,stale)).status,409);
    const malformed=await signatureForm(gradeSignature,teacher);malformed.set('placement','{}');
    assert.equal((await request(gradeSignature,teacher,malformed)).status,422);
    const drawing=await signatureForm(gradeSignature,teacher);
    assert.equal((await request(gradeSignature,teacher,drawing)).status,302);
    assert.equal((await request(gradeSignature,teacher,drawing)).status,302,'Safe retry is idempotent');
    const signed=(await signatures.list('grade',grade.id))[0];assert.equal(signed.method,'draw');assert.equal(signed.signer_id,teacher.id);
    const signedBytes=await storage.read(signed);assert.notDeepEqual(signedBytes,await storage.read(grade));
    assert.deepEqual(Buffer.from(await (await request(gradeSignature+'/documento?original=1',teacher)).arrayBuffer()),await storage.read(grade));
    assert.deepEqual(Buffer.from(await (await request(gradePath+'/versiones/'+grade.id,teacher)).arrayBuffer()),signedBytes);
    assert.equal((await request(gradeSignature,teacher,new FormData())).status,403,'A new signature attempt cannot reuse a signed role');
    const version=(await model.versions(activityId))[0],route='/firmas/activity/'+version.id;
    assert.equal((await request(route,other,new FormData())).status,403,'Head cannot sign before professor');
    assert.equal((await request(route,admin,new FormData())).status,403,'Administration does not impersonate signers');
    const activityOriginal=await storage.read(version);
    const originalDoc=await PDFDocument.load(activityOriginal),size=originalDoc.getPage(0).getSize();
    const activityPlacement=JSON.stringify({page:1,x:.15,y:.6,width:.25,height:.25*size.width/size.height/3});
    const imageForm=await signatureForm(route,teacher,'image',['firma.png',image]);imageForm.set('placement',activityPlacement);
    assert.equal((await request(route,teacher,imageForm)).status,302);
    const professorSignature=(await signatures.list('activity',version.id))[0];
    assert.equal(professorSignature.method,'image');
    const originalSigned=await storage.read(professorSignature),external=await PDFDocument.load(originalSigned);
    external.getPage(0).drawText('Head signature supplied externally',{x:80,y:50,size:10});
    const externalBytes=Buffer.from(await external.save());
    const externalForm=await signatureForm(route,other,'upload',['firmado.pdf',externalBytes]);
    await Department.setHead(head.id);
    assert.equal((await request(route,other,externalForm)).status,404,'Revoking head takes effect immediately');
    await Department.setHead(other.id);
    const filesBeforeSignature=(await fs.readdir(uploads,{recursive:true})).sort(),storeBeforeSignature=storage.store;
    storage.store=async (...args) => {const result=await storeBeforeSignature(...args);await Department.setHead(head.id);return result;};
    try {assert.equal((await request(route,other,externalForm)).status,409,'Head revocation during storage must stop the signature commit');}
    finally {storage.store=storeBeforeSignature;await Department.setHead(other.id);}
    assert.equal((await signatures.list('activity',version.id)).length,1);
    assert.deepEqual((await fs.readdir(uploads,{recursive:true})).sort(),filesBeforeSignature,'Rejected signature removes only the new file');
    assert.equal((await request(route,other,externalForm)).status,302);
    const chain=await signatures.list('activity',version.id);assert.equal(chain.length,2);assert.equal(chain[1].previous_signature_id,chain[0].id);
    assert.deepEqual(await storage.read(chain[1]),externalBytes,'Uploaded signed PDFs remain byte-for-byte intact');
    assert.deepEqual(await storage.read(version),activityOriginal,'Original unsigned version is not changed');
    assert.deepEqual(await storage.read(professorSignature),originalSigned,'Professor signed copy is retained after head signs');
    assert.equal((await request(route+'/vista-previa',teacher)).status,200);
    assert.equal((await request(route+'/vista-previa',admin)).status,200);
    assert.equal((await request(route+'/vista-previa',head)).status,404,'An ordinary teacher cannot preview another dossier');
    assert.equal((await request(route+'/vista-previa?firma=999999',teacher)).status,404);
    assert.deepEqual(Buffer.from(await (await request(route+'/documento',teacher)).arrayBuffer()),externalBytes,'Preview serves the latest signed copy without rewriting');
    assert.equal((await request(activityPath+'/corregir',teacher,{})).status,302);
    assert.equal((await request(route,teacher)).status,200,'Signed historical copies remain available during correction');
    assert.equal((await request(activityPath,teacher,{...fields,action:'submit',revision:String(await currentRevision())})).status,302);
    const replacement=(await model.versions(activityId))[0];assert.equal((await signatures.list('activity',replacement.id)).length,0,'Corrections never inherit signatures');
    assert.deepEqual(await storage.read(chain[1]),externalBytes);
    const uploaded=await makePdf('Previously signed grade sheet');
    const initial=filesForm([['already-signed.pdf',uploaded]]);
    const html=await (await request(gradePath,teacher)).text();initial.set('csrf',html.match(/name="csrf" value="([^"]+)"/)[1]);initial.set('signed','1');
    assert.equal((await request(gradePath,teacher,initial)).status,302);
    const newGrade=(await model.grades(course))[0],registered=await signatures.list('grade',newGrade.id);
    assert.equal(registered.length,1);assert.equal(registered[0].method,'upload');assert.deepEqual(await storage.read(registered[0]),uploaded);
    assert.equal((await request('/firmas/grade/'+grade.id,teacher,stale)).status,409,'Superseded grade sheets cannot receive new signatures');
    const created=await request('/actividades',teacher,{activity_code:'R722'}),draftPath=created.headers.get('location').slice(prefix.length),draftId=Number(draftPath.split('/').at(-1));
    const sendDraft=(action,data=fields) => request(draftPath,teacher,{...data,action,revision:String(draft.revision)});
    let draft=await model.findActivity(draftId);
    const preparedResponse=await sendDraft('sign');assert.equal(preparedResponse.status,302);assert.match(preparedResponse.headers.get('location'),/\/firmas\/activity\/\d+$/);
    draft=await model.findActivity(draftId);assert.equal(draft.status,'draft');
    const prepared=(await model.versions(draftId))[0],preparedPath='/firmas/activity/'+prepared.id;
    assert.equal(prepared.delivery_state,'prepared');assert.equal(prepared.prepared_revision,draft.revision);
    const preparedBytes=await storage.read(prepared);
    assert.equal(signatures.nextRole(await signatures.context('activity',prepared.id),[],other.id,await Department.getHead()),null,'Head cannot sign a report before delivery');
    assert.equal((await sendDraft('sign')).headers.get('location'),prefix+preparedPath,'Unchanged signing preparation reuses the same version');
    const preparedDoc=await PDFDocument.load(preparedBytes),preparedSize=preparedDoc.getPage(0).getSize();
    const form=await signatureForm(preparedPath,teacher);form.set('placement',JSON.stringify({page:1,x:.15,y:.6,width:.25,height:.25*preparedSize.width/preparedSize.height/3}));
    assert.equal((await request(preparedPath,teacher,form)).headers.get('location'),prefix+draftPath+'?firmado=1');
    assert.equal((await model.findActivity(draftId)).status,'draft');
    let htmlDraft=await (await request(draftPath,teacher)).text();assert(htmlDraft.includes('Reporte pendiente de entrega'));assert(!htmlDraft.includes('<h2>Reportes entregados</h2>'));
    assert(htmlDraft.includes('Firmado, falta enviar el reporte.'));assert(htmlDraft.includes('Enviar reporte firmado'));
    assert((await model.signedDrafts('2026-3',teacher.id)).includes(draftId));
    assert((await (await request('/actividades',teacher)).text()).includes('Firmado, falta enviar'));
    const legacy=JSON.parse(prepared.snapshot_json);delete legacy.signature_name_order;
    if (sql) await connection.execute('UPDATE activity_versions SET snapshot_json=? WHERE id=?',[JSON.stringify(legacy),prepared.id]);
    else prepared.snapshot_json=JSON.stringify(legacy);
    assert.equal((await sendDraft('submit')).status,302);
    draft=await model.findActivity(draftId);assert.equal(draft.status,'submitted');
    assert.equal((await model.versions(draftId)).length,1,'Delivery publishes the exact already signed PDF without regeneration');
    assert.equal((await model.versions(draftId))[0].delivery_state,'submitted');
    assert.deepEqual(await storage.read(prepared),preparedBytes);
    assert(!(await model.signedDrafts('2026-3',teacher.id)).includes(draftId));
    assert(!(await (await request(draftPath,teacher)).text()).includes('Firmado, falta enviar el reporte.'));
    assert.equal(signatures.nextRole(await signatures.context('activity',prepared.id),await signatures.list('activity',prepared.id),other.id,await Department.getHead()),'head');
    assert.equal((await request(draftPath+'/corregir',teacher,{})).status,302);draft=await model.findActivity(draftId);
    await sendDraft('sign');draft=await model.findActivity(draftId);const pending=(await model.versions(draftId))[0];
    const changed={...fields,objective:'Objetivo corregido después de preparar la firma.'};
    assert.equal((await sendDraft('draft',changed)).status,302);draft=await model.findActivity(draftId);
    assert.equal(signatures.nextRole(await signatures.context('activity',pending.id),[],teacher.id,await Department.getHead()),null,'Editing or adding evidence invalidates a prepared snapshot');
    htmlDraft=await (await request(draftPath,teacher)).text();assert(htmlDraft.includes('Versiones para firma anteriores'));
    assert.equal((await sendDraft('sign',changed)).status,302);assert.equal((await model.versions(draftId)).length,3);
    assert.equal((await signatures.list('activity',(await model.versions(draftId))[0].id)).length,0);
    draft=await model.findActivity(draftId);
    const unsignedLegacy=(await model.versions(draftId))[0],legacySnapshot=JSON.parse(unsignedLegacy.snapshot_json),legacyBytes=await storage.read(unsignedLegacy);
    delete legacySnapshot.signature_name_order;
    if (sql) await connection.execute('UPDATE activity_versions SET snapshot_json=? WHERE id=?',[JSON.stringify(legacySnapshot),unsignedLegacy.id]);
    else unsignedLegacy.snapshot_json=JSON.stringify(legacySnapshot);
    assert.equal((await sendDraft('sign',changed)).status,302);
    const refreshed=(await model.versions(draftId))[0];assert.notEqual(refreshed.id,unsignedLegacy.id);assert.equal(JSON.parse(refreshed.snapshot_json).signature_name_order,'given_first');
    assert.deepEqual(await storage.read(unsignedLegacy),legacyBytes,'Unsigned legacy PDFs are versioned rather than overwritten');
    if (sql) await require('./migrate-signatures')();
  });
  await t.test('reporte final: descarga y carga externa visibles sin entregar antes de tiempo',async () => {
    const signatures=require('../src/academic/signatureModel');
    const created=await request('/actividades',teacher,{activity_code:'R711'});
    const route=created.headers.get('location').slice(prefix.length),id=Number(route.split('/').at(-1));
    assert.equal((await request(route,admin,{...fields,action:'sign_external',revision:'0'})).status,403);
    const prepared=await request(route,teacher,{...fields,action:'sign_external',revision:'0'});
    assert.equal(prepared.status,302);assert.match(prepared.headers.get('location'),/\/firmas\/activity\/\d+\?metodo=upload$/);
    const version=(await model.versions(id))[0],signatureRoute='/firmas/activity/'+version.id;
    assert.equal(version.delivery_state,'prepared');assert.equal((await model.findActivity(id)).status,'draft');
    const repeated=await request(route,teacher,{...fields,action:'sign_external',revision:String((await model.findActivity(id)).revision)});
    assert.equal(repeated.headers.get('location'),prepared.headers.get('location'));assert.equal((await model.versions(id)).length,1);
    assert.equal((await model.findActivity(id)).status,'draft','Choosing external signing must never publish the report');
    const html=await (await request(signatureRoute+'?metodo=upload',teacher)).text();
    assert(html.includes('Subir reporte firmado'));assert(html.includes('Descargar para firmar'));
    assert.match(html,/value="upload" checked/);assert.match(html,/data-signed-pdf required/);
    assert.match(await (await request(signatureRoute,teacher)).text(),/value="draw" checked/);
    assert.match(await (await request(signatureRoute+'?metodo=invalido',teacher)).text(),/value="draw" checked/);
    const original=Buffer.from(await (await request(signatureRoute+'/documento',teacher)).arrayBuffer());
    assert.deepEqual(original,await storage.read(version));
    const document=await PDFDocument.load(original);document.getPage(0).drawText('Firma manuscrita aportada por el docente',{x:60,y:65,size:9});
    const external=Buffer.from(await document.save());
    function form(bytes,name='reporte_firmado.pdf') {
      const body=new FormData();
      for (const key of ['csrf','token','source_hash','source_id']) body.set(key,html.match(new RegExp('name="'+key+'" value="([^"]*)"'))[1]);
      body.set('method','upload');body.set('consent','1');body.set('files',new Blob([bytes]),name);return body;
    }
    assert.equal((await request(signatureRoute,teacher,form(original))).status,422,'An unchanged unsigned PDF is rejected');
    assert.equal((await request(signatureRoute,teacher,form('not a pdf'))).status,422);
    const denied=form(external);denied.set('csrf','no-valido');assert.equal((await request(signatureRoute,teacher,denied)).status,403);
    const uploaded=await request(signatureRoute,teacher,form(external));assert.equal(uploaded.status,302);assert.equal(uploaded.headers.get('location'),prefix+route+'?firmado=1');
    const copies=await signatures.list('activity',version.id);assert.equal(copies.length,1);assert.equal(copies[0].method,'upload');
    assert.equal(copies[0].signer_id,teacher.id);assert.deepEqual(await storage.read(copies[0]),external);assert.deepEqual(await storage.read(version),original);
    assert.equal((await model.findActivity(id)).status,'draft');assert((await (await request(route,teacher)).text()).includes('Enviar reporte firmado'));
    const submitted=await request(route,teacher,{...fields,action:'submit',revision:String((await model.findActivity(id)).revision)});assert.equal(submitted.status,302);
    assert.equal((await model.findActivity(id)).status,'submitted');assert.equal((await model.versions(id)).length,1);
    assert.deepEqual(Buffer.from(await (await request(route+'/pdf/'+version.id,teacher)).arrayBuffer()),external,'Delivery reuses the exact externally signed PDF');
    assert.deepEqual(await storage.read(version),original,'The original unsigned report remains available after delivery');
    const headHtml=await (await request(route,other)).text();assert(headHtml.includes('Subir PDF firmado'));
  });
  await t.test('cambio de semestre durante una carga y consulta histórica protegida',async () => {
    const filesBefore=(await fs.readdir(uploads,{ recursive:true })).sort();
    const originalStore=storage.store;
    const count=(await model.grades(course)).length;
    storage.store=async (...args) => { const result=await originalStore(...args); await switchSemester('2027-1'); return result; };
    try { assert.equal((await request(gradePath,teacher,filesForm([['cambio.pdf',await makePdf('Semester changed')]]))).status,409); }
    finally { storage.store=originalStore; }
    assert.equal((await model.grades(course)).length,count);
    assert.equal((await request(activityPath,teacher)).status,404);
    assert.equal((await request(activityPath+'/pdf/'+firstVersion.id,teacher)).status,404);
    assert.equal((await request(gradePath,teacher)).status,404);
    assert.equal((await request(activityPath,other)).status,200);
    assert.equal((await request(gradePath,other)).status,200);
    assert.equal((await request(activityPath+'/corregir',teacher,{})).status,404);
    assert.equal((await request(activityPath+'/corregir',admin,{})).status,403);
    await switchSemester('2026-3');
    assert.equal((await request(activityPath+'/corregir',teacher,{})).status,302);
    const originalPdf=pdf.createPdf;
    pdf.createPdf=async (snapshot) => { const bytes=await originalPdf(snapshot); await switchSemester('2027-1'); return bytes; };
    try { assert.equal((await request(activityPath,teacher,{ ...fields,action:'submit',revision:String(await currentRevision()) })).status,409); }
    finally { pdf.createPdf=originalPdf; }
    assert.equal((await model.versions(activityId)).length,3,'A submission must not be registered in a closed semester');
    assert.deepEqual(await fs.readdir(path.join(uploads,'tmp')),[]);
    assert.deepEqual((await fs.readdir(uploads,{ recursive:true })).sort(),filesBefore,'Semester races must not leave orphan files');
  });
});
