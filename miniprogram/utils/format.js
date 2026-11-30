/**
 * 时间的显示格式。活动的时间在云端存的是时间戳，统一按北京时间显示。
 */
function parts(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}
const two = (n) => (n < 10 ? '0' + n : '' + n);

/** 2026年3月8日 */
function date(ms) {
  if (!ms) return '';
  const p = parts(ms);
  return p.y + '年' + p.m + '月' + p.d + '日';
}

/** 3月8日 09:30 */
function moment(ms) {
  if (!ms) return '';
  const p = parts(ms);
  return p.m + '月' + p.d + '日 ' + two(p.h) + ':' + two(p.min);
}

/**
 * 3月1日 10:00 到 3月5日 18:00（范围写「到」，不用破折号）。
 * 只有开始时写「3月1日 10:00 起」，只有结束时写「3月5日 18:00 截止」，免得看起来像是只在那一刻
 */
function range(from, to) {
  const a = moment(from);
  const b = moment(to);
  if (a && b) return a + ' 到 ' + b;
  if (a) return a + ' 起';
  if (b) return b + ' 截止';
  return '';
}

/** 把文案里的方括号占位换成实际的值：fill('报名 [开放时间] 开始', { 开放时间: '3月1日 10:00' }) */
function fill(text, values) {
  return String(text).replace(/\[([^\]]+)\]/g, (all, name) => (values[name] != null && values[name] !== '' ? values[name] : all));
}

module.exports = { date, moment, range, fill };
