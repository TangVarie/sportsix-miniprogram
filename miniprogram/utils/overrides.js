/**
 * 运营在后台「文字和图片」里改过的字和换过的图（云端 settings 集合里 _id 为 content 的那条）。
 *
 * - 生成的 content/*.js 用 apply(名字, 对象) 包了一层：第一次 require 时按本机缓存里的改动换上，
 *   所以下次打开小程序，第一屏就是改过的字。
 * - 进入小程序时 store.sync() 把云端最新的改动交给 update()：存进缓存，已经读过的 content 当场改过来，
 *   再通知 onChange 的订阅者（首页、产品页这种可能在同步完成前就显示出来的页面，订阅后重读）。
 * - 一条改动只在「打包进来的原文」和「后台改的时候看到的原文」（base）一样时才用。
 *   以后发新版本改了某句原文，后台对这句的旧改动就不再盖上去，免得把新写的字换回旧的。
 * - 图片：assets.js 的 assetUrl 先问 image(路径)，换过的给云存储里新图的路径（assets/custom/...）。
 */
const KEY = 'sx_content';

/** 名字 → { obj: 交给页面的那份（就地改），pristine: 打包进来的原样 } */
const modules = Object.create(null);
const listeners = [];

/** 云端给的 { texts: [{ key, text, base }], images: [{ path, file }] } → 好查的样子。不认识的条目丢掉 */
function normalize(c) {
  const texts = Object.create(null);
  const images = Object.create(null);
  if (c && Array.isArray(c.texts)) {
    c.texts.forEach((t) => {
      if (t && typeof t.key === 'string' && typeof t.text === 'string' && typeof t.base === 'string') texts[t.key] = { text: t.text, base: t.base };
    });
  }
  if (c && Array.isArray(c.images)) {
    c.images.forEach((i) => {
      if (i && typeof i.path === 'string' && typeof i.file === 'string' && /^assets\/custom\/[\w.-]+$/.test(i.file)) images[i.path] = i.file;
    });
  }
  return { texts: texts, images: images };
}

function load() {
  try {
    if (typeof wx !== 'undefined') return normalize(wx.getStorageSync(KEY));
  } catch (e) { /* 读不到缓存：当作没改过 */ }
  return normalize(null);
}

let state = load();

const clone = (v) => JSON.parse(JSON.stringify(v));

/** 'hero.headline.0' 这样的路径：返回 [上一层, 最后一段]，路径不通返回 null */
function locate(obj, segs) {
  let cur = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (!cur || typeof cur !== 'object') return null;
    cur = cur[segs[i]];
  }
  return cur && typeof cur === 'object' ? [cur, segs[segs.length - 1]] : null;
}

/** 按 next 重新摆一个文件里的字：prev 或 next 里提到的每一句，先回到原文，next 里有、原文也对得上的再换上。返回有没有变 */
function patch(name, prev, next) {
  const m = modules[name];
  if (!m) return false;
  const prefix = name + '.';
  const keys = Object.keys(prev.texts).concat(Object.keys(next.texts)).filter((k, i, all) => k.indexOf(prefix) === 0 && all.indexOf(k) === i);
  let changed = false;
  keys.forEach((key) => {
    const segs = key.slice(prefix.length).split('.');
    const from = locate(m.pristine, segs);
    const to = locate(m.obj, segs);
    if (!from || !to || typeof from[0][from[1]] !== 'string') return;
    const original = from[0][from[1]];
    const o = next.texts[key];
    const value = o && o.base === original ? o.text : original;
    if (to[0][to[1]] !== value) { to[0][to[1]] = value; changed = true; }
  });
  return changed;
}

/** 生成的 content/*.js 调用：登记这个文件，按缓存里的改动换上，原样返回同一个对象 */
function apply(name, obj) {
  modules[name] = { obj: obj, pristine: clone(obj) };
  patch(name, normalize(null), state);
  return obj;
}

/** 换过的图：返回云存储里新图的路径，没换过返回空字符串 */
function image(p) {
  return state.images[p] || '';
}

/**
 * 云端的最新改动（bootstrap 的 content）。存进缓存，已经读过的 content 当场改过来，有变化时通知订阅者。
 * 云函数还是旧版、没给 content 时什么也不动。返回有没有变。
 */
function update(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const next = normalize(raw);
  let changed = false;
  Object.keys(modules).forEach((name) => { if (patch(name, state, next)) changed = true; });
  const paths = Object.keys(state.images).concat(Object.keys(next.images));
  if (paths.some((p) => state.images[p] !== next.images[p])) changed = true;
  state = next;
  try { wx.setStorageSync(KEY, { texts: raw.texts || [], images: raw.images || [] }); } catch (e) { /* 存不下：下次启动再取 */ }
  if (changed) listeners.slice().forEach((fn) => { try { fn(); } catch (e) { /* 某个页面出错不影响其他页面 */ } });
  return changed;
}

/** 改动变了以后回调，返回取消订阅的函数 */
function onChange(fn) {
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

/**
 * 组件和底部导航页用：现在按 build() 摆一次，后台的改动到了再摆一次。返回取消订阅的函数（detached、onUnload 里调）。
 * build 每次都从 content 现取，不要在模块加载时抄成常量：第一次打开小程序时，改动常常在模块加载之后才到。
 */
function follow(ctx, build) {
  ctx.setData(build());
  return onChange(() => ctx.setData(build()));
}

/**
 * 打包进来的原文（没被后台改过的那份）。代码拿 content 里的字去对照的时候用它，
 * 免得运营改了一处显示的字，对照就对不上（比如会员页的权益按名称找图标）。不要改它
 */
function original(name) {
  return modules[name] ? modules[name].pristine : null;
}

module.exports = { apply, image, update, onChange, follow, original };
