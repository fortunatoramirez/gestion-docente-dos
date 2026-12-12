const form=document.querySelector('[data-signature-form]');
if (form) {
  const error=form.querySelector('[data-signature-error]'),submit=form.querySelector('[data-signature-submit]');
  const padCanvas=form.querySelector('[data-signature-pad]'),stage=form.querySelector('[data-pdf-stage]'),canvas=form.querySelector('[data-pdf-canvas]');
  const preview=form.querySelector('[data-signature-preview]'),pageSelect=form.querySelector('[data-signature-page]'),size=form.querySelector('[data-signature-size]');
  const imageInput=form.querySelector('[data-signature-image]'),pdfInput=form.querySelector('[data-signed-pdf]'),status=form.querySelector('[data-preview-status]');
  const pad=new window.SignaturePad(padCanvas,{penColor:'#111111',minWidth:1,maxWidth:2.5});
  let pdf,viewport,rendering=false,busy=false,image=null,mode='draw',position={x:.15,y:.65,width:.25,height:.08},loadedPage=0,imageGeneration=0;
  function resizePad() {
    const data=pad.toData(),ratio=Math.min(window.devicePixelRatio || 1,2),width=padCanvas.parentElement.clientWidth;
    if (!width) return;
    padCanvas.width=width*ratio; padCanvas.height=180*ratio; padCanvas.getContext('2d').scale(ratio,ratio); pad.clear(); pad.fromData(data);
  }
  new ResizeObserver(resizePad).observe(padCanvas.parentElement); resizePad();
  function modeValue() { return form.querySelector('[name="method"]:checked').value; }
  function ready() { submit.disabled=busy || (mode!=='upload' && (!viewport || !image || rendering || loadedPage!==Number(pageSelect.value))) || (mode==='upload' && !pdfInput.files.length); }
  function place() {
    if (!image || !viewport) { preview.hidden=true; ready(); return; }
    let width=Number(size.value)/100,height=width*viewport.width/viewport.height*image.height/image.width;
    if (height>.3) { width*=.3/height; height=.3; }
    position={x:Math.max(0,Math.min(position.x,1-width)),y:Math.max(0,Math.min(position.y,1-height)),width,height};
    Object.assign(preview.style,{left:position.x*100+'%',top:position.y*100+'%',width:width*100+'%',height:height*100+'%'});
    preview.hidden=false; preview.src=image.src;
    form.elements.placement.value=JSON.stringify({page:Number(pageSelect.value),...position}); ready();
  }
  async function setImage(src) {
    const generation=++imageGeneration,selectedMode=mode;
    image=null; preview.hidden=true; ready();
    const candidate=new Image(); candidate.src=src; await candidate.decode();
    if (generation!==imageGeneration || selectedMode!==mode) return;
    if (!candidate.width || !candidate.height || candidate.width*candidate.height>16000000) throw new Error('Selecciona una imagen de hasta 16 megapíxeles.');
    image=candidate; place();
  }
  function drawing() {
    error.textContent='';
    if (pad.isEmpty()) { image=null; preview.hidden=true; ready(); return; }
    const context=padCanvas.getContext('2d'),pixels=context.getImageData(0,0,padCanvas.width,padCanvas.height);
    let left=padCanvas.width,top=padCanvas.height,right=0,bottom=0;
    for (let y=0;y<pixels.height;y++) for (let x=0;x<pixels.width;x++) if (pixels.data[(y*pixels.width+x)*4+3]) {left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
    const cropped=document.createElement('canvas'); cropped.width=Math.max(1,right-left+5); cropped.height=Math.max(1,bottom-top+5);
    cropped.getContext('2d').drawImage(padCanvas,left-2,top-2,cropped.width,cropped.height,0,0,cropped.width,cropped.height);
    form.elements.image_data.value=cropped.toDataURL('image/png');
    setImage(form.elements.image_data.value).catch((e) => {error.textContent=e.message;});
  }
  pad.addEventListener('endStroke',drawing);
  form.querySelector('[data-clear-signature]').addEventListener('click',() => {pad.clear();form.elements.image_data.value='';drawing();});
  async function render() {
    if (!pdf || rendering) return;
    rendering=true;ready();const wanted=Number(pageSelect.value);
    try {
      const page=await pdf.getPage(wanted),base=page.getViewport({scale:1});
      viewport=page.getViewport({scale:Math.min(1.5,900/base.width)});
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);stage.style.aspectRatio=viewport.width+'/'+viewport.height;
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
      loadedPage=wanted; status.textContent='';
    } catch { viewport=null;status.textContent='No fue posible mostrar el PDF. Puedes descargarlo y subir una copia firmada.'; }
    finally {rendering=false;place();if (wanted!==Number(pageSelect.value)) render();}
  }
  function changeMode() {
    mode=modeValue();imageGeneration++;error.textContent='';image=null;preview.hidden=true;
    form.querySelectorAll('[data-mode]').forEach((panel) => {panel.hidden=panel.dataset.mode!==mode;panel.querySelectorAll('input').forEach((input) => {input.disabled=panel.hidden;input.required=!panel.hidden;});});
    form.querySelector('[data-placement-panel]').hidden=mode==='upload';
    if (mode==='draw') {resizePad();drawing();}
    if (mode==='image' && imageInput.files.length) imageInput.dispatchEvent(new Event('change'));
    ready();
  }
  form.querySelectorAll('[name="method"]').forEach((radio) => radio.addEventListener('change',changeMode));
  imageInput.addEventListener('change',async () => {
    error.textContent='';image=null;preview.hidden=true;ready();const file=imageInput.files[0];if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name) || file.size>5*1024*1024) {error.textContent='Selecciona una imagen PNG o JPG de hasta 5 MB.';return;}
    try {
      const data=await new Promise((resolve,reject) => {const reader=new FileReader();reader.onload=() => resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
      await setImage(data);
    } catch {error.textContent='No fue posible abrir esta imagen.';}
  });
  pdfInput.addEventListener('change',ready);pageSelect.addEventListener('change',render);size.addEventListener('input',place);
  function move(event) {
    if (!image || rendering) return;const rect=stage.getBoundingClientRect();
    position.x=(event.clientX-rect.left)/rect.width-position.width/2;position.y=(event.clientY-rect.top)/rect.height-position.height/2;place();
  }
  stage.addEventListener('pointerdown',(event) => {event.preventDefault();stage.setPointerCapture(event.pointerId);move(event);});
  stage.addEventListener('pointermove',(event) => {if (stage.hasPointerCapture(event.pointerId)) move(event);});
  stage.addEventListener('keydown',(event) => {
    const delta={ArrowLeft:[-.005,0],ArrowRight:[.005,0],ArrowUp:[0,-.005],ArrowDown:[0,.005]}[event.key];
    if (delta) {event.preventDefault();position.x+=delta[0];position.y+=delta[1];place();}
  });
  form.addEventListener('submit',(event) => {
    if (busy || submit.disabled) {event.preventDefault();return;}
    if (mode==='draw' && pad.isEmpty()) {event.preventDefault();error.textContent='Dibuja tu firma.';return;}
    busy=true;ready();const overlay=document.querySelector('[data-academic-overlay]');
    overlay.querySelector('[data-academic-message]').textContent='Guardando la firma y conservando el PDF original.';overlay.hidden=false;
  });
  window.addEventListener('pageshow',() => {busy=false;ready();});
  changeMode();
  try {
    const pdfjs=await import(form.dataset.vendor+'pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=form.dataset.vendor+'pdf.worker.mjs';
    pdf=await pdfjs.getDocument({url:form.dataset.previewUrl,isEvalSupported:false,enableXfa:false,
      cMapUrl:form.dataset.vendor+'cmaps/',cMapPacked:true,standardFontDataUrl:form.dataset.vendor+'standard_fonts/',wasmUrl:form.dataset.vendor+'wasm/'}).promise;
    await render();
  } catch {status.textContent='No fue posible mostrar el PDF. Puedes descargarlo y subir una copia firmada.';ready();}
}
