const express=require('express');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const multer=require('multer');
const model=require('../academic/signatureModel');
const storage=require('../academic/storage');
const signaturePdf=require('../academic/signaturePdf');
const Department=require('../department/model');
const {isAdminProfessor}=require('../middleware/auth');
const withLock=require('../academic/lock');
const {signedName}=require('../academic/names');
const {cleanup}=require('../academic/upload');
const {tempUploadRoot}=require('../config/paths');
const {MAX_UPLOAD_BYTES}=require('../utils/uploadLimits');
const router=express.Router();
const handle=(fn) => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const fail=(message,status=422) => Object.assign(new Error(message),{status});
const digest=(bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const same=(a,b) => typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const uploader=multer({dest:tempUploadRoot,defParamCharset:'utf8',limits:{fileSize:MAX_UPLOAD_BYTES,files:1,fields:8,parts:10,fieldSize:2*1024*1024}}).single('files');
router.param('kind',(req,res,next,kind) => ['activity','grade'].includes(kind) ? next() : next(fail('Documento no disponible.',404)));
async function access(req,res,next) {
  const id=Number(req.params.version);
  if (!Number.isSafeInteger(id) || id<1) throw fail('Documento no disponible.',404);
  const doc=await model.context(req.params.kind,id);
  const head=await Department.getHead();
  const reviewer=isAdminProfessor(req.session.professor) || (head?.active && head.id===req.session.professor.id);
  if (!doc || (!reviewer && (doc.professor_id!==req.session.professor.id || !doc.is_current))) throw fail('Documento no disponible.',404);
  req.signatureDoc=doc; req.signatureHead=head;
  req.signatureRows=await model.list(req.params.kind,id);
  req.signatureRole=model.nextRole(doc,req.signatureRows,req.session.professor.id,head);
  req.signatureSource=req.signatureRows.at(-1) || doc;
  req.signatureReturn=doc.activity_id ? '/actividades/'+doc.activity_id : '/sabanas/materias/'+doc.assignment_id;
  next();
}
router.use('/:kind/:version',handle(access));
router.get('/:kind/:version',handle(async (req,res) => {
  req.session.signatureCsrf ||= crypto.randomBytes(32).toString('hex');
  const bytes=await storage.read(req.signatureSource);
  const info=await withLock('pdf-validation',() => signaturePdf.inspect(bytes));
  const initialMethod=info.certified ? 'upload' : ['draw','image','upload'].includes(req.query.metodo) ? req.query.metodo : 'draw';
  const title=req.signatureRole ? (initialMethod==='upload' ? (req.signatureDoc.activity_id ? 'Subir reporte firmado' : 'Subir sábana firmada')
    : req.signatureDoc.activity_id ? 'Firmar reporte' : 'Firmar sábana de calificaciones') : 'Firmas del documento';
  return res.render('academic-signature.html',{title,doc:req.signatureDoc,signatures:req.signatureRows,role:req.signatureRole,
    returnPath:req.signatureReturn,sourceHash:digest(bytes),sourceId:req.signatureRows.at(-1)?.id || 0,info,initialMethod,
    signaturePath:'/firmas/'+req.params.kind+'/'+req.params.version,csrf:req.session.signatureCsrf,saved:req.query.guardado==='1',uploaded:req.query.cargado==='1'});
}));
router.get('/:kind/:version/vista-previa',handle(async (req,res) => {
  const selected=req.query.original==='1' ? req.signatureDoc : req.query.firma ? req.signatureRows.find((row) => row.id===Number(req.query.firma)) : req.signatureSource;
  if (!selected) throw fail('Documento no disponible.',404);
  const suffix=req.query.original==='1' ? '?original=1' : req.query.firma ? '?firma='+selected.id : '';
  return res.render('academic-preview.html',{title:req.signatureDoc.activity_id ? 'Vista previa del reporte' : 'Vista previa de la sábana',
    doc:req.signatureDoc,file:selected,role:req.signatureRole,returnPath:req.signatureReturn,
    signaturePath:'/firmas/'+req.params.kind+'/'+req.params.version,pdfPath:'/firmas/'+req.params.kind+'/'+req.params.version+'/documento'+suffix});
}));
router.get('/:kind/:version/documento',handle(async (req,res) => {
  const file=req.query.original==='1' ? req.signatureDoc : req.query.firma ? req.signatureRows.find((row) => row.id===Number(req.query.firma)) : req.signatureSource;
  if (!file) throw fail('Documento no disponible.',404);
  const bytes=await storage.read(file);
  res.type('application/pdf').set('Content-Disposition','inline').set('X-Content-Type-Options','nosniff');
  return res.send(bytes);
}));
router.post('/:kind/:version',(req,res,next) => req.signatureDoc.professor_id===req.session.professor.id || req.signatureHead?.id===req.session.professor.id ? next() : next(fail('No puedes firmar esta versión.',403)),
  (req,res,next) => uploader(req,res,async (error) => { if (!error) return next(); await cleanup(req.file ? [req.file] : []); return next(fail('Revisa el tipo, tamaño y número de archivos.')); }),handle(async (req,res) => {
    let stored,temporary;
    try {
      const body=req.body;
      if (!same(body.csrf,req.session.signatureCsrf) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.token || '')) throw fail('La sesión de firma no es válida. Vuelve a abrir el documento.',403);
      if (body.consent!=='1' || !['draw','image','upload'].includes(body.method)) throw fail('Confirma que la firma es tuya y que has revisado el documento.');
      const doc=req.signatureDoc,kind=req.params.kind;
      await withLock(doc.activity_id ? 'activity-'+doc.activity_id : 'grade-'+doc.assignment_id,async () => {
        const rows=await model.list(kind,doc.id);
        if (rows.some((row) => row.request_token===body.token && row.signer_id===req.session.professor.id)) return;
        const latest=await model.context(kind,doc.id),head=await Department.getHead();
        const role=model.nextRole(latest,rows,req.session.professor.id,head);
        if (!role || Number(body.source_id)!==(rows.at(-1)?.id || 0)) throw fail('La versión o sus firmas cambiaron. Vuelve a abrir el documento.',409);
        const source=rows.at(-1) || latest,sourceBytes=await storage.read(source),hash=digest(sourceBytes);
        if (!same(body.source_hash,hash) || (rows.length && rows.at(-1).result_sha256!==hash)) throw fail('El PDF cambió desde la última revisión. Vuelve a abrirlo.',409);
        let bytes,placement=null;
        if (body.method==='upload') {
          if (!req.file || !/\.pdf$/i.test(req.file.originalname)) throw fail('Selecciona el PDF completo ya firmado.');
          bytes=await fs.readFile(req.file.path);
          if (bytes.subarray(0,5).toString()!=='%PDF-') throw fail('El archivo no es un PDF válido.');
          const before=await signaturePdf.inspect(sourceBytes),after=await signaturePdf.inspect(bytes);
          if (before.pages!==after.pages) throw fail('El PDF firmado debe conservar todas las páginas del documento original.');
          if (digest(bytes)===hash) throw fail('El archivo es idéntico al PDF pendiente. Selecciona la copia que ya firmaste.');
        } else {
          let image;
          if (body.method==='draw') {
            if (req.file || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(body.image_data || '')) throw fail('Dibuja tu firma antes de continuar.');
            image=Buffer.from(body.image_data.split(',')[1],'base64');
          } else {
            if (!req.file || req.file.size>5*1024*1024) throw fail('Selecciona tu firma en PNG o JPG de hasta 5 MB.');
            image=await fs.readFile(req.file.path);
          }
          try { placement=JSON.parse(body.placement); } catch { throw fail('Selecciona la posición de tu firma.'); }
          bytes=await signaturePdf.apply(sourceBytes,image,placement);
        }
        temporary=path.join(tempUploadRoot,'signed-'+crypto.randomUUID()+'.pdf');
        await fs.writeFile(temporary,bytes);
        const name=signedName(latest.original_name,role);
        const owner=doc.activity_id ? {...latest,id:doc.activity_id} : latest;
        stored=await storage.store(doc.activity_id ? 'pdf' : 'grade',owner,{path:temporary,originalname:name,mimetype:'application/pdf',size:bytes.length});
        await model.register(kind,doc.id,{previous_signature_id:rows.at(-1)?.id || null,signer_id:req.session.professor.id,signer_name:req.session.professor.full_name,
          signer_role:role,method:body.method,request_token:body.token,source_sha256:hash,result_sha256:digest(bytes),placement_json:placement ? JSON.stringify(placement) : null,...stored});
        stored=null;
      });
      if (doc.activity_id && doc.delivery_state==='prepared') return res.redirect('/actividades/'+doc.activity_id+'?firmado=1');
      if (!doc.activity_id) return res.redirect('/sabanas/materias/'+doc.assignment_id+'?firmado=1');
      return res.redirect('/firmas/'+kind+'/'+doc.id+'?guardado=1');
    } catch (error) { if (stored) await storage.remove(stored); throw error; }
    finally { await cleanup(req.file ? [req.file] : []); if (temporary) await fs.rm(temporary,{force:true}).catch(() => {}); }
  }));
module.exports=router;
