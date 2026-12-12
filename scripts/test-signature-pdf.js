const test=require('node:test');
const assert=require('node:assert/strict');
const {PDFDocument,PDFName,degrees}=require('pdf-lib');
const pdf=require('../src/academic/signaturePdf');
const names=require('../src/academic/names');
const signatureName=require('../src/utils/signatureName');
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAHgAAAAoAQMAAAAPJKxmAAAABlBMVEUAAAAAAAClZ7nPAAAAAnRSTlMA/1uRIrUAAACrSURBVHic3VAxDsIwDHSUqmFALWMHBDyBsUOl8pQ8oSOjn5an9Akd2cB3TnkCA1Wl+3yXOFeRH0SvyHHd8cyuf+14W5CnS4WhnFGWVHGUDqUEddzaxFQqxfERPWbZ8SCiUMndsZUHVCAQmZ+Bg+NCyUmk8fVK8sYruJ6Hs3c+bXkKygacMXxcATPwjlQ3RX/FSgsjzNH8c0SG4zddXDfkZNzMJYnT8P1l/xofItobtRkSpHEAAAAASUVORK5CYII=','base64');
test('firmas: nombres estables y seguros',() => {
  const owner={activity_code:'7.1',project_name:'Jefatura de departamento',employee_number:'2289',semester:'2026-3',subject_name:'SISTEMAS DE CÓMPUTO Y REDES',group_code:'BM6A'};
  assert.equal(names.gradeName(owner),'sabana_SISTEMAS_DE_COMPUTO_Y_REDES_BM6A_2026-3.pdf');
  assert.equal(names.evidenceName(owner,1,'../../imagen.PNG'),'7.1_JEFATURA_DE_DEPARTAMENTO_2289_2026-3_evidencia_01.png');
  assert.equal(names.reportName(owner,3),'7.1_JEFATURA_DE_DEPARTAMENTO_2289_2026-3_reporte_final_v3.pdf');
  assert(names.signedName('a'.repeat(250)+'.pdf','head').length<=255);
});
test('firmas: nombres antes de apellidos solo en las firmas del formato',() => {
  for (const [catalog,display] of [
    ['RAMIREZ ARZATE FORTUNATO','FORTUNATO RAMIREZ ARZATE'],
    ['SOTELO OROZCO ARTURO','ARTURO SOTELO OROZCO'],
    ['CORIA DE LOS RIOS LUIS NESTOR','LUIS NESTOR CORIA DE LOS RIOS'],
    ['DE LA CRUZ GARCIA MARIA DE LOS ANGELES','MARIA DE LOS ANGELES DE LA CRUZ GARCIA'],
    ['Z. FLORES LOPEZ CELIA','CELIA Z. FLORES LOPEZ'],
    ['CABALLERO GUADARRAMA EDUARDO ENRIQUE','EDUARDO ENRIQUE CABALLERO GUADARRAMA'],
    ['ANAYA PEDRO','PEDRO ANAYA'],['DOCENTE DE PRUEBA','DOCENTE DE PRUEBA'],['','']
  ]) assert.equal(signatureName(catalog),display);
  for (const professor of require('../data/semester-2026-3.json').profesores) {
    assert.deepEqual(signatureName(professor.nombre_fuente).split(' ').sort(),professor.nombre_fuente.split(' ').sort(),'Every name component is preserved');
  }
  const bytes=require('../src/academic/pdf').renderDocx({professor_name:'RAMIREZ ARZATE FORTUNATO',head_name:'SOTELO OROZCO ARTURO',progress:50});
  const xml=new (require('pizzip'))(bytes).file('word/document.xml').asText();
  assert(xml.includes('FORTUNATO RAMIREZ ARZATE'));assert(xml.includes('ARTURO SOTELO OROZCO'));
  assert(xml.includes('Nombre del Profesor: RAMIREZ ARZATE FORTUNATO'));
});
test('firmas: protege PDF con certificado sin reescribirlo',async () => {
  const doc=await PDFDocument.create();doc.addPage();
  doc.catalog.set(PDFName.of('AcroForm'),doc.context.obj({Fields:[{FT:'Sig',V:{ByteRange:[0,100,200,100]}}]}));
  const bytes=Buffer.from(await doc.save()),copy=Buffer.from(bytes);
  assert.equal((await pdf.inspect(bytes)).certified,true);
  await assert.rejects(pdf.apply(bytes,image,{page:1,x:.1,y:.1,width:.2,height:.05}),/certificado/);
  assert.deepEqual(bytes,copy);
});
test('firmas: valida imagen, página, límites y proporción',async () => {
  const doc=await PDFDocument.create();doc.addPage([600,800]);const bytes=Buffer.from(await doc.save());
  for (const placement of [{page:0,x:.1,y:.1,width:.2,height:.05},{page:1,x:.9,y:.9,width:.2,height:.05},{page:1,x:.1,y:.1,width:.2,height:.2}]) {
    await assert.rejects(pdf.apply(bytes,image,placement));
  }
  await assert.rejects(pdf.apply(bytes,Buffer.from('<svg/>'),{}),/PNG o JPG/);
  for (const rotation of [0,90,180,270]) {
    const source=await PDFDocument.create(),page=source.addPage([620,820]);page.setCropBox(10,10,600,800);page.setRotation(degrees(rotation));
    const original=Buffer.from(await source.save());
    const width=rotation%180 ? 800 : 600,height=rotation%180 ? 600 : 800;
    const signed=await pdf.apply(original,image,{page:1,x:.2,y:.3,width:.25,height:.25*width/height/3});
    const result=await PDFDocument.load(signed);assert.equal(result.getPageCount(),1);assert.equal(result.getPage(0).getRotation().angle,rotation);
    assert.notDeepEqual(signed,original);
  }
});
