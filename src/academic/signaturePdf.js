const { PDFDocument,PDFDict,PDFArray,PDFName,degrees }=require('pdf-lib');
const fail=(message) => Object.assign(new Error(message),{status:422});
function certified(document) {
  const seen=new Set();
  function visit(value) {
    value=document.context.lookup(value);
    if (!value || seen.has(value)) return false;
    seen.add(value);
    if (value instanceof PDFDict) {
      if (value.has(PDFName.of('ByteRange')) || value.get(PDFName.of('FT'))===PDFName.of('Sig')) return true;
      return value.values().some(visit);
    }
    return value instanceof PDFArray && value.asArray().some(visit);
  }
  return visit(document.catalog);
}
async function load(bytes) {
  try {
    const doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
    if (doc.isEncrypted || !doc.getPageCount()) throw new Error('invalid');
    return doc;
  } catch { throw fail('El PDF está dañado o protegido con contraseña.'); }
}
async function inspect(bytes) { const doc=await load(bytes); return {pages:doc.getPageCount(),certified:certified(doc)}; }
async function apply(bytes,imageBytes,placement) {
  if (!imageBytes.length || imageBytes.length>5*1024*1024) throw fail('La imagen de firma debe pesar hasta 5 MB.');
  const doc=await load(bytes);
  if (certified(doc)) throw fail('Este PDF contiene una firma con certificado. Descárgalo, fírmalo externamente y sube el PDF firmado sin modificarlo aquí.');
  let image;
  try {
    if (imageBytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
      if (imageBytes.length<24 || imageBytes.readUInt32BE(16)*imageBytes.readUInt32BE(20)>16000000) throw new Error('size');
      image=await doc.embedPng(imageBytes);
    } else if (imageBytes[0]===255 && imageBytes[1]===216) image=await doc.embedJpg(imageBytes);
    else throw new Error('format');
    if (!image.width || !image.height || image.width*image.height>16000000) throw new Error('size');
  } catch { throw fail('Selecciona una imagen PNG o JPG válida de hasta 16 megapíxeles.'); }
  const p=placement;
  if (!p || !Number.isInteger(p.page) || p.page<1 || p.page>doc.getPageCount() || !['x','y','width','height'].every((key) => typeof p[key]==='number' && Number.isFinite(p[key]))
    || p.x<0 || p.y<0 || p.width<.02 || p.width>.6 || p.height<.005 || p.height>.35 || p.x+p.width>1.00001 || p.y+p.height>1.00001) throw fail('Revisa la página, el tamaño y la posición de la firma.');
  const page=doc.getPage(p.page-1),box=page.getCropBox();
  const angle=((page.getRotation().angle%360)+360)%360;
  if (![0,90,180,270].includes(angle)) throw fail('La rotación del PDF no es compatible. Sube el documento ya firmado.');
  const displayWidth=angle%180 ? box.height : box.width,displayHeight=angle%180 ? box.width : box.height;
  const width=p.width*displayWidth,height=p.height*displayHeight;
  if (Math.abs((width/height)/(image.width/image.height)-1)>.04) throw fail('La proporción de la firma cambió. Vuelve a seleccionar su posición.');
  let x,y;
  if (angle===0) { x=box.x+p.x*box.width; y=box.y+(1-p.y-p.height)*box.height; }
  if (angle===90) { x=box.x+(p.y+p.height)*box.width; y=box.y+p.x*box.height; }
  if (angle===180) { x=box.x+(1-p.x)*box.width; y=box.y+(p.y+p.height)*box.height; }
  if (angle===270) { x=box.x+(1-p.y-p.height)*box.width; y=box.y+(1-p.x)*box.height; }
  page.drawImage(image,{x,y,width,height,rotate:degrees(angle)});
  return Buffer.from(await doc.save());
}
module.exports={apply,inspect};
