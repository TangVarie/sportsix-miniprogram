const events = require('../../utils/events.js');
const store = require('../../utils/store.js');
const member = require('../../content/member.js');
const messages = require('../../content/messages.js');
const config = require('../../config.js');
const clientCopy = require('../../content/client-state.js');
const pendingAction = require('../../utils/pending-action.js');
const signupForm = require('../../utils/signup-form.js');
const formCopy = require('../../content/signup-form.js');
const interactCopy = require('../../content/interact.js');
const { eventState } = require('../../utils/event-state.js');
const { baseData, go, navTone, headerTone, imgLoaded, shareCard } = require('../../utils/page.js');

// 下面这些字都在用的时候从 content 现取：后台改过的字可能在页面加载之后才到，不能在模块加载时抄成常量
// 「已设提醒」的说法：活动自己带 actionDone 就用它（目前只有赛事示例有），否则用会员文案里同一个状态名
const remindedText = () => member.me.events.states[1];
// 「已报名」同样用会员文案里的状态名
const signedText = () => member.me.events.states[0];
// 报名结果的提示（content/messages）。没配云环境时没有地方登记报名，按网络异常提示
const signupToast = (code) => (code !== 'no_backend' && messages.signup[code]) || messages.signup.network;

/** 页面上来自 content、不随活动变的字 */
function contentData() {
  return { clientCopy: clientCopy, remindedText: remindedText(), signedText: signedText(), interactCopy: interactCopy };
}

/**
 * 报名表那张卡片：报了名、这场有报名表时才显示。
 * 填齐了的可以查看和修改，没填齐（旧版本报的名、运营后来加了必填项）的提示补填，活动开始以后只能查看。
 */
function formCard(event, signed) {
  if (!signed || !signupForm.hasForm(event)) return null;
  const e = event.raw || event;
  const mine = events.getSignupForm(event.id);
  const started = (e.date && Date.now() >= e.date) || e.cancelled;
  const complete = !mine || mine.complete !== false;
  const c = formCopy.card;
  if (started) return { title: c.title, body: c.closed, button: c.view, todo: false };
  // 还没取到本人填的内容时按填齐了算，不先闪一下「去补填」
  return complete ? { title: c.title, body: c.done, button: c.edit, todo: false } : { title: c.title, body: c.todo, button: c.fill, todo: true };
}

/** 报名须知要显示的几行。活动不用积分、也没填联系方式时不显示（返回 null） */
function signupNote(event, detail) {
  if (!event || !(event.cost > 0 || event.contact)) return null;
  const copy = detail.signupNote;
  return {
    title: copy.title,
    lines: (event.cost > 0 ? [copy.cost.replace('[积分]', event.cost)] : []).concat([copy.noCancel]),
    contactLabel: copy.contact,
    contact: event.contact
  };
}

Page({
  data: Object.assign(baseData(), contentData(), {
    loading: true,
    loadError: false,
    stale: false,
    unavailable: false,
    state: {},
    event: null,
    note: null,
    detail: null,
    headFields: [],
    rowFields: [],
    reminded: false,
    signed: false,
    groupReady: config.groupReady,
    // 报名表的卡片、这场活动正在进行的现场互动（都是设计稿里没有、后加的）
    form: null,
    live: []
  }),

  /** 图片加载完（或加载失败）：让它淡入 */
  onImgLoad(e) {
    imgLoaded(this, e);
  },

  onLoad(query) {
    this.eventId = query.id;
    this.setData(baseData());
    this.render();
    // 头部设计高 356px，状态栏滚出它之后文字换成黑色
    this.toneAt = headerTone(356);
    // 直接按 ID 读取，历史和列表第 50 场以后的活动也能查看。
    this.offStore = store.onChange(() => this.render());
    this.offEvents = events.onChange(() => this.render());
    this.onRetry();
  },

  /** 转发出去的是这场活动的详情页，标题用活动名称 */
  onShareAppMessage() {
    const e = this.data.event;
    return shareCard('/pages/event-detail/index?id=' + this.eventId, e ? e.title : '');
  },

  onShow() {
    this.render();
    this.onRetry();
  },

  onUnload() {
    this.disposed = true;
    if (this.offStore) this.offStore();
    if (this.offEvents) this.offEvents();
  },

  onRetry() {
    if (this.fetching) return this.fetching;
    this.setData({ loading: true, loadError: false, unavailable: false });
    this.fetching = events.fetchEvent(this.eventId)
      .then(() => { this.detailLoaded = true; })
      .catch(() => {})
      .then(() => { this.fetching = null; if (!this.disposed) this.render(); });
    return this.fetching;
  },

  render() {
    const event = events.getEvent(this.eventId);
    const load = events.getLoadState('detail', this.eventId);
    const requestState = {
      loading: load.loading || !event && !this.detailLoaded && !load.error,
      loadError: !!load.error, stale: !!event && !!load.error,
      unavailable: !event && this.detailLoaded && !load.error
    };
    if (!event) { this.setData(Object.assign(contentData(), { event: null }, requestState)); return; }
    if (event.title) wx.setNavigationBarTitle({ title: event.title });
    const detail = events.getDetail(event);
    const signed = events.hasSignup(event.id);
    const reminded = events.hasReminder(event.id);
    this.setData(Object.assign(contentData(), requestState, {
      event: event,
      detail: detail,
      headFields: detail.fields.filter((f) => f.head),
      rowFields: detail.fields.filter((f) => !f.head),
      reminded: reminded,
      remindedText: event.actionDone || remindedText(),
      signed: signed,
      // 报了名、还没开始：底栏左边的按钮换成「加到日历」（提醒报名开放已经用不上了）
      calendar: events.calendarReady(event, signed),
      state: eventState(event, { signed: signed, reminded: reminded }),
      note: signupNote(event, detail),
      form: formCard(event, signed),
      live: events.getLiveFor(event.id)
    }));
  },

  onPageScroll(e) {
    navTone(this, e.scrollTop, this.toneAt);
  },

  onEvents() { go('events'); },

  onBack() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else go('events');
  },

  /** 加到手机日历：要在点击里直接调，系统会弹确认框 */
  onCalendar() {
    if (!this.data.event || this.addingCalendar) return;
    const copy = this.data.detail.calendar;
    if (!this.data.calendar) { wx.showToast({ title: copy.failed, icon: 'none' }); return; }
    this.addingCalendar = true;
    return events.addToCalendar(this.data.event).then((r) => {
      this.addingCalendar = false;
      // 用户自己点了取消：不提示
      if (r === 'added') wx.showToast({ title: copy.added, icon: 'none' });
      else if (r === 'denied') wx.showToast({ title: copy.denied, icon: 'none' });
      else if (r === 'failed') wx.showToast({ title: copy.failed, icon: 'none' });
      return r;
    });
  },

  onRemind() {
    if (!this.data.event || this.reminding) return;
    // 已经设了提醒：点了说一句什么时候提醒，不能没反应
    if (this.data.reminded) { wx.showToast({ title: this.data.detail.reminderHint, icon: 'none' }); return; }
    const state = eventState(this.data.event, { signed: this.data.signed, reminded: this.data.reminded });
    if (!state.canRemind) { wx.showToast({ title: state.reminderLabel, icon: 'none' }); return; }
    this.reminding = true;
    return events.remind(this.data.event.id).then(() => { this.reminding = false; this.render(); });
  },

  onSignup() {
    if (!this.data.event || this.signing) return;
    // 已经报了名：点了说清楚不能自己取消、要调整找谁，不能没反应
    if (this.data.signed) { wx.showToast({ title: this.data.detail.signupNote.noCancel, icon: 'none' }); return; }
    const state = eventState(this.data.event, { signed: this.data.signed });
    if (!state.canSignup) { this.render(); wx.showToast({ title: state.signupLabel, icon: 'none' }); return; }
    // 登录完成后回到原活动，由用户再次确认，避免自动扣积分。
    if (!store.isMember()) { pendingAction.setSignup(this.eventId); go('join'); return; }
    const event = this.data.event;
    const cost = event.cost > 0 ? event.cost : 0;
    const short = () => { const p = (store.getMember() || {}).points; return cost > 0 && typeof p === 'number' && p < cost; };
    // 有报名表的活动：先去填表，提交时再请求订阅、确认积分、报名
    const withForm = signupForm.hasForm(event);
    // 本机记着的积分不够：这个数可能是旧的（运营刚给加了积分），先和云端对一下再说够不够
    if (short()) {
      this.signing = true;
      wx.showLoading({ title: '', mask: true });
      store.sync().catch(() => false).then(() => {
        wx.hideLoading();
        if (short()) { this.signing = false; this.sayShort(cost); return; }
        if (withForm) { this.signing = false; go('signup-form', { id: this.eventId }); return; }
        // 对完发现够了：接着报。这时已经不是点击的那一下，订阅请求弹不出来，这一次就不问了
        this.finishSignup(event, cost, Promise.resolve(''));
      });
      return;
    }
    if (withForm) { go('signup-form', { id: this.eventId }); return; }
    this.signing = true;
    // 先请用户订阅一次消息（必须由这次点击直接触发）：同意了的，报名被取消或活动取消时能收到微信通知；不同意也照样报
    this.finishSignup(event, cost, events.askSubscribe());
  },

  /** 报名的后半段：等订阅的结果（templateId，没同意是空的）→ 要用积分的确认一次 → 报名 */
  finishSignup(event, cost, asked) {
    asked
      .then((templateId) => this.confirmSignup(cost).then((go_) => (go_ ? store.signup(event.id, templateId, cost).then(() => true) : false)))
      .then((done) => {
        if (!done) return;
        this.setData({ signed: true });
        this.render();
        wx.showToast({ title: signupToast('ok'), icon: 'success' });
      })
      .catch((e) => {
        // 云端说还不是会员（比如换了设备、本机缓存是旧的）：去注册
        if (e.code === 'not_member') { pendingAction.setSignup(this.eventId); go('join'); return; }
        // 积分不够：顺便取一次最新的活动，万一要用的积分也改过，页面上的数跟着变
        if (e.code === 'insufficient_points') { this.onRetry(); this.sayShort(cost); return; }
        // 这场要用的积分刚改过：没扣。取一次最新的活动，页面上的数跟着变，再点报名时按新的数确认
        if (e.code === 'cost_changed') this.onRetry();
        // 运营刚给这场加了报名表：取一次最新的活动，再点报名时先填表
        if (e.code === 'form_incomplete' || e.code === 'form_changed') { this.onRetry(); wx.showToast({ title: formCopy.errors[e.code], icon: 'none' }); return; }
        // 名额刚满、报名刚截止、还没开放、活动下线了：取一次最新的活动，按钮跟着变，不再停在「立即报名」
        if (['full', 'closed', 'not_open', 'not_found'].indexOf(e.code) >= 0) this.onRetry();
        wx.showToast({ title: signupToast(e.code), icon: 'none' });
      })
      .then(() => { this.signing = false; });
  },

  /** 积分不够：说清楚这场要多少 */
  sayShort(cost) {
    wx.showToast({ title: signupToast('insufficient_points').replace('[积分]', cost), icon: 'none' });
  },

  /** 报名前确认一次（不用积分的也确认，防止误点占名额）：用多少积分、报名后不能自行取消。resolve 是否继续 */
  confirmSignup(cost) {
    const copy = this.data.detail.signupNote;
    return new Promise((resolve) => {
      wx.showModal({
        title: copy.confirmTitle,
        content: cost ? copy.confirm.replace('[积分]', cost) : copy.confirmFree,
        success: (res) => resolve(!!res.confirm),
        fail: () => resolve(false)
      });
    });
  },

  /** 报名表：查看、修改或补填 */
  onForm() {
    go('signup-form', { id: this.eventId });
  },

  /** 这场活动的现场互动 */
  onLive(e) {
    go('interact', { id: e.currentTarget.dataset.id });
  },

  onGroup() {
    // 群的形式（企业微信群、客服二维码）定了以后在这里接；现在这个入口不显示（config.groupReady）
  }
});
