const copy = require('../../content/gifts.js');
const store = require('../../utils/store.js');
const format = require('../../utils/format.js');
const clientCopy = require('../../content/client-state.js');
const { baseData, go, navTone, headerTone, shareCard, tick, TABS } = require('../../utils/page.js');
const pendingAction = require('../../utils/pending-action.js');
const overrides = require('../../utils/overrides.js');

/** 一份礼品 → 页面显示用的数据。meta 是卡片最下面一行：领了的写什么时候领的，没领的写领取截止，过了的写已过领取时间 */
function row(g) {
  let meta = '';
  if (g.claimed) meta = g.claimedAt ? format.fill(copy.claimedAt, { 时间: format.moment(g.claimedAt) }) : '';
  else if (g.expired) meta = copy.expired;
  else if (g.endAt) meta = format.fill(copy.endAt, { 时间: format.moment(g.endAt) });
  return { id: g.id, title: g.title, note: g.note, claimed: !!g.claimed, code: g.code || '', expired: !!g.expired, meta: meta, claiming: false };
}
const waitingOf = (list) => String(list.filter((g) => !g.claimed && !g.expired).length);

/**
 * 我的礼品：运营发给这位会员的礼品（兑换码），点「领取」拿到码，可以复制。从「我的」菜单里进来。
 * 设计稿里没有这一页，样子沿用积分页。数据从云端取（utils/store.js 的 fetchGifts、claimGift）。
 * 领礼品不和订阅消息挂钩：运营规范不允许订阅后给奖励，这一页上不放订阅按钮。
 */
Page({
  data: Object.assign(baseData(), {
    copy: copy,
    clientCopy: clientCopy,
    gifts: [],
    waiting: '0',
    loading: true,
    giftsLoaded: false,
    loadError: false
  }),

  onLoad() {
    // 没加入会员的不该到这一页（比如别人转发过来的链接）：去加入页
    if (!store.getMember()) { pendingAction.clear(); go('join'); return; }
    this.setData(baseData());
    // 头部设计高 216px，和积分页一样
    this.toneAt = headerTone(216);
    // 兑换码是个人的，不让转发
    try { wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] }); } catch (e) { /* 旧基础库忽略 */ }
    // 云端读回来的礼品原样记着：后台改的字在页面开着时才到，按它重新整理一遍（正在领的那份保持在领）
    this.raw = {};
    this.offContent = overrides.onChange(() => {
      const gifts = this.data.gifts.map((g) => (this.raw[g.id] ? Object.assign(row(this.raw[g.id]), { claiming: g.claiming }) : g));
      this.setData({ copy: copy, clientCopy: clientCopy, gifts: gifts });
    });
    this.onRetry();
  },

  onRetry() {
    if (this.fetching) return this.fetching;
    this.setData({ loading: true, loadError: false });
    this.fetching = store.fetchGifts()
      .then((list) => {
        if (this.disposed) return;
        list.forEach((g) => { this.raw[g.id] = g; });
        const gifts = list.map(row);
        this.setData({ gifts: gifts, waiting: waitingOf(gifts), loading: false, giftsLoaded: true });
      })
      .catch(() => { if (!this.disposed) this.setData({ loading: false, loadError: true }); })
      .then(() => { this.fetching = null; });
    return this.fetching;
  },

  /** 换掉列表里的一份（领到了、或者恢复成没在领的样子） */
  replace(id, next) {
    const gifts = this.data.gifts.map((g) => (g.id === id ? next(g) : g));
    this.setData({ gifts: gifts, waiting: waitingOf(gifts) });
  },

  /** 领取：领到后这一份换成带码的样子。领完了、过期了这类情况提示一句；过期或不在了的重新读一遍列表 */
  onClaim(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.gifts.find((g) => g.id === id);
    if (!item || item.claimed || item.claiming) return;
    this.replace(id, (g) => Object.assign({}, g, { claiming: true }));
    store.claimGift(id).then((gift) => {
      if (this.disposed) return;
      tick();
      this.raw[id] = gift;
      this.replace(id, () => row(gift));
    }).catch((err) => {
      if (this.disposed) return;
      const code = err && err.code;
      wx.showToast({ title: copy.errors[code] || copy.errors.network, icon: 'none' });
      this.replace(id, (g) => Object.assign({}, g, { claiming: false }));
      if (code === 'ended' || code === 'not_found') this.onRetry();
    });
  },

  /** 复制兑换码。复制成功时微信自己会提示「内容已复制」 */
  onCopy(e) {
    const code = e.currentTarget.dataset.code;
    if (code) wx.setClipboardData({ data: code });
  },

  onUnload() {
    this.disposed = true;
    if (this.offContent) this.offContent();
  },

  onPageScroll(e) {
    navTone(this, e.scrollTop, this.toneAt);
  },

  /** 转发按钮已经收起来了；万一还是触发了，转出去的是首页 */
  onShareAppMessage() {
    return shareCard(TABS.home);
  },

  onBack() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else go('me');
  }
});
