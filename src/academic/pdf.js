const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const PizZip = require('pizzip');
const Docxtemplater = require('docxtemplater');
const { PDFDocument } = require('pdf-lib');
const signatureName = require('../utils/signatureName');
const execute = promisify(execFile);
let queue = Promise.resolve();
let waiting = 0;
async function validatePdf(file) {
  if (!/\.pdf$/i.test(file.originalname)) throw new Error('La sábana de calificaciones debe ser un archivo PDF.');
  const bytes=await fs.readFile(file.path);
  if (bytes.subarray(0,5).toString()!=='%PDF-') throw new Error('El archivo seleccionado no es un PDF válido.');
  try {
    const pdf=await PDFDocument.load(bytes, { updateMetadata:false,throwOnInvalidObject:true });
    if (!pdf.getPageCount() || pdf.isEncrypted) throw new Error('invalid');
  } catch { throw new Error('El PDF está dañado o protegido con contraseña. Selecciona un PDF que pueda abrirse.'); }
  file.mimetype='application/pdf';
}
function renderDocx(snapshot) {
  const template=require('node:fs').readFileSync(path.join(__dirname,'../../templates/activities-template.docx'));
  const document=new Docxtemplater(new PizZip(template), { paragraphLoop:true,linebreaks:true,nullGetter:() => '' });
  document.render({ ...snapshot,professor_signature_name:snapshot.professor_signature_name || signatureName(snapshot.professor_name),
    head_signature_name:snapshot.head_signature_name || signatureName(snapshot.head_name),
    ...Object.fromEntries(Array.from({length:10},(_,index) => ['p'+((index+1)*10),Number(snapshot.progress)===(index+1)*10])) });
  return document.getZip().generate({ type:'nodebuffer',compression:'DEFLATE' });
}
async function createPdf(snapshot) {
  if (waiting>=8) throw Object.assign(new Error('El generador de PDF está ocupado. Intenta de nuevo en unos momentos.'), { status:503 });
  waiting++;
  const previous=queue;
  let release;
  queue=new Promise((resolve) => { release=resolve; });
  await previous;
  let directory;
  try {
    directory=await fs.mkdtemp(path.join(os.tmpdir(),'gd-activity-'));
    const input=path.join(directory,'reporte.docx');
    await fs.writeFile(input,renderDocx(snapshot));
    await execute(process.env.LIBREOFFICE_BIN || 'libreoffice',[
      '-env:UserInstallation='+pathToFileURL(path.join(directory,'profile')).href,
      '--headless','--nologo','--nodefault','--nofirststartwizard','--convert-to','pdf:writer_pdf_Export','--outdir',directory,input
    ],{ timeout:120000,maxBuffer:1024*1024,windowsHide:true });
    const bytes=await fs.readFile(path.join(directory,'reporte.pdf'));
    const pdf=await PDFDocument.load(bytes,{ updateMetadata:false });
    if (!pdf.getPageCount()) throw new Error('El PDF generado está vacío.');
    pdf.setTitle('Reporte final de Actividades Complementarias - '+snapshot.project_name);
    pdf.setAuthor(snapshot.professor_name);
    pdf.setCreator('Gestion Docente');
    return Buffer.from(await pdf.save());
  } finally {
    if (directory) await fs.rm(directory,{ recursive:true,force:true });
    waiting--; release();
  }
}
module.exports = { createPdf,renderDocx,validatePdf };
