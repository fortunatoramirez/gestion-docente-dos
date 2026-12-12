const fs = require('node:fs/promises');
const multer = require('multer');
const { tempUploadRoot } = require('../config/paths');
const { MAX_UPLOAD_BYTES,MAX_FILES_PER_UPLOAD_FIELD } = require('../utils/uploadLimits');
require('node:fs').mkdirSync(tempUploadRoot,{ recursive:true });
function upload(maxCount,fields=2) {
  const middleware=multer({ dest:tempUploadRoot,defParamCharset:'utf8',limits:{ fileSize:MAX_UPLOAD_BYTES,files:maxCount,fields,parts:maxCount+fields+1,fieldSize:200 } }).array('files',maxCount);
  return (req,res,next) => middleware(req,res,async (error) => {
    if (!error) return next();
    await cleanup(req.files || []);
    error.status=422;
    error.message='No fue posible cargar los archivos. Revisa su tamaño y el número de archivos seleccionados.';
    return next(error);
  });
}
async function cleanup(files) { await Promise.all(files.map((file) => fs.rm(file.path,{ force:true }).catch(() => {}))); }
module.exports = { gradeUpload:upload(1,3),evidenceUpload:upload(MAX_FILES_PER_UPLOAD_FIELD),cleanup };
