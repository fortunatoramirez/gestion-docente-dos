const crypto = require('node:crypto');
const path = require('node:path');
const storage = require('../services/evidenceStorage');
const { cleanFolderSegment } = require('../utils/filename');
async function store(kind, owner, file) {
  const assignment={ ...owner, professor_name:owner.professor_name || owner.full_name };
  const [professorFolder]=storage.evidenceFolderSegments(assignment,1);
  const ext=path.extname(file.originalname).toLowerCase();
  const suffix=/^\.[a-z0-9]{1,12}$/.test(ext) ? ext : '.bin';
  const folderSegments=kind==='grade'
    ? [professorFolder,'sabanas_calificaciones',cleanFolderSegment(owner.subject_name),cleanFolderSegment(owner.group_code)]
    : [professorFolder,'actividades_complementarias',`${cleanFolderSegment(owner.activity_code)}_${cleanFolderSegment(owner.project_name).slice(0,60)}_${owner.id}`,kind==='pdf' ? 'reportes' : 'evidencias'];
  const stem=path.basename(file.originalname,ext).slice(0,210);
  const stored=await storage.storeEvidenceFile({ assignment,file,folderSegments,storedName:`${stem}_${crypto.randomUUID()}${suffix}` });
  return { original_name:file.originalname,stored_name:stored.storedName,mime_type:file.mimetype || 'application/octet-stream',
    size_bytes:file.size,path:stored.path,storage_provider:stored.storage_provider,storage_key:stored.storage_key };
}
async function read(file) {
  if (file.storage_provider!=='google_drive') return require('node:fs/promises').readFile(file.path);
  const drive=await storage.getDriveClient();
  const response=await drive.files.get({ fileId:file.storage_key,alt:'media',supportsAllDrives:true },{ responseType:'arraybuffer' });
  return Buffer.from(response.data);
}
module.exports = { store,read,download:(file,res) => storage.downloadEvidence({ ...file,stored_name:file.original_name },res),remove:(file) => storage.removeEvidence(file) };
