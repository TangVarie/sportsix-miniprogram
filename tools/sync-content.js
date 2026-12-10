/**
 * 把 reference/content/*.json 原样生成为 miniprogram/content/*.js。
 * 小程序里用 require 读文案；JSON 是唯一的修改入口，生成的 .js 不要手改。
 * 后台「文字和图片」能改的文件，生成时套一层 utils/overrides.js 的 apply，运营改过的字在这里换上；
 * 同时生成 cloudfunctions/api/content-catalog.json（后台能改哪些字和图，见 tools/content-catalog.js）。
 * 运行：npm run content        检查是否同步：npm run content -- --check
 */
const fs = require('fs');
const path = require('path');
const catalog = require('./content-catalog.js');

const src = path.resolve(__dirname, '../reference/content');
const dst = path.resolve(__dirname, '../miniprogram/content');
const catalogFile = path.resolve(__dirname, '../cloudfunctions/api/content-catalog.json');
const check = process.argv.includes('--check');
let stale = 0;

function emit(file, out, label) {
  if (check) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== out) { console.error('未同步：' + label); stale += 1; }
  } else {
    fs.writeFileSync(file, out);
    console.log('生成 ' + path.relative(path.resolve(__dirname, '..'), file));
  }
}

const editable = catalog.editableFiles(src);
fs.mkdirSync(dst, { recursive: true });
for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.json'))) {
  const raw = fs.readFileSync(path.join(src, f), 'utf8');
  JSON.parse(raw); // 格式不对时直接报错
  const name = f.replace(/\.json$/, '');
  const head = '// 由 tools/sync-content.js 从 reference/content/' + f + ' 生成，不要手改。\n';
  const out = editable.indexOf(name) >= 0
    ? head + "module.exports = require('../utils/overrides.js').apply('" + name + "', " + raw.trim() + ');\n'
    : head + 'module.exports = ' + raw.trim() + ';\n';
  emit(path.join(dst, name + '.js'), out, f);
}
emit(catalogFile, JSON.stringify(catalog.build(src), null, 1) + '\n', 'cloudfunctions/api/content-catalog.json');

if (check && stale) process.exit(1);
if (check) console.log('content 已同步');
