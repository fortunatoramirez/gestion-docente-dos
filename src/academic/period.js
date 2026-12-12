function dateOnly(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function validatePeriod(body) {
  const period_start = String(body.period_start || '').trim();
  const period_end = String(body.period_end || '').trim();
  const period_label = String(body.period_label || '').trim();
  if (period_label.length > 120) throw new Error('El nombre del periodo admite hasta 120 caracteres.');
  if (period_start || period_end) {
    if (!validDate(period_start) || !validDate(period_end) || period_start > period_end) throw new Error('Indica ambas fechas válidas; el inicio no puede ser posterior al fin.');
  } else if (!period_label) throw new Error('Escribe el periodo o indica sus fechas de inicio y fin.');
  return { period_start:period_start || null, period_end:period_end || null, period_label };
}
function periodText(semester) {
  const start = dateOnly(semester.period_start), end = dateOnly(semester.period_end);
  if (start && end) {
    const format = (date) => new Date(date + 'T12:00:00Z').toLocaleDateString('es-MX', { day:'numeric', month:'long', year:'numeric', timeZone:'UTC' });
    return `${format(start)} al ${format(end)}`;
  }
  return semester.period_label || semester.label || semester.code;
}
module.exports = { dateOnly, validDate, validatePeriod, periodText };
