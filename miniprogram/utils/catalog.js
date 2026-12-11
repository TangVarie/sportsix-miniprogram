const products = require('../content/products.js');

/**
 * 产品目录。products.json 的 lineup（全周期运动产品线）就是全站唯一的产品清单：
 * 首页产品线和首屏入口卡、跳转（page.js 的 go）、产品详情页、购买入口都从这里读，加一款产品不用再到处改代码。
 *
 * - 每款的详情内容也在 products.json 里，键名是 id 的驼峰写法：energy-gel → energyGel，booster-gel → boosterGel。
 * - lineup 里 detail 为 true、而且写了详情内容，才能点开。还没上线的产品，详情可以先写着、detail 留 false，用户看不到。
 * - pick 写了的放在首页首屏下面的入口卡上，写数字的按数字从小到大排（写 true 算 1，同样的数按产品线的顺序）。
 *
 * 每次都从 content 现取：后台「文字和图片」改过的字可能在页面加载之后才到（utils/overrides.js）。
 */

/** 产品 id → 详情内容的键名：energy-gel → energyGel */
const keyOf = (id) => String(id || '').replace(/-([a-z])/g, (m, c) => c.toUpperCase());

/** 目录里的全部产品，按产品线的顺序：[{ id, name, role, image, detail, pick, stage, ... }] */
function all() {
  const out = [];
  products.lineup.forEach((stage) => stage.products.forEach((p) => out.push(Object.assign({}, p, { stage: stage.stage }))));
  return out;
}

function find(id) {
  return all().find((p) => p.id === id) || null;
}

/** 能点开的产品的详情内容；没上线、没写详情的返回 null */
function detail(id) {
  const p = find(id);
  const c = p && p.detail ? products[keyOf(id)] : null;
  return c && c.id === id ? c : null;
}

const hasDetail = (id) => !!detail(id);

/** 首页首屏下面的入口卡 */
const picks = () => all().filter((p) => p.pick && hasDetail(p.id)).sort((a, b) => (+a.pick || 0) - (+b.pick || 0));

module.exports = { all, find, detail, hasDetail, picks, keyOf };
