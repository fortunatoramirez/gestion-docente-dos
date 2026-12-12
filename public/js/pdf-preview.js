import {loadPdf} from './pdf-document.js';
for (const root of document.querySelectorAll('[data-pdf-preview]')) {
  const canvas=root.querySelector('canvas'),scroller=root.querySelector('[data-pdf-scroll]'),pages=root.querySelector('[data-pdf-page]');
  const zoom=root.querySelector('[data-pdf-zoom]'),status=root.querySelector('[data-pdf-status]'),error=root.querySelector('[data-pdf-error]');
  let pdfDoc,rendering=false,repeat=false,lastWidth=0;
  async function render() {
    if (!pdfDoc) return;
    if (rendering) {repeat=true;return;}
    rendering=true;repeat=false;root.setAttribute('aria-busy','true');pages.disabled=true;zoom.disabled=true;error.hidden=true;
    try {
      const pageNumber=Number(pages.value),page=await pdfDoc.getPage(pageNumber),base=page.getViewport({scale:1});
      const width=Math.max(100,scroller.clientWidth-26),scale=zoom.value==='fit' ? width/base.width : Number(zoom.value);
      const viewport=page.getViewport({scale}),ratio=Math.min(window.devicePixelRatio || 1,2,Math.sqrt(16000000/(viewport.width*viewport.height)));
      lastWidth=scroller.clientWidth;
      const buffer=document.createElement('canvas');
      buffer.width=Math.max(1,Math.floor(viewport.width*ratio));buffer.height=Math.max(1,Math.floor(viewport.height*ratio));
      await page.render({canvasContext:buffer.getContext('2d'),viewport,transform:[ratio,0,0,ratio,0,0]}).promise;
      canvas.width=buffer.width;canvas.height=buffer.height;canvas.getContext('2d').drawImage(buffer,0,0);
      canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
      root.dataset.renderWidth=String(lastWidth);
      status.textContent='Página '+pageNumber+' de '+pdfDoc.numPages;
    } catch {status.textContent='No fue posible mostrar esta página.';error.hidden=false;}
    finally {rendering=false;root.setAttribute('aria-busy','false');pages.disabled=false;zoom.disabled=false;if (repeat) render();}
  }
  pages.addEventListener('change',() => {scroller.scrollTop=0;scroller.scrollLeft=0;render();});
  zoom.addEventListener('change',render);
  new ResizeObserver(() => {if (pdfDoc && zoom.value==='fit' && Math.abs(scroller.clientWidth-lastWidth)>1) render();}).observe(scroller);
  try {
    pdfDoc=await loadPdf(root.dataset.documentUrl,root.dataset.pdfVendor);
    pages.replaceChildren();
    for (let index=1;index<=pdfDoc.numPages;index++) {const option=document.createElement('option');option.value=String(index);option.textContent=index+' de '+pdfDoc.numPages;pages.append(option);}
    await render();
  } catch {status.textContent='No fue posible cargar la vista previa.';error.hidden=false;root.setAttribute('aria-busy','false');}
}
