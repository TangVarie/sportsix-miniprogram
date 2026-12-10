const events = require('../../utils/events.js');
const store = require('../../utils/store.js');
const clientCopy = require('../../content/client-state.js');
const { eventState } = require('../../utils/event-state.js');
const { baseData, selectTab, go, navTone, headerTone, imgLoaded, shareCard, TABS } = require('../../utils/page.js');
const { assetUrl } = require('../../utils/assets.js');
const interactCopy = require('../../content/interact.js');
const overrides = require('../../utils/overrides.js');

/** 页面上来自 content 的字和图。每次都现取：后台改过的字和图可能在页面加载之后才到 */
function contentData() {
  return {
    clientCopy: clientCopy,
    arc: assetUrl('assets/graphics/events-header-arc.svg'),
    empty: events.getEmpty(),
    // 「有新活动通知我」那一行的文字
    news: events.getNews(),
    interactCopy: interactCopy
  };
}

Page({
  data: Object.assign(baseData(), contentData(), {
    loadError: false,
    stale: false,
    pastError: false,
    pastStale: false,
    pastLoading: false,
    tab: 'upcoming',
    hasUpcoming: false,
    // 第一次从云端取活动、还没返回
    loading: false,
    // 现在是不是已经订阅了新活动通知
    newsOn: false,
    upcoming: [],
    past: [],
    // 正在进行的现场互动（运营在后台打开后才有），显示在列表最上面
    live: []
  }),

  /** 图片加载完（或加载失败）：让它淡入 */
  onImgLoad(e) {
    imgLoaded(this, e);
  },

  onShareAppMessage() {
    return shareCard(TABS.events);
  },

  onLoad() {
    this.setData(baseData());
    this.setData({ past: events.listPast() });
    // 头部设计高 176px，状态栏滚出它之后文字换成黑色
    this.toneAt = headerTone(176);
    // 云端数据同步完成后重画（提醒状态以云端为准）
    this.offStore = store.onChange(() => this.render());
    this.offEvents = events.onChange(() => this.render());
    // 底部导航页一直开着：后台改的字和图到了当场换上
    this.offContent = overrides.onChange(() => this.render());
  },

  onPageScroll(e) {
    navTone(this, e.scrollTop, this.toneAt);
  },

  onShow() {
    selectTab(this, 2);
    this.render();
    this.onRetry();
    this.onPastRetry();
  },

  onUnload() {
    if (this.offStore) this.offStore();
    if (this.offEvents) this.offEvents();
    if (this.offContent) this.offContent();
  },

  /** 数据变化和加载状态变化都重画，网络错误不会伪装成空列表。 */
  render() {
    const upcoming = events.listUpcoming().map((e) => {
      const reminded = events.hasReminder(e.id);
      return Object.assign({}, e, { reminded: reminded, state: eventState(e, { reminded: reminded, signed: events.hasSignup(e.id) }) });
    });
    const load = events.getLoadState('upcoming');
    const past = events.getLoadState('past');
    this.setData(Object.assign(contentData(), {
      upcoming: upcoming, hasUpcoming: upcoming.length > 0, newsOn: events.hasNews(), live: events.getLive(),
      loading: load.loading && !load.hasData, loadError: !!load.error, stale: !!load.error && load.hasData,
      past: events.listPast(), pastLoading: past.loading && !past.hasData, pastError: !!past.error, pastStale: past.stale
    }));
  },

  onRetry() { return events.refresh().then(() => this.render()); },
  onPastRetry() { return events.refreshPast().then(() => this.render()); },

  /** 订阅新活动通知。已经订阅着的时候不再弹授权 */
  onNews() {
    if (this.subscribing) return;
    // 已经订阅着：点了说一句会怎么通知，不能没反应
    if (this.data.newsOn) { wx.showToast({ title: this.data.news.body, icon: 'none' }); return; }
    this.subscribing = true;
    return events.subscribeNews().then(() => {
      this.subscribing = false;
      this.render();
    });
  },

  onTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  onOpen(e) {
    go('event-detail', { id: e.currentTarget.dataset.id });
  },

  /** 现场互动的入口 */
  onLive(e) {
    go('interact', { id: e.currentTarget.dataset.id });
  },

  onRemind(e) {
    const id = e.currentTarget.dataset.id;
    const event = this.data.upcoming.find((x) => x.id === id);
    if (!event || this.reminding === id) return;
    // 已经设了提醒：点了说一句什么时候提醒，不能没反应
    if (event.reminded) { wx.showToast({ title: events.getDetail().reminderHint, icon: 'none' }); return; }
    const state = eventState(event, { reminded: event.reminded, signed: events.hasSignup(id) });
    if (!state.canRemind) { wx.showToast({ title: state.reminderLabel, icon: 'none' }); return; }
    this.reminding = id;
    return events.remind(id).then(() => { this.reminding = null; this.render(); });
  }
});
