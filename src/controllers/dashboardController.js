const Assignment = require('../models/assignmentModel');
const Semester = require('../models/semesterModel');
const Academic = require('../academic/model');

async function index(req, res, next) {
  try {
    const assignments = await Assignment.listForProfessor(req.session.professor.id);
    const activeSemester = (await Semester.current()).code;
    const grades = await Academic.gradeSummary(req.session.professor.id);
    assignments.forEach((assignment) => {
      const grade=grades[assignment.id];
      assignment.grade_sheet_files=grade?.count || 0;
      assignment.grade_sheet_version=grade?.latest_id || null;
      assignment.grade_sheet_signed=Boolean(grade?.signed);
    });
    const successMessage = req.session.reportSuccessMessage || null;
    delete req.session.reportSuccessMessage;

    return res.render('dashboard.html', {
      title: 'Tablero',
      activeSemester,
      successMessage,
      assignments
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  index
};
