const member = require('../../content/member.js');
const shopCopy = require('../../content/shop.js');
const giftsCopy = require('../../content/gifts.js');
const format = require('../../utils/format.js');
const home = require('../../content/home.js');
const store = require('../../utils/store.js');
const cloud = require('../../utils/cloud.js');
const config = require('../../config.js');
const messages = require('../../content/messages.js');
const legal = require('../../content/legal.js');
const adminCopy = require('../../content/admin.js');
const events = require('../../utils/events.js');
const fuel = require('../../utils/fuel-plan.js');
const clientCopy = require('../../content/client-state.js');
const pendingAction = require('../../utils/pending-action.js');
const interactCopy = require('../../content/interact.js');
const { eventState } = require('../../utils/event-state.js');
const { baseData, selectTab, go, navTone, imgLoaded, tick, shareCard, TABS } = require('../../utils/page.js');
const { assetUrl } = require('../../utils/assets.js');
const overrides = require('../../utils/overrides.js');

/**
 * 「我的」：同一个页面两种状态。
 * - 未注册（registered 为 false）：注册页，design/html/07-me-not-registered.html
 * - 已注册：会员页，design/html/08-me-member.html
 *
 * 会员状态、补给计划、提醒、报名都只经过 utils/store.js 读写：配了云环境时走云开发，没配时只存本机。
 */

// 菜单。加群的方式还没定（docs/04-open-items.md），config.groupReady 为 false 时不显示「加入社群」
// 菜单最上面加一项购买渠道（文案和链接在 shop.json），点了去店铺。一款的链接都没填时不加这一项
// 每次都从 content 现取：菜单的字后台能改，可能在页面加载之后才到
function menuRows() {
  const hasShop = Object.keys(shopCopy.links).some((k) => shopCopy.links[k]);
  return (hasShop ? [{ icon: 'gift', text: shopCopy.menu }] : []).concat(member.me.menu.filter((m) => config.groupReady || m.icon !== 'group'));
}
// 管理员（会员记录上有 admin: true）多一行「运营后台」
const ADMIN_ROW = { icon: 'shield', text: adminCopy.entry };

/** 协议那句话里的书名号 → 正文类型（pages/doc 的 type 参数）。这句话不放进后台「文字和图片」，书名号里的字不会变 */
const DOC_TYPE = { 用户协议: 'agreement', 隐私政策: 'privacy' };

/** 把协议那句话按书名号拆开，《…》部分单独可点。文字本身不改。 */
function splitAgreement(text) {
  const parts = [];
  const re = /《([^》]+)》/g;
  let last = 0;
  let m = re.exec(text);
  while (m) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), doc: '' });
    parts.push({ text: m[0], doc: m[1] });
    last = re.lastIndex;
    m = re.exec(text);
  }
  if (last < text.length) parts.push({ text: text.slice(last), doc: '' });
  return parts;
}

/**
 * 会员页的四项权益只有名称，图标取注册页同名权益的图标。
 * 按打包进来的原文对：运营在后台改了其中一边的名称，图标照样找得到
 */
function memberPerks() {
  const base = overrides.original('member') || member;
  return member.me.perks.map((title, i) => {
    const j = base.join.perks.findIndex((p) => p.title === base.me.perks[i]);
    return { title: title, icon: j >= 0 ? member.join.perks[j].icon : '' };
  });
}

/**
 * 新保存的计划展示结果快照，旧计划缺少快照时按原有方式重算。
 * 没有保存的计划（或存的输入已经算不出来）时返回 saved: false，卡片只留去计算页的入口，
 * 文字用首页「分段补给计算」入口的原文（content/home.js#fuelEntry）。
 */
function planCard() {
  const saved = store.getPlan();
  const tpl = member.me.plan;
  if (saved && saved.input) {
    try {
      const r = saved.result && Array.isArray(saved.result.items) ? saved.result : fuel.planFuel(saved.input);
      const sport = fuel.SPORTS.find((s) => s.key === saved.input.sport);
      if (sport) {
        const counts = [r.gelCount, r.proCount];
        let n = 0;
        return {
          saved: true,
          line1: tpl.line1.replace('[项目]', sport.label).replace('[预计时长]', r.durationLabel),
          line2: tpl.line2.replace(/\[支数\]/g, () => counts[n++]),
          // 一支一个圆点，顺序同时间表：能量胶实心黄绿，能量胶PRO 空心
          dots: r.items.map((it, i) => ({ key: i, product: it.product }))
        };
      }
    } catch (e) { /* 存的输入不合法时按没有计划处理 */ }
  }
  return { saved: false, line1: home.fuelEntry.title, line2: home.fuelEntry.body, dots: [] };
}

/** 个人活动独立读取，结束和下架的记录仍可回看。旧缓存可在首次请求前提供占位。 */
function myEvents() {
  const states = member.me.events.states;
  const remote = events.getMyEvents();
  const loaded = events.getLoadState('mine');
  const mapRow = (record) => {
    const e = record.event;
    const state = record.state;
    const lifecycle = e ? eventState(e) : null;
    const stateText = state === 'signed' ? states[0] : states[1];
    return {
      id: record.id || e && e.id,
      title: e ? e.title : clientCopy.historyUnavailable,
      meta: e ? [e.date, e.city].filter(Boolean).join(' · ') : '',
      available: !!e,
      state: state,
      stateText: lifecycle && lifecycle.readOnly ? stateText + ' · ' + lifecycle.label : stateText
    };
  };
  if (loaded.hasData) return remote.map(mapRow);
  const signed = store.getSignups();
  const reminded = store.getReminders().filter((id) => signed.indexOf(id) < 0);
  return signed.map((id) => ({ id: id, event: events.getEvent(id), state: 'signed' }))
    .concat(reminded.map((id) => ({ id: id, event: events.getEvent(id), state: 'reminded' })))
    .filter((r) => r.event).map(mapRow);
}

/**
 * 头部和会员卡上的个人信息。云开发下手机号是打码后的。
 * 昵称是用户自己填的（点名字改），没填时显示 content 里的「SPORTSIX 会员」；
 * 会员编号由云函数按注册先后发；积分注册时送 500。编号还没拿到时显示「—」，不把方括号占位露给用户。
 */
function profile() {
  const m = store.getMember() || {};
  return {
    nickname: m.nickname || member.me.profile.nickname,
    phone: m.phoneMasked || '',
    memberNo: member.me.card.memberNo.replace(/\[[^\]]+\]/, m.memberNo || '—'),
    points: String(typeof m.points === 'number' ? m.points : 0)
  };
}

/** 菜单最上面一行「我的礼品」，有没领的礼品时右边写几份待领取 */
function giftRow() {
  const n = store.getGiftsWaiting();
  return { icon: 'ticket', text: giftsCopy.menu, badge: n > 0 ? format.fill(giftsCopy.waiting, { n: n }) : '' };
}

/** 会随别的页面变化的部分：注册状态、补给计划、我的活动 */
function readState() {
  const registered = store.isMember();
  return {
    registered: registered,
    menu: [giftRow()].concat(menuRows(), (store.getMember() || {}).admin ? [ADMIN_ROW] : []),
    profile: profile(),
    plan: registered ? planCard() : null,
    myEvents: registered ? myEvents() : [],
    historyLoading: registered && events.getLoadState('mine').loading,
    historyLoaded: registered && events.getLoadState('mine').hasData,
    historyError: registered && !!events.getLoadState('mine').error,
    historyStale: registered && events.getLoadState('mine').stale
  };
}

/** 页面上来自 content 的字和图。每次都现取：后台改过的字和图可能在页面加载之后才到 */
function contentData() {
  return {
    clientCopy: clientCopy,
    join: member.join,
    me: member.me,
    agreement: splitAgreement(member.join.agreement),
    perks: memberPerks(),
    wordmark: assetUrl('assets/logo/sportsix-wordmark-white.svg'),
    slogan: assetUrl('assets/logo/win-your-day-white.svg'),
    joinArc: assetUrl('assets/graphics/join-arc.svg'),
    cardArc: assetUrl('assets/graphics/member-card-arc.svg'),
    packGel: assetUrl('assets/product/energy-gel-grape-v2.png'),
    packPro: assetUrl('assets/product/energy-gel-pro-pineapple-v2.png'),
    newsCopy: messages.news.ask
  };
}

/** 会员页白底从会员卡下沿开始：头部上沿到卡片下沿是设计稿的 302px */
function toneThreshold() {
  try {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return Math.round(302 * info.windowWidth / 390);
  } catch (e) {
    return 302;
  }
}

Page({
  data: Object.assign(baseData(), contentData(), {
    historyNextCursor: null,
    agreed: false,
    // 刚加入会员、还没订阅新活动通知时出现的「有新活动时通知你」
    newsAsk: false,
    // 改昵称的弹层
    nameEditing: false,
    nameDraft: '',
    nameSaving: false,
    // 云开发下注册按钮是手机号快速验证组件；没配云环境时是普通按钮，只在本机记录
    cloudMode: cloud.enabled()
  }, readState()),

  /** 图片加载完（或加载失败）：让它淡入 */
  onImgLoad(e) {
    imgLoaded(this, e);
  },

  onLoad() {
    this.setData(baseData());
    this.toneAt = toneThreshold();
    // 云端数据同步完成后重读（会员状态以云端为准）
    this.offStore = store.onChange(() => {
      this.setData(readState()); this.syncShareMenu();
      if (store.isMember() && !this.hadMembership) { this.hadMembership = true; this.onHistoryRetry(); }
    });
    this.offEvents = events.onChange(() => this.setData(readState()));
    // 底部导航页一直开着：后台改的字和图到了当场换上（菜单、补给计划卡片的字在 readState 里）
    this.offContent = overrides.follow(this, () => Object.assign(contentData(), readState()));
  },

  onUnload() {
    this.disposed = true;
    if (this.offStore) this.offStore();
    if (this.offEvents) this.offEvents();
    if (this.offContent) this.offContent();
  },

  onShow() {
    selectTab(this, 3);
    // 注册状态、补给计划、提醒、报名都可能在别的页面变了，每次显示都重读；活动列表再从云端取一次
    this.setData(readState());
    this.syncShareMenu();
    this.hadMembership = store.isMember();
    if (this.hadMembership) this.loadHistory(null, true);
  },

  /** 只有注册页能转发，收到的人打开看到的也是注册页 */
  onShareAppMessage() {
    return shareCard(TABS.me);
  },

  /**
   * 会员页上有昵称、手机号、会员编号，转发卡片的配图又是当前页面的截图，所以注册以后把「转发」收起来；
   * 没注册时是注册页，可以转发。
   */
  syncShareMenu() {
    try {
      if (this.data.registered) wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
      else wx.showShareMenu({ menus: ['shareAppMessage'] });
    } catch (e) { /* 旧基础库没有 menus 参数时忽略 */ }
  },

  onPageScroll(e) {
    // 注册页整页深色底；会员页滚过会员卡以后是白底
    navTone(this, e.scrollTop, this.data.registered ? this.toneAt : Infinity);
  },

  onAgree() {
    this.setData({ agreed: !this.data.agreed });
  },

  /** 点协议那句话里的《用户协议》《隐私政策》：打开对应的正文 */
  onDoc(e) {
    go('doc', { type: DOC_TYPE[e.currentTarget.dataset.doc] });
  },

  /** 手机号按钮同时是「同意隐私政策」的按钮（open-type 里的 agreePrivacyAuthorization），微信会在这里记下用户已同意 */
  onAgreePrivacy() {},

  /**
   * 没勾选协议时，注册按钮是普通按钮，点了走这里：提示先勾选。
   * 没配云环境时，勾选后也走这里：不取手机号，只在本机记「已注册」，用来看页面状态。
   */
  onRegister() {
    // 没勾选协议就点按钮：提示一句，不然看起来像按钮坏了
    if (!this.data.agreed) { wx.showToast({ title: messages.register.needAgree, icon: 'none' }); return; }
    if (this.data.cloudMode) return;
    store.register().then((r) => this.afterRegister(r));
  },

  /**
   * 注册（云开发）：手机号快速验证组件的回调。用户同意后拿到 e.detail.code，交给云函数换手机号并建会员；
   * 用户拒绝时没有 code，停在本页。这个组件只对已认证的非个人主体开放，并且按次收费（见微信官方文档）。
   */
  onPhone(e) {
    const code = e.detail && e.detail.code;
    if (!code || this.registering) return;
    this.registering = true;
    store.register(code)
      .then((r) => this.afterRegister(r))
      .catch(() => wx.showToast({ title: messages.register.failed, icon: 'none' }))
      .then(() => { this.registering = false; });
  },

  /** 注册完成。joined.isNew 为 false 时是老会员重新登录，不提「已送积分」 */
  afterRegister(joined) {
    // 本页切到会员状态
    this.setData(readState());
    this.syncShareMenu();
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    navTone(this, 0, this.toneAt);

    const action = pendingAction.take();
    if (action && action.type === 'signup') {
      go('event-detail', { id: action.eventId });
      wx.showToast({ title: clientCopy.loginContinue, icon: 'none' });
      return;
    }
    // 只对会员开放的现场互动：回到那个互动
    if (action && action.type === 'interact') {
      go('interact', { id: action.id });
      wx.showToast({ title: interactCopy.loginContinue, icon: 'none' });
      return;
    }
    // 留在会员页的：还没订阅新活动通知的，会员卡下面出一块「有新活动时通知你」，点一下就订上。
    // 订阅弹窗必须由点击直接弹出，手机号授权完成后不能自动接着弹，所以要他再点这一下
    if (config.subscribeTemplateId && !store.hasNews()) this.setData({ newsAsk: true });

    // 从计算页点「保存到我的」过来的：把那份输入存下，成功后回到计算页，由它按刚存下的输入还原
    const pending = store.getPendingPlan();
    if (!pending) { wx.showToast({ title: joined && joined.isNew === false ? messages.register.back : messages.register.ok, icon: 'none' }); return; }
    const saved = fuel.snapshot(pending);
    store.savePlan(saved.input, saved.result, saved.formulaVersion).then(() => {
      store.clearPendingPlan();
      this.setData(readState());
      getApp().globalData.fuelRestore = true;
      go('fuel');
    }).catch(() => {
      // 没存上：待保存的输入留着，计算页里还是那份输入，可以回去再点一次保存
      wx.showToast({ title: messages.plan.saveFailed, icon: 'none' });
    });
  },

  /** 「有新活动通知我」：弹微信的订阅窗。订上了说一句，没订上由 subscribeNews 提示；这一块都收起来 */
  onNewsAsk() {
    if (this.newsAsking) return;
    this.newsAsking = true;
    return events.subscribeNews().then((ok) => {
      this.newsAsking = false;
      if (this.disposed) return;
      this.setData({ newsAsk: false });
      if (ok) wx.showToast({ title: messages.news.ask.done, icon: 'none' });
    });
  },

  /** 「以后再说」：收起这一块。以后报名、抽奖时还会顺带问 */
  onNewsLater() {
    this.setData({ newsAsk: false });
  },

  /** 我的补给计划：有保存的计划时让计算页按它还原输入，没有时只是进入计算页 */
  onPlan() {
    if (this.data.plan && this.data.plan.saved) getApp().globalData.fuelRestore = true;
    go('fuel');
  },

  onHistoryRetry() { return this.loadHistory(); },

  onHistoryMore() {
    if (!this.data.historyNextCursor) return Promise.resolve();
    return this.loadHistory(this.data.historyNextCursor);
  },

  loadHistory(cursor, force) {
    if (!store.isMember()) return Promise.resolve();
    if (this.historyFetching && !force) return this.historyFetching;
    const request = (this.historyRequest || 0) + 1;
    this.historyRequest = request;
    this.historyFetching = events.fetchMyEvents(cursor)
      .then((d) => { if (!this.disposed && request === this.historyRequest) this.setData({ historyNextCursor: d.nextCursor || null }); })
      .catch(() => {})
      .then(() => {
        if (request !== this.historyRequest) return;
        this.historyFetching = null;
        if (!this.disposed) this.setData(readState());
      });
    return this.historyFetching;
  },

  onEvent(e) {
    const id = e.currentTarget.dataset.id;
    const row = this.data.myEvents.find((r) => r.id === id);
    if (row && row.available === false) { wx.showToast({ title: clientCopy.historyUnavailable, icon: 'none' }); return; }
    go('event-detail', { id: id });
  },

  onPoints() {
    go('points');
  },

  /**
   * 改昵称。输入框是昵称键盘（type="nickname"），键盘上方可以一键选用微信昵称。
   * 微信会在输入框失焦时异步检测内容，通过 bindnicknamereview 告知结果（基础库 2.29.1 起）；没通过的会被微信清空。
   * 所以保存时先等这个结果：等到「通过」就存，「没通过」提示换一个；1.5 秒内没等到（旧基础库、开发者工具）按通过处理。
   */
  onNameEdit() {
    tick();
    this.nameReview = null;
    this.setData({ nameEditing: true, nameDraft: (store.getMember() || {}).nickname || '', nameSaving: false });
  },

  onNameCancel() {
    if (this.data.nameSaving) return;
    this.setData({ nameEditing: false });
  },

  /** 内容变了，之前的检测结果作废 */
  onNameInput() {
    this.nameReview = null;
  },

  onNameReview(e) {
    const d = e.detail || {};
    this.nameReview = d.pass || d.timeout ? 'pass' : 'fail';
    if (this.nameWaiting) this.nameWaiting(this.nameReview);
  },

  onNameSubmit(e) {
    if (this.data.nameSaving) return;
    const name = String((e.detail.value || {}).nickname || '').trim();
    if (!name || name === ((store.getMember() || {}).nickname || '')) { this.setData({ nameEditing: false }); return; }
    this.setData({ nameSaving: true });
    const reviewed = this.nameReview
      ? Promise.resolve(this.nameReview)
      : new Promise((resolve) => {
        const timer = setTimeout(() => resolve('pass'), 1500);
        this.nameWaiting = (r) => { clearTimeout(timer); resolve(r); };
      });
    reviewed.then((r) => {
      this.nameWaiting = null;
      if (r === 'fail') {
        this.nameReview = null;
        this.setData({ nameSaving: false, nameDraft: '' });
        wx.showToast({ title: messages.nickname.rejected, icon: 'none' });
        return null;
      }
      return store.setNickname(name).then(() => {
        this.setData(Object.assign({ nameEditing: false, nameSaving: false }, readState()));
        wx.showToast({ title: messages.nickname.saved, icon: 'none' });
      });
    }).catch(() => {
      this.setData({ nameSaving: false });
      wx.showToast({ title: messages.nickname.failed, icon: 'none' });
    });
  },

  /** 弹层里点到面板上不关闭 */
  noop() {},

  /** 菜单：隐私政策打开正文；联系我们弹出联系方式（和协议里写的是同一份）；加入社群的去向还没定 */
  onMenu(e) {
    const key = e.currentTarget.dataset.key;
    if (key === 'doc') { go('doc', { type: 'privacy' }); return; }
    if (key === 'shield') { go('admin'); return; }
    if (key === 'ticket') { go('gifts'); return; }
    if (key === 'gift') { const entry = this.selectComponent('#shop'); if (entry) entry.open(); return; }
    if (key === 'chat') {
      const item = member.me.menu.find((m) => m.icon === 'chat');
      wx.showModal({ title: item.text, content: legal.fill.contact, showCancel: false });
    }
  }
});
