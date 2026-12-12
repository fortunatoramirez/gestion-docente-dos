const path = require('node:path');
function segment(value, limit=100) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()
    .replace(/[^A-Z0-9.-]+/g,'_').replace(/^[_\.]+|[_\.]+$/g,'').slice(0,limit) || 'SIN_NOMBRE';
}
function extension(name) { const ext=path.extname(name).toLowerCase(); return /^\.[a-z0-9]{1,12}$/.test(ext) ? ext : '.bin'; }
function activityStem(owner) { return [segment(owner.activity_code,32),segment(owner.project_name,100),segment(owner.employee_number,30),segment(owner.semester,30)].join('_'); }
function gradeName(owner) { return `sabana_${segment(owner.subject_name,110)}_${segment(owner.group_code,30)}_${segment(owner.semester,30)}.pdf`; }
function evidenceName(owner,index,name) { return `${activityStem(owner)}_evidencia_${String(index).padStart(2,'0')}${extension(name)}`; }
function reportName(owner,version) { return `${activityStem(owner)}_reporte_final_v${version}.pdf`; }
function signedName(name,role) { return name.replace(/\.pdf$/i,'').slice(0,220)+(role==='head' ? '_firmado_jefatura' : '_firmado_docente')+'.pdf'; }
module.exports={ activityStem,gradeName,evidenceName,reportName,signedName };
