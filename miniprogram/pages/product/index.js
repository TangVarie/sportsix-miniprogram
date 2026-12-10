const products = require('../../content/products.js');
const catalog = require('../../utils/catalog.js');
const { baseData, watchReveal, navTone, measureDarkZones, go, imgLoaded, shareCard } = require('../../utils/page.js');
const { assetUrl, withAssets } = require('../../utils/assets.js');
const pendingAction = require('../../utils/pending-action.js');
const overrides = require('../../utils/overrides.js');

/** 参数里的 id 打不开（旧链接、还没上线的产品）时显示这一款 */
const FALLBACK = 'energy-gel';

/**
 * 算「食用方法」的模块：sections 里从第一块这几种起，排在场景推荐后面，前面的是「成分与原理」。
 * 模块的写法见 sections/*.wxml。
 */
const USAGE_TYPES = ['howTo', 'steps', 'qa'];

/** 柱形图里最高一根柱子的高度：设计稿 144px */
const BAR_MAX_RPX = 277;
/** 首屏设计高度（px，390 宽） */
const HERO_H = 500;

const lines = (v) => (Array.isArray(v) ? v : [v]);
const pct = (value, max) => Math.round((value / max) * 1000) / 10;
const maxOf = (bars) => Math.max.apply(null, bars.map((b) => b.value));

/** 柱形图下方的名称按设计稿在「水胶」「能量胶」前换行，文字本身不变 */
function barLabel(label) {
  const m = /^(.*?)\s*((?:能量|水)胶)$/.exec(label);
  return m && m[1] ? [m[1], m[2]] : [label];
}

/** sections：每块带上 type（没写的用 key），顺带算好图表要用的尺寸。文案不动。 */
function buildSections(list) {
  return (list || []).map((sec) => {
    const out = Object.assign({}, sec, { type: sec.type || sec.key, titleLines: lines(sec.title) });
    if (sec.key === 'density') {
      const max = maxOf(sec.bars);
      out.bars = sec.bars.map((b) => Object.assign({}, b, { height: Math.round((b.value / max) * BAR_MAX_RPX), labelLines: barLabel(b.label) }));
    } else if (sec.bars) {
      const max = maxOf(sec.bars);
      out.bars = sec.bars.map((b) => Object.assign({}, b, { pct: pct(b.value, max) }));
    }
    return out;
  });
}

/** 首屏两支包装：选中的口味在前，另一支在后 */
function heroPacks(flavors, key) {
  const front = flavors.find((f) => f.key === key) || flavors[0];
  const back = flavors.find((f) => f.key !== front.key);
  return [{ key: front.key, front: front.image, back: back ? back.image : '' }];
}

function build(id) {
  const raw = catalog.detail(id) || catalog.detail(FALLBACK);
  const p = withAssets(raw);
  // 款名末尾的英文（PRO）单独套 Barlow
  const nameCn = p.name.replace(/[A-Za-z]+$/, '');
  const sections = buildSections(p.sections);
  let at = sections.findIndex((sec) => USAGE_TYPES.indexOf(sec.type) >= 0);
  if (at < 0) at = sections.length;
  // 速选对比是两款能量胶之间二选一，只在对比表里有的产品上显示
  const compare = products.compare.columns.some((c) => c.id === p.id);
  const view = {
    id: p.id,
    p: p,
    nameCn: nameCn,
    nameEn: p.name.slice(nameCn.length),
    body: sections.slice(0, at),
    usage: sections.slice(at),
    compare: compare,
    // 首屏以下各分区的进场顺序，对应 WXML 里的 id="rv-<key>"
    reveal: ['facts', 'keyPoints'].concat(sections.slice(0, at).map((sec) => sec.key), ['scenes'], sections.slice(at).map((sec) => sec.key), ['nutrition'], compare ? ['compare'] : []),
    // 雷达图中间的包装图
    packImage: p.image || (p.flavors && p.flavors.length ? p.flavors[0].image : ''),
    nutritionRows: p.nutrition.rows.map((r) => ({ k: r[0], v: r[1] })),
    // 首屏：有多个口味的两支包装前后摆，否则一支包装
    flavor: '',
    packs: null,
    seen: {},
    qaOpen: 0
  };
  if (p.flavors && p.flavors.length) {
    view.flavor = p.flavors[0].key;
    view.packs = heroPacks(p.flavors, view.flavor);
  }
  return view;
}

Page({
  data: Object.assign(baseData(), {
    heroArc: assetUrl('assets/graphics/pro-hero-arc.svg'),
    id: '',
    p: null,
    body: [],
    usage: [],
    seen: {},
    qaOpen: 0
  }),

  /** 图片加载完（或加载失败）：让它淡入 */
  onImgLoad(e) {
    imgLoaded(this, e);
  },

  onLoad(query) {
    this.setData(Object.assign(baseData(), build(query.id)));
    // 页面是自定义导航，标题不显示在页面上，但会出现在任务切换、最近使用等地方
    wx.setNavigationBarTitle({ title: this.data.p.name });
    // 首屏高度换成屏幕 px：深色分区的位置还没量到时，先按「滚过首屏换成深色字」处理
    let width = 390;
    try { width = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth || 390; } catch (e) { /* 取不到就按设计宽度 */ }
    this.heroHeight = Math.round((HERO_H * width) / 390);
    // 后台改过的字和图同步到了（从转发卡片直接进来时，这一页可能先于同步显示）：重新摆一遍，口味、展开的问答和动效不动
    this.offContent = overrides.onChange(() => {
      const v = build(this.data.id);
      delete v.seen;
      delete v.qaOpen;
      if (v.flavor && this.data.flavor) { v.flavor = this.data.flavor; v.packs = heroPacks(v.p.flavors, v.flavor); }
      this.setData(v);
      wx.setNavigationBarTitle({ title: v.p.name });
    });
  },

  /** 转发出去的是这一款的详情页，标题用款名 */
  onShareAppMessage() {
    return shareCard('/pages/product/index?id=' + this.data.id, this.data.p ? this.data.p.name : '');
  },

  /** 分享到朋友圈：带上是哪一款，标题用款名 */
  onShareTimeline() {
    return { title: this.data.p ? this.data.p.name : '', query: 'id=' + this.data.id };
  },

  onReady() {
    this.stopReveal = watchReveal(this, this.data.reveal || []);
    // 深浅分区交替：量出各段深色区（class 带 js-dark）的位置，状态栏文字跟着换色
    this.stopMeasure = measureDarkZones(this);
  },

  onUnload() {
    if (this.offContent) this.offContent();
    if (this.stopReveal) this.stopReveal();
    if (this.stopMeasure) this.stopMeasure();
  },

  onPageScroll(e) {
    navTone(this, e.scrollTop, this.heroHeight);
  },

  onBack() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else go('home');
  },

  /** 切换口味：首屏两支包装前后互换 */
  onFlavor(e) {
    const key = e.currentTarget.dataset.key;
    if (!key || key === this.data.flavor) return;
    this.setData({ flavor: key, packs: heroPacks(this.data.p.flavors, key) });
  },

  /** Q&A：同一时间只展开一条，再点一次收起 */
  onQa(e) {
    const index = e.currentTarget.dataset.index;
    this.setData({ qaOpen: this.data.qaOpen === index ? -1 : index });
  },

  /** 速选对比里点另一款。用 redirectTo 替换当前页，两款来回切换时页面栈不会变长。 */
  onOpenProduct(e) {
    const id = e.detail && e.detail.id;
    if (!catalog.hasDetail(id) || id === this.data.id) return;
    wx.redirectTo({ url: '/pages/product/index?id=' + id });
  },

  onJoin() {
    // 从这里去加入是为了这一页的事：清掉之前没走完的「报名、互动」意图，免得加入后被带去那场活动
    pendingAction.clear();
    go('join');
  }
});
