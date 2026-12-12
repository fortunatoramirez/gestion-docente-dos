const Assignment = require('../models/assignmentModel');
const Semester = require('../models/semesterModel');
const Academic = require('../academic/model');

async function index(req, res, next) {
  try {
    const assignments = await Assignment.listForProfessor(req.session.professor.id);
    const activeSemester = (await Semester.current()).code;
    const grades = await Academic.gradeCounts(req.session.professor.id);
    assignments.forEach((assignment) => { assignment.grade_sheet_files = grades[assignment.id] || 0; });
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
