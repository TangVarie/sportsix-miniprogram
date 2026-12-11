const home = require('../../content/home.js');
const products = require('../../content/products.js');
const catalog = require('../../utils/catalog.js');
const events = require('../../utils/events.js');
const clientCopy = require('../../content/client-state.js');
const { baseData, watchReveal, navTone, measureDarkZones, go, selectTab, imgLoaded, shareCard, TABS } = require('../../utils/page.js');
const { assetUrl, withAssets } = require('../../utils/assets.js');
const overrides = require('../../utils/overrides.js');

/*
 * 六大核心价值的断行位置，取自 design/html/01-home.html 里的 <br>。
 * content 里是不带断行的整句，这里只记「第几个字后换行」，文字本身仍然来自 content；
 * 没列在这里的（一行放得下的，或带空格能自然断开的）和 content 改了字对不上的，都交给自然换行。
 */
const VALUE_BREAK = {
  '韩国本土原厂出品': 4,
  '科学配比碳水电解质': 4,
  '适配长距离运动补给': 5
};

function valueLines(text) {
  const at = VALUE_BREAK[text];
  return at ? [text.slice(0, at), text.slice(at)] : [text];
}

/** 首屏加三个数字这一段深色区域在 390px 设计稿下的高度：548 + 102 */
const DARK_TOP_PX = 650;

/** 首屏以下各分区进入视口时触发动效，对应 WXML 里的 id="rv-<key>" */
const REVEAL_KEYS = ['stage0', 'stage1', 'stage2', 'kw0', 'kw1', 'kw2', 'dualCarb', 'specs', 'fuel', 'cert', 'races', 'brand'];

/**
 * 页面上跟着文案和图片走的那部分数据。运营在后台「文字和图片」里改过的（utils/overrides.js），
 * 进小程序同步完才拿到，首页这时往往已经显示出来了，所以收到变化后重新算一遍。
 */
function contentData() {
  const brand = withAssets(home.brand);
  // 六大运动核心价值：带上 01–06 的编号
  brand.values = brand.values.map((v, i) => ({ icon: v.icon, text: v.text, no: '0' + (i + 1) }));
  // 首屏下面的入口卡：产品目录里 pick 为 true 的几款（现在是能量胶BASIC、能量胶PRO），名称和「咖啡因 · 千卡」那一行取自产品线
  const picks = catalog.picks().map((p) => ({ id: p.id, name: p.name, facts: String(p.fact || '').split(/\s*·\s*/).filter(Boolean), image: p.image }));
  // 首屏轮流出现的几组包装：写了 product 的那组，主句换成这款详情页首屏的主句，没写的用首页自己的
  const hero = withAssets(home.hero);
  hero.slides = hero.slides.map((sl) => {
    const d = sl.product && catalog.detail(sl.product);
    return { packs: sl.packs, headline: (d && d.headline) || hero.headline };
  });
  return {
    clientCopy: clientCopy,
    trackLines: assetUrl('assets/graphics/hero-track-lines.svg'),
    arc: assetUrl('assets/graphics/hero-arc.svg'),
    hero: hero,
    picks: withAssets(picks),
    keywords: withAssets(home.keywords),
    fuelEntry: withAssets(home.fuelEntry),
    lineup: home.lineup,
    // 产品线：能点开的（目录里有详情页的）带箭头
    stages: withAssets(products.lineup).map((st) => Object.assign({}, st, {
      products: st.products.map((p) => Object.assign({}, p, { detail: catalog.hasDetail(p.id) }))
    })),
    specs: home.specs,
    cert: home.certification,
    races: home.races,
    brand: brand,
    film: withAssets(home.film)
  };
}

/** '60+' → 数字部分 60 和后缀 '+' */
function splitValue(value) {
  const m = /^(\d+)(.*)$/.exec(String(value));
  return m ? { n: parseInt(m[1], 10), suffix: m[2] } : null;
}
/** 数到 t（0 到 1）时显示什么；不是数字开头的值原样显示 */
function valueAt(value, t) {
  const v = splitValue(value);
  return v ? Math.round(v.n * t) + v.suffix : value;
}
const startValue = (value) => valueAt(value, 0);

Page({
  data: Object.assign(baseData(), contentData(), {
    racesStale: false,
    // shown 是页面上显示的值：进入页面时从 0 数到 value
    stats: home.stats.map((s) => ({ label: s.label, value: s.value, shown: startValue(s.value) })),
    raceCards: [],
    seen: {}
  }),

  /** 图片加载完（或加载失败）：让它淡入 */
  onImgLoad(e) {
    imgLoaded(this, e);
  },

  onLoad() {
    this.setData(Object.assign(baseData(), contentData()));
    this.showRaces();
    // 后台改过的字和图同步到了：重新摆一遍（三个数字直接显示数完的值）
    this.offContent = overrides.onChange(() => {
      this.setData(Object.assign(contentData(), { stats: home.stats.map((s) => ({ label: s.label, value: s.value, shown: s.value })) }));
    });
    // 赞助赛事存在云端，运营在后台加了新的、改了哪些放首页，这里取一次最新的
    this.offEvents = events.onChange(() => this.showRaces());

    // 状态栏文字在深色首屏上用白字，滚过首屏和三个数字之后换黑字
    let width = 390;
    try { width = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth || 390; } catch (e) { /* 用设计宽度 */ }
    this.toneAt = DARK_TOP_PX * width / 390 + this.data.safeTop / 2;
  },

  onReady() {
    this.stopReveal = watchReveal(this, REVEAL_KEYS);
    this.stopCount = this.countUp();
    // 首页深浅分区交替：量出各段深色区（class 带 js-dark）的位置，状态栏文字跟着换色
    this.stopMeasure = measureDarkZones(this);
  },

  /** 三个数字从 0 数到各自的值，约 0.9 秒，先快后慢。返回停止的函数。 */
  countUp() {
    const STEPS = 18;
    let step = 0;
    const timer = setInterval(() => {
      step += 1;
      const t = 1 - Math.pow(1 - step / STEPS, 3);
      const patch = {};
      this.data.stats.forEach((s, i) => { patch['stats[' + i + '].shown'] = step >= STEPS ? s.value : valueAt(s.value, t); });
      this.setData(patch);
      if (step >= STEPS) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  },

  /** 「众多专业机构选择 SPORTSIX 产品」那一排：往期赛事里设了「放在首页」的那些 */
  showRaces() {
    const state = events.getLoadState('past');
    this.setData({ raceCards: events.listPast().filter((p) => p.home !== false), racesStale: !!state.error });
  },

  onShow() {
    selectTab(this, 0);
    this.showRaces();
    this.onRacesRetry();
  },

  onRacesRetry() {
    if (getApp().globalData.singlePage) return Promise.resolve(false);
    return events.refreshPast();
  },

  onHide() {
    // 切到别的页面时停掉品牌影片
    if (wx.createVideoContext) wx.createVideoContext('hm-film-video').pause();
  },

  onUnload() {
    if (this.offEvents) this.offEvents();
    if (this.offContent) this.offContent();
    if (this.stopReveal) this.stopReveal();
    if (this.stopCount) this.stopCount();
    if (this.stopMeasure) this.stopMeasure();
  },

  onPageScroll(e) {
    navTone(this, e.scrollTop, this.toneAt);
  },

  onFuel() {
    go(this.data.fuelEntry.to);
  },

  onShareAppMessage() {
    return shareCard(TABS.home);
  },

  /** 分享到朋友圈：标题用小程序名称，配图用小程序头像（微信的默认值） */
  onShareTimeline() {
    return {};
  },

  /** 首屏的认证小徽标：滚到下面的认证说明 */
  onCert() {
    wx.pageScrollTo({ selector: '#rv-cert', duration: 300 });
  },

  /** 产品线、首屏入口卡：能点开的产品进详情页（产品目录 utils/catalog.js） */
  onProduct(e) {
    const { id, detail } = e.currentTarget.dataset;
    if (detail) go(id);
  }
});
