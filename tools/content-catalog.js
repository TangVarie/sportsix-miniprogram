/**
 * 后台「文字和图片」能改哪些：从 reference/content/*.json 和小程序代码里挑出来，生成 cloudfunctions/api/content-catalog.json。
 * 由 tools/sync-content.js 调用（npm run content），不单独跑。
 *
 * 文字：
 * - 不收 admin.json（后台自己的字）和 legal.json（协议正文改了要走版本，不在后台改）；
 * - 不收 _note、_noteGuide 这类下划线开头的和 confirm、source，是写给开发看的说明，也不收 id、key、to、icon、style 这类给代码认的值，
 *   products 里的 type（产品详情的模块类型）、home 首屏轮换里的 product（产品 id）也不收；
 *   一层里的 confirm 是待品牌方确认的说明，跟着这一层下面的每一句显示在后台上，UI_CONFIRM 那几层的 confirm 是确认框、弹窗按钮上的字，不算；
 * - 不收还没上线的产品详情（products 里 lineup 的 detail 不是 true 的那几款，见 hiddenProducts）；
 * - 不收 events 的 types（代码拿它认活动类型）、upcoming（对照设计稿的示例卡片）、past（往期赛事在后台另有地方改）、
 *   shop 的 links（店铺链接）、home 的 dualCarb.note（开发说明）；
 * - 不收 member 的 join.agreement：书名号里的字是代码认的，《隐私政策》改了名字或者去掉书名号，点了就打不开对应的正文；
 * - 代码拿 content 里的字去对照（不是只显示）的地方，要么在这里排除，要么让代码对照打包进来的原文（overrides.original）；
 * - 整句只是一个方括号的（[活动介绍文案]、[手机号]）是接数据的位置，不收；
 *   句子里夹着的方括号（报名需要 [积分] 积分）是代码填的值，改的时候要原样留着，记在 vars 里。
 * 图片：照片、产品图和品牌片封面。图表、字标、弧线这些是画出来的图形，上面叠着文字，换成照片会对不上，不收。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP_FILES = ['admin.json', 'legal.json'];
const SKIP_KEYS = ['_note', 'confirm', 'source', 'id', 'key', 'to', 'data', 'style', 'icon', 'kind', 'n', 'year'];
/** 只在某个文件里给代码认的键：products 里各块的 type（产品详情按它挑模块），home 首屏轮换里的 product（产品 id）。events 的 type 是给人看的字，照收 */
const SKIP_FILE_KEYS = { products: ['type'], home: ['product'] };
const SKIP_PATHS = ['events.types', 'events.upcoming', 'events.past', 'shop.links', 'home.races.cards', 'home.dualCarb.note', 'member.join.agreement'];
/** 这几层的 confirm 是确认框、弹窗按钮上给人看的字（报名确认框的话、「知道了」「重启」），不是待品牌方确认的说明 */
const UI_CONFIRM = ['events.detail.signupNote', 'messages.inbox', 'messages.update'];
const IMAGE_RE = /^assets\/(?:photos|product)\/|^assets\/video\/[^/]+\.(?:jpg|png)$/;

/** 后台上显示的位置：文件 */
const FILES = {
  home: '首页', products: '产品', events: '活动', 'fuel-ui': '补给计算', member: '我的', shop: '购买入口',
  gifts: '我的礼品', interact: '现场互动', 'signup-form': '报名表', messages: '提示语', 'client-state': '读取状态'
};
/** 后台上显示的位置：文件里的分区 */
const SECTIONS = {
  home: {
    hero: '首屏', stats: '三个数字', keywords: '三个词', fuelEntry: '补给计算入口', lineup: '产品线', dualCarb: '双碳',
    specs: '规格', certification: '认证', races: '赞助赛事', brand: '品牌', film: '品牌片', memberCta: '加入会员'
  },
  products: { lineup: '产品线', compare: '两款对比', energyGel: '能量胶BASIC', energyGelPro: '能量胶PRO', boosterGel: '焕能凝胶', clearShot: 'CLEAR SHOT', hydrationMix: '电解质冲饮粉' },
  events: { empty: '没有活动时', news: '新活动通知', detail: '活动详情' },
  member: { join: '加入页', me: '会员页', tabBar: '底部导航' },
  messages: {
    plan: '补给计划', inbox: '站内消息', fuel: '补给计算', register: '加入', nickname: '昵称', remind: '提醒',
    news: '新活动通知', update: '版本更新', signup: '报名'
  },
  interact: { wheel: '大转盘', web: '网页互动', mini: '小程序互动', blocked: '不能参与时', errors: '出错时' },
  'signup-form': { errors: '出错时', card: '活动详情里的报名表', placeholders: '输入框里的提示' },
  gifts: { errors: '出错时' },
  shop: { card: '首页卡片', sheet: '选择款式' }
};
/** 页面代码里直接写的图片，后台上显示在哪一页 */
const PAGES = { home: '首页', fuel: '补给计算', events: '活动', product: '产品', me: '我的', 'event-detail': '活动详情' };

const hasCjk = (s) => /[㐀-鿿]/.test(s);
const tokens = (s) => (s.match(/\[[^\]]+\]/g) || []).sort();

/** 一个对象自己叫什么：title、name、word 里第一个像标题的中文 */
function nameOf(o) {
  for (const k of ['title', 'name', 'word', 'stage', 'k']) {
    let v = o[k];
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) v = v.join('');
    if (typeof v === 'string' && hasCjk(v) && v.length <= 24 && !/^\[.*\]$/.test(v)) return v;
  }
  return '';
}

/**
 * products 里还没上线的产品详情（lineup 里这一款的 detail 不是 true）：用户看不到，后台也不列，
 * 免得运营去改一页还打不开的字。上线时把 detail 改成 true、重新 npm run content，就出现在后台了。
 */
function hiddenProducts(json) {
  const open = {};
  (json.lineup || []).forEach((st) => (st.products || []).forEach((p) => { open[p.id] = p.detail === true; }));
  return Object.keys(json).filter((k) => json[k] && typeof json[k] === 'object' && !Array.isArray(json[k]) && typeof json[k].id === 'string' && open[json[k].id] !== true);
}

function walkFile(name, json, texts, images) {
  const hidden = name === 'products' ? hiddenProducts(json) : [];
  const visit = (v, keys, chain, confirm) => {
    const key = keys[keys.length - 1];
    const dotted = name + '.' + keys.join('.');
    if (SKIP_PATHS.some((p) => dotted === p || dotted.indexOf(p + '.') === 0)) return;
    if (keys.length && hidden.indexOf(keys[0]) >= 0) return;
    if (typeof v === 'string') {
      if (/^assets\//.test(v)) {
        if (IMAGE_RE.test(v)) images.push({ path: v, where: whereOf(name, keys, chain, '') });
        return;
      }
      if (typeof key === 'string' && (SKIP_KEYS.indexOf(key) >= 0 || (SKIP_FILE_KEYS[name] || []).indexOf(key) >= 0 || key.charAt(0) === '_')) return;
      if (!v.trim() || /^\[[^\]]+\]$/.test(v) || /^[a-z0-9-]+\.json#/.test(v)) return;
      if (keys.some((k) => String(k).indexOf('.') >= 0)) throw new Error('content 的键里不能有点：' + dotted);
      const entry = { key: dotted, text: v, where: whereOf(name, keys, chain, v) };
      const vars = tokens(v);
      if (vars.length) entry.vars = vars;
      if (confirm) entry.confirm = confirm;
      texts.push(entry);
      return;
    }
    if (Array.isArray(v)) { v.forEach((x, i) => visit(x, keys.concat(i), chain, confirm)); return; }
    if (v && typeof v === 'object') {
      const next = chain.concat([v]);
      const ui = UI_CONFIRM.indexOf(name + '.' + keys.join('.')) >= 0;
      const c = typeof v.confirm === 'string' && !ui ? v.confirm : confirm;
      Object.keys(v).forEach((k) => visit(v[k], keys.concat(k), next, c));
    }
  };
  visit(json, [], [], '');
}

function whereOf(name, keys, chain, text) {
  const parts = [FILES[name] || name];
  const section = SECTIONS[name] && SECTIONS[name][keys[0]];
  if (section) parts.push(section);
  // 离这句最近的、有名字的那一层（chain[0] 是整个文件，chain[1] 是分区）
  for (let i = chain.length - 1; i >= 2; i--) {
    const n = nameOf(chain[i]);
    if (n && n !== text && parts.indexOf(n) < 0) { parts.push(n); break; }
  }
  return parts.join(' · ');
}

/** 页面代码里直接写的 assetUrl('assets/photos/...') */
function codeImages(images) {
  const dir = path.join(ROOT, 'miniprogram/pages');
  for (const page of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, page, 'index.js');
    if (!fs.existsSync(file)) continue;
    const re = /'(assets\/[^']+)'/g;
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = re.exec(src))) if (IMAGE_RE.test(m[1])) images.push({ path: m[1], where: PAGES[page] || page });
  }
}

/** 原图的宽高：PNG 读头，JPEG 找 SOF 段 */
function sizeOf(file) {
  const b = fs.readFileSync(file);
  if (b.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length) {
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xc3) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), type: 'jpg' };
      i += 2 + len;
    }
  }
  throw new Error('读不出图片尺寸：' + file);
}

function build(contentDir) {
  const texts = [];
  const found = [];
  for (const f of fs.readdirSync(contentDir).filter((x) => x.endsWith('.json')).sort()) {
    if (SKIP_FILES.indexOf(f) >= 0) continue;
    walkFile(f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(contentDir, f), 'utf8')), texts, found);
  }
  codeImages(found);
  // 同一张图用在好几处：合成一条，位置都列上
  const byPath = new Map();
  found.forEach((x) => {
    const cur = byPath.get(x.path) || { path: x.path, where: [] };
    if (cur.where.indexOf(x.where) < 0) cur.where.push(x.where);
    byPath.set(x.path, cur);
  });
  const images = Array.from(byPath.values()).map((x) => Object.assign(x, sizeOf(path.join(ROOT, x.path))));
  return {
    _note: '由 tools/sync-content.js 生成，不要手改。后台「文字和图片」能改的文字（key 是 文件.路径）和图片（原图的宽高）。',
    texts: texts,
    images: images
  };
}

/** 哪些文件要套上后台改过的内容（文字目录里有的那些） */
function editableFiles(contentDir) {
  return fs.readdirSync(contentDir).filter((x) => x.endsWith('.json') && SKIP_FILES.indexOf(x) < 0).map((x) => x.replace(/\.json$/, ''));
}

module.exports = { build, editableFiles };
