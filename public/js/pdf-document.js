export async function loadPdf(url,vendor) {
  const pdfjs=await import(vendor+'pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc=vendor+'pdf.worker.mjs';
  return pdfjs.getDocument({url,isEvalSupported:false,enableXfa:false,
    cMapUrl:vendor+'cmaps/',cMapPacked:true,standardFontDataUrl:vendor+'standard_fonts/',wasmUrl:vendor+'wasm/'}).promise;
}
