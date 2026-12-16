(function () {
  document.querySelectorAll('[data-activity-select]').forEach(function (select) {
    const other=select.form.querySelector('[data-other-activity]');
    function change() {
      const enabled=select.value==='otro';
      other.hidden=!enabled;
      other.querySelector('input').disabled=!enabled;
      other.querySelector('input').required=enabled;
    }
    select.addEventListener('change',change); change();
  });
  document.querySelectorAll('[data-academic-drop]').forEach(function (box) {
    const input=box.querySelector('input[type="file"]');
    const list=input.form.querySelector('[data-pending-files]');
    const error=input.form.querySelector('[data-file-error]');
    const max=Number(box.dataset.maxFiles), bytes=Number(box.dataset.maxMb)*1024*1024;
    let selected=[];
    function filename(file,index) {
      if (box.dataset.fileName) return box.dataset.fileName;
      if (!box.dataset.evidencePrefix) return file.name;
      const extension=file.name.match(/\.[a-z0-9]{1,12}$/i)?.[0].toLowerCase() || '.bin';
      return box.dataset.evidencePrefix+String(Number(box.dataset.evidenceStart)+index).padStart(2,'0')+extension;
    }
    function render() {
      const transfer=new DataTransfer(); selected.forEach(function (file,index) {
        const name=filename(file,index);
        transfer.items.add(name===file.name ? file : new File([file],name,{type:file.type,lastModified:file.lastModified}));
      }); input.files=transfer.files;
      list.replaceChildren();
      selected.forEach(function (file,index) {
        const item=document.createElement('li'), name=document.createElement('span'), remove=document.createElement('button');
        name.textContent=filename(file,index)+' ('+(file.size/1024/1024).toFixed(2)+' MB)';
        if (filename(file,index)!==file.name) {const original=document.createElement('small');original.textContent='Original: '+file.name;name.append(original);}
        remove.type='button'; remove.textContent='Quitar'; remove.setAttribute('aria-label','Quitar '+filename(file,index));
        remove.addEventListener('click',function () { selected.splice(index,1); render(); });
        item.append(name,remove); list.append(item);
      });
      let message=selected.length>max ? 'Selecciona hasta '+max+' archivos por carga.' : '';
      if (selected.some(function (file) { return file.size>bytes || !file.size; })) message='Cada archivo debe tener contenido y no exceder '+box.dataset.maxMb+' MB.';
      if (input.accept && selected.some(function (file) { return !/\.pdf$/i.test(file.name); })) message='Selecciona únicamente archivos PDF.';
      error.textContent=message; input.setCustomValidity(message);
    }
    function add(files) {
      const incoming=Array.from(files);
      if (max===1) selected=incoming;
      else incoming.forEach(function (file) { if (!selected.some(function (old) { return old.name===file.name && old.size===file.size && old.lastModified===file.lastModified; })) selected.push(file); });
      render();
    }
    input.addEventListener('change',function () { add(input.files); });
    box.addEventListener('dragover',function (event) { event.preventDefault(); box.classList.add('is-dragging'); });
    box.addEventListener('dragleave',function () { box.classList.remove('is-dragging'); });
    box.addEventListener('drop',function (event) { event.preventDefault(); box.classList.remove('is-dragging'); add(event.dataTransfer.files); });
  });
  const report=document.querySelector('[data-activity-report]');
  if (report) report.addEventListener('input',function () {
    report.dataset.dirty='1';const sign=report.querySelector('[name="action"][value="sign"]');if (sign) sign.textContent='Firmar en línea';
    const external=report.querySelector('[name="action"][value="sign_external"]');if (external) external.hidden=false;
    const ready=document.querySelector('[data-signature-ready]'),state=document.querySelector('[data-prepared-state]');
    if (ready) ready.hidden=true;if (state) state.textContent='Cambios pendientes de guardar y firmar.';
  });
  document.querySelectorAll('[data-grade-upload-submit]').forEach(function (button) {
    const checkbox=button.form.querySelector('[name="signed"]');
    function change() { button.textContent=checkbox.checked ? 'Guardar sábana firmada' : 'Guardar y firmar sábana'; }
    checkbox.addEventListener('change',change);change();
  });
  document.querySelectorAll('[data-academic-form]').forEach(function (form) {
    form.addEventListener('submit',async function (event) {
      if (form.dataset.busy==='1') { event.preventDefault(); return; }
      const evidenceForm=document.querySelector('form[enctype="multipart/form-data"]');
      if (form===report && evidenceForm?.querySelector('input[type="file"]').files.length) {
        event.preventDefault();
        evidenceForm.querySelector('[data-file-error]').textContent='Sube los archivos seleccionados antes de guardar o entregar el reporte.';
        evidenceForm.scrollIntoView({ behavior:'smooth',block:'center' });
        return;
      }
      if (form===evidenceForm && report?.dataset.dirty==='1') {
        event.preventDefault();
        report.querySelectorAll('textarea').forEach(function (textarea) { textarea.required=false; });
        if (!report.checkValidity()) { report.reportValidity(); return; }
        if (!form.checkValidity()) { form.reportValidity(); return; }
        const button=event.submitter;
        const overlay=document.querySelector('[data-academic-overlay]');
        form.dataset.busy='1'; if (button) button.disabled=true;
        if (overlay) { overlay.querySelector('[data-academic-message]').textContent='Guardando el borrador antes de subir las evidencias.'; overlay.hidden=false; }
        try {
          const body=new URLSearchParams();
          new FormData(report).forEach(function (value,key) { body.set(key,String(value)); });
          body.set('action','draft');
          const response=await fetch(report.getAttribute('action'),{ method:'POST',headers:{ Accept:'application/json' },body });
          if (!response.ok) throw new Error('No se pudo guardar el borrador. Vuelve a abrir el reporte e intenta de nuevo.');
          const saved=await response.json();
          report.querySelector('[name="revision"]').value=saved.revision;
          report.dataset.dirty=''; form.dataset.busy=''; if (button) button.disabled=false;
          form.requestSubmit(button || undefined);
        } catch (error) {
          form.dataset.busy=''; if (button) button.disabled=false; if (overlay) overlay.hidden=true;
          form.querySelector('[data-file-error]').textContent=error.message;
        }
        return;
      }
      if (form.hasAttribute('data-activity-report')) {
        const required=['sign','sign_external','submit'].includes(event.submitter?.value);
        form.querySelectorAll('textarea').forEach(function (textarea) { textarea.required=required; });
      }
      if (!form.checkValidity()) { event.preventDefault(); form.reportValidity(); return; }
      if (event.submitter?.name==='action') {
        let action=form.querySelector('input[type="hidden"][name="action"]');
        if (!action) { action=document.createElement('input'); action.type='hidden'; action.name='action'; form.append(action); }
        action.value=event.submitter.value;
      }
      const overlay=document.querySelector('[data-academic-overlay]');
      if (overlay) {
        overlay.querySelector('[data-academic-message]').textContent=form.dataset.busyMessage || 'Guardando cambios.';
        overlay.hidden=false;
      }
      form.dataset.busy='1';
      Array.from(form.elements).forEach(function (control) { if (control.type==='submit') control.disabled=true; });
    });
  });
  window.addEventListener('pageshow',function () {
    document.querySelectorAll('[data-academic-overlay]').forEach(function (overlay) { overlay.hidden=true; });
    document.querySelectorAll('[data-academic-form]').forEach(function (form) {
      form.dataset.busy='';
      Array.from(form.elements).forEach(function (control) { if (control.type==='submit') control.disabled=false; });
    });
  });
})();
