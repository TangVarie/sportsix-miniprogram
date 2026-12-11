/** 用户页面的恢复流程测试。全部接口为本机替身，不连接真实云环境。 */
const assert = require('assert');
const path = require('path');
const { createEnv, ROOT } = require('./preview/runtime.js');

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks += 1; };
const eq = (value, expected, message) => { assert.deepStrictEqual(value, expected, message); checks += 1; };
const tick = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
const HOUR = 3600 * 1000;
const record = (id, extra) => Object.assign({ id, type: '赛事', title: '活动 ' + id, status: 'published', date: Date.now() + 24 * HOUR, signupStart: Date.now() - HOUR, signupEnd: Date.now() + HOUR, signupCount: 0, city: '上海', quota: 10 }, extra);

function session(options) {
  const o = Object.assign({ member: null, events: [], past: [], history: [] }, options);
  const calls = [];
  const handlers = Object.assign({}, o.handlers);
  const env = createEnv({
    keepModules: !!o.keepModules,
    storage: Object.assign(o.member ? { sx_member: o.member } : {}, o.storage),
    wx: { cloud: {
      init() {},
      callFunction({ data }) {
        calls.push(data);
        const defaults = {
          bootstrap: () => ({ member: o.member, plan: null, reminders: [], signups: [], news: false, notice: null, inbox: [] }),
          events: () => ({ events: o.events }),
          pastEvents: () => ({ past: o.past }),
          event: () => ({ event: o.events.find((e) => e.id === data.id) || null, readOnly: false }),
          myEvents: () => ({ records: o.history, nextCursor: null }),
          points: () => ({ member: o.member, logs: [] }),
          register: () => { o.member = { nickname: '会员', points: 500, memberNo: '100001', createdAt: Date.now() }; return { member: o.member, isNew: true }; },
          signup: () => ({ eventId: data.eventId, member: o.member })
        };
        return Promise.resolve().then(() => {
          const fn = handlers[data.action] || defaults[data.action];
          if (!fn) throw new Error('unexpected action ' + data.action);
          return fn(data);
        }).then((result) => ({ result: { ok: true, data: result } }), (e) => {
          // 业务错误（带 business 的）按云函数的样子返回 { ok: false, code }，其余照旧算网络失败
          if (e && e.business) return { result: { ok: false, code: e.business } };
          throw e;
        });
      }
    } }
  });
  Object.assign(require(path.join(ROOT, 'config.js')), { cloudEnv: 'test-env', sampleEvents: false, subscribeTemplateId: 'tmpl' });
  // 点报名先弹「确认报名」（不用积分的也弹）：这里替用户点「确定」。别的弹窗照旧只记下来
  const plainModal = env.wx.showModal;
  env.wx.showModal = (m) => {
    if (m.title !== '确认报名') return plainModal(m);
    env.wx.__calls.push({ api: 'showModal', args: m });
    m.success({ confirm: true });
  };
  env.launch();
  return { env, calls, handlers, options: o };
}

async function activityFailureAndRetry() {
  const s = session();
  s.handlers.events = () => { throw new Error('offline'); };
  const page = s.env.openPage('pages/events/index');
  await tick();
  ok(page.data.loadError && !page.data.loading, '首次活动加载失败显示错误状态');
  const html = s.env.renderHtml();
  ok(html.includes('暂时没能加载') && !html.includes('敬请期待'), '网络错误不会渲染无活动占位');
  s.handlers.events = () => ({ events: [record('a', { signupStart: Date.now() + HOUR })] });
  await page.onRetry();
  ok(page.data.hasUpcoming && !page.data.loadError, '点击重试恢复活动列表');
  eq(page.data.upcoming[0].state.key, 'not_open', '列表使用统一未开放状态');
  page.onUnload();
}

async function directDetailAndLoginReturn() {
  const s = session();
  const event = record('outside-list');
  let unavailable = true;
  s.handlers.event = () => { if (unavailable) throw new Error('offline'); return { event, readOnly: false }; };
  const detail = s.env.openPage('pages/event-detail/index', { id: event.id });
  await tick();
  ok(detail.data.loadError && !detail.data.event, '详情首次加载失败可重试');
  ok(!s.env.wx.__calls.some((c) => c.api === 'switchTab'), '详情网络失败不跳回列表');
  unavailable = false;
  await detail.onRetry();
  eq(detail.data.event.id, event.id, '公共列表外的活动能按 ID 打开');
  detail.onSignup();
  eq(s.env.wx.__calls.filter((c) => c.api === 'switchTab').pop().args.url, '/pages/me/index', '未加入会员时转到登录');
  detail.onUnload();
  const me = s.env.openPage('pages/me/index');
  await require(path.join(ROOT, 'utils/store.js')).register('phone-code').then((r) => me.afterRegister(r));
  await tick();
  const destination = s.env.wx.__calls.filter((c) => c.api === 'navigateTo').pop();
  eq(destination.args.url, '/pages/event-detail/index?id=' + event.id, '登录后回到原活动');
  eq(s.calls.filter((c) => c.action === 'signup').length, 0, '登录返回不会自动报名或扣积分');
  const reopened = s.env.openPage('pages/event-detail/index', { id: event.id });
  await tick();
  reopened.onSignup();
  await tick();
  eq(s.calls.filter((c) => c.action === 'signup').length, 1, '用户确认点击后才提交报名');
  reopened.onUnload();
  me.onUnload();
}

async function historyAndReadOnly() {
  // 活动没有结束时间：开始后 24 小时内是「活动已开始」，过了才是「活动已结束」
  const { eventState } = require(path.join(ROOT, 'utils/event-state.js'));
  const now = Date.now();
  eq([eventState({ status: 'published', date: now - HOUR }, {}, now).label, eventState({ status: 'published', date: now - HOUR }, {}, now).readOnly], ['活动已开始', true], '开始一小时显示活动已开始，不能报名');
  eq(eventState({ status: 'published', date: now - 25 * HOUR }, {}, now).label, '活动已结束', '开始超过一天才算结束');
  const ended = record('past', { date: Date.now() - 48 * HOUR });
  const s = session({ member: { nickname: '会员', points: 500 }, history: [{ id: ended.id, event: ended, state: 'signed' }] });
  let failing = true;
  s.handlers.myEvents = () => { if (failing) throw new Error('offline'); return { records: s.options.history, nextCursor: null }; };
  const me = s.env.openPage('pages/me/index');
  await tick();
  ok(me.data.historyError && !me.data.historyLoaded, '历史请求失败显示错误而非无记录');
  failing = false;
  await me.onHistoryRetry();
  eq(me.data.myEvents[0].id, ended.id, '已结束活动保留在个人记录中');
  ok(me.data.myEvents[0].stateText.includes('已结束'), '历史记录标明活动已结束');
  s.handlers.event = () => ({ event: ended, readOnly: true });
  const detail = s.env.openPage('pages/event-detail/index', { id: ended.id });
  await tick();
  ok(detail.data.state.readOnly && !detail.data.state.canSignup, '已结束详情只读');
  detail.onSignup();
  eq(s.calls.filter((c) => c.action === 'signup').length, 0, '只读活动不能提交报名');
  detail.onUnload();
  me.onUnload();
}

async function pointsAndHomeRefresh() {
  const s = session({ member: { nickname: '会员', points: 500 }, past: [{ name: '原赛事', year: '2026', image: '', home: true }] });
  s.handlers.points = () => { throw new Error('offline'); };
  const points = s.env.openPage('pages/points/index');
  await tick();
  ok(points.data.loadError && !points.data.pointsLoaded, '积分读取失败显示错误');
  const html = s.env.renderHtml();
  ok(html.includes('暂时没能加载') && !html.includes(points.data.copy.empty), '积分读取失败不显示无记录');
  s.handlers.points = () => ({ member: Object.assign({}, s.options.member, { points: 700 }), logs: [] });
  await points.onRetry();
  eq(points.data.points, '700', '积分重试成功更新余额');
  points.onUnload();
  const home = s.env.openPage('pages/home/index');
  await tick();
  eq(home.data.raceCards[0].name, '原赛事', '首页加载云端赛事');
  const events = require(path.join(ROOT, 'utils/events.js'));
  events.setPast([{ name: '更新赛事', year: '2026', image: '', home: true }, { name: '隐藏赛事', year: '2026', image: '', home: false }]);
  eq(home.data.raceCards.map((r) => r.name), ['更新赛事'], '其他页面更新赛事时首页立即同步并保留首页筛选');
  s.options.past = [{ name: '返回后赛事', year: '2026', image: '', home: true }];
  home.onShow();
  await tick();
  eq(home.data.raceCards[0].name, '返回后赛事', '返回首页重新刷新云端赛事');
  home.onUnload();
}

async function historyReturnIgnoresOlderFlight() {
  const s = session({ member: { nickname: '会员', points: 500 } });
  let release;
  let count = 0;
  s.handlers.myEvents = () => {
    count += 1;
    if (count === 1) return new Promise((resolve) => { release = resolve; });
    return { records: [{ id: 'new', event: record('new'), state: 'signed' }], nextCursor: null };
  };
  const page = s.env.openPage('pages/me/index');
  await tick();
  page.onShow();
  await tick();
  eq(page.data.myEvents.map((r) => r.id), ['new'], '返回会员页会发起新的历史查询');
  release({ records: [{ id: 'old', event: record('old'), state: 'signed' }], nextCursor: 'old-page' });
  await tick();
  eq(page.data.myEvents.map((r) => r.id), ['new'], '旧历史响应不能覆盖返回后新记录');
  eq(page.data.historyNextCursor, null, '旧响应不能覆盖新分页游标');
  page.onUnload();
}

async function snapshotsAndBoundaries() {
  const s = session({ member: { nickname: '会员', points: 500 } });
  await tick();
  const fuel = require(path.join(ROOT, 'utils/fuel-plan.js'));
  const snapshot = fuel.snapshot({ sport: 'road', minutes: 240 });
  snapshot.result.gelCount = 1;
  snapshot.result.proCount = 2;
  // 注入本地已保存快照，不让测试依赖服务端公式版本。
  const s2 = session({ member: { nickname: '会员', points: 500 } });
  s2.handlers.savePlan = (data) => ({ plan: { input: data.input, result: data.result, formulaVersion: data.formulaVersion, savedAt: Date.now() } });
  await tick();
  await require(path.join(ROOT, 'utils/store.js')).savePlan(snapshot.input, snapshot.result, snapshot.formulaVersion);
  const me = s2.env.openPage('pages/me/index');
  ok(me.data.plan.line2.includes('1') && me.data.plan.line2.includes('2'), '会员卡使用保存的数量快照');
  const { eventState } = require(path.join(ROOT, 'utils/event-state.js'));
  const now = Date.now();
  eq(eventState(record('full', { quota: 1, signupCount: 1 }), {}, now).key, 'full', '满额状态可见');
  eq(eventState(record('closed', { signupEnd: now - 1 }), {}, now).key, 'closed', '截止状态可见');
  eq(eventState({ raw: record('closed', { signupEnd: now - 1 }), readOnly: true }, {}, now).key, 'closed', '已发布活动只读标志不会把截止误标为下架');
  // 时间范围写「到」，只有一头时说清楚是开始还是截止
  const format = require(path.join(ROOT, 'utils/format.js'));
  const t1 = Date.UTC(2026, 2, 1, 2, 0);
  const t2 = Date.UTC(2026, 2, 5, 10, 0);
  eq([format.range(t1, t2), format.range(t1, null), format.range(null, t2)], ['3月1日 10:00 到 3月5日 18:00', '3月1日 10:00 起', '3月5日 18:00 截止'], '报名时间范围的写法');
  const atStart = eventState(record('ended', { date: now }), {}, now);
  eq([atStart.key, atStart.readOnly, atStart.canSignup], ['started', true, false], '活动日期即缺省截止边界：开始那一刻起报不了名，显示活动已开始');
  eq(eventState(record('cancelled', { cancelled: true }), {}, now).key, 'cancelled', '取消状态可见');
  me.onUnload();
}

const FORM = [
  { id: 'name', kind: 'text', label: '姓名', required: true },
  { id: 'gender', kind: 'single', label: '性别', required: true, options: ['男', '女'] },
  { id: 'idno', kind: 'idno', label: '证件号码', required: true },
  { id: 'gel', kind: 'multi', label: '想试的补给', required: false, options: ['能量胶BASIC', '能量胶PRO'], hint: '会按这个准备现场补给' }
];
const input = (page, id, value) => page.onInput({ currentTarget: { dataset: { id: id } }, detail: { value: value } });
const option = (page, id, value) => page.onOption({ currentTarget: { dataset: { id: id, option: value } } });

/** 有报名表的活动：点报名先去填表；没填齐、没勾同意都不提交；填好了和报名一起交；报名后能改 */
async function calendarFlow() {
  const event = record('cal', { date: Date.now() + 3 * 24 * HOUR, venue: '滨江' });
  const s = session({ member: { nickname: '会员', points: 500, memberNo: '100001' }, events: [event] });
  let added = null;
  s.env.wx.addPhoneCalendar = (o) => { added = o; o.success({}); };
  const toasts = () => s.env.wx.__calls.filter((c) => c.api === 'showToast');
  const detail = s.env.openPage('pages/event-detail/index', { id: 'cal' });
  await tick();
  ok(!detail.data.calendar, '没报名时没有「加到日历」');
  detail.onSignup();
  await tick(); await tick();
  ok(detail.data.signed && detail.data.calendar, '报名后底栏出现「加到日历」');
  const copy = detail.data.detail.calendar;
  await detail.onCalendar();
  eq([added.title, added.startTime, added.location, added.alarm, added.alarmOffset, added.description], [event.title, Math.floor(event.date / 1000), '上海 滨江', true, 24 * 3600, copy.description], '写进日历的是活动名、开始时间、地点，提前一天提醒');
  eq(toasts().pop().args.title, copy.added, '加上了有提示');
  s.env.wx.addPhoneCalendar = (o) => o.fail({ errMsg: 'addPhoneCalendar:fail cancel' });
  const before = toasts().length;
  await detail.onCalendar();
  eq(toasts().length, before, '用户点了取消不提示');
  s.env.wx.addPhoneCalendar = (o) => o.fail({ errMsg: 'addPhoneCalendar:fail auth deny' });
  await detail.onCalendar();
  eq(toasts().pop().args.title, copy.denied, '没给日历权限时说去哪里打开');
  detail.onUnload();

  const events = require(path.join(ROOT, 'utils/events.js'));
  const now = Date.now();
  eq([events.calendarEvent(record('a', { date: now + 5 * HOUR }), now).alarmOffset, events.calendarEvent(record('b', { date: now + HOUR }), now).alarmOffset], [3600, 0], '离开始不到一天提前一小时提醒，再近就开始时提醒');
  ok(!events.calendarReady(record('c', { date: now - HOUR }), true, now) && !events.calendarReady(record('d', { cancelled: true }), true, now) && !events.calendarReady(record('e'), false, now), '开始了、取消了、没报名都不显示');
  ok(events.calendarReady(record('f', { signupEnd: now - HOUR }), true, now), '报名截止了、活动还没开始的照样能加');
  delete s.env.wx.addPhoneCalendar;
  ok(!events.calendarReady(record('g'), true, now), '微信版本太旧没有这个接口时不显示');
}

async function signupFormFlow() {
  const event = record('f', { form: FORM });
  const s = session({ member: { nickname: '会员', points: 500, memberNo: '100001' }, events: [event] });
  let mine = null;
  s.handlers.event = () => ({ event, readOnly: false, mine: mine, live: [{ id: 'w1', title: '幸运大转盘', kind: 'wheel', eventId: 'f' }] });
  s.handlers.signup = (data) => { mine = { answers: data.answers, complete: true }; return { eventId: data.eventId, member: s.options.member }; };
  s.handlers.saveAnswers = (data) => ({ answers: data.answers, complete: true });
  const detail = s.env.openPage('pages/event-detail/index', { id: 'f' });
  await tick();
  eq(detail.data.live.map((x) => x.id), ['w1'], '活动详情显示这场的现场互动');
  eq(detail.data.form, null, '没报名时不显示报名表卡片');
  detail.onSignup();
  eq(s.env.wx.__calls.filter((c) => c.api === 'navigateTo').pop().args.url, '/pages/signup-form/index?id=f', '有报名表的活动点报名先去填表');
  eq(s.calls.filter((c) => c.action === 'signup').length, 0, '去填表时还没报名');

  const form = s.env.openPage('pages/signup-form/index', { id: 'f' });
  await tick();
  eq([form.data.mode, form.data.fields.length], ['signup', 4], '报名表按活动上的项显示');
  eq(form.data.fields.find((f) => f.id === 'gel').hint, '会按这个准备现场补给', '运营写的填写说明显示出来');
  form.onSubmit();
  ok(form.data.fields.filter((f) => f.error).map((f) => f.id).join() === 'name,gender,idno', '没填的必填项标出来');
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, form.data.copy.errors.missing, '提示还有必填项没填');
  input(form, 'name', ' 王小明 ');
  option(form, 'gender', '男');
  option(form, 'gel', '能量胶PRO');
  input(form, 'idno', '110105194912310021');
  form.onSubmit();
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, form.data.copy.errors.idno, '身份证号最后一位不对，提交前就拦下');
  input(form, 'idno', '11010519491231002x');
  form.onSubmit();
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, form.data.copy.needAgree, '没勾同意隐私政策不提交');
  eq(s.calls.filter((c) => c.action === 'signup').length, 0, '前面几次都没提交');
  form.onAgree();
  form.onSubmit();
  await tick();
  const call = s.calls.filter((c) => c.action === 'signup').pop();
  eq(call.answers, { name: '王小明', gender: '男', idno: '11010519491231002X', gel: ['能量胶PRO'] }, '整理好的回答和报名一起交');
  eq(call.templateId, 'tmpl', '提交这一下请求订阅');
  const events = require(path.join(ROOT, 'utils/events.js'));
  const store = require(path.join(ROOT, 'utils/store.js'));
  ok(store.hasSignup('f') && events.getSignupForm('f').complete, '报上名，记下已填好');
  form.onUnload();
  detail.render();
  eq([detail.data.form.todo, detail.data.form.button], [false, detail.data.form.button], '报名后详情里有报名表卡片');
  ok(!detail.data.form.todo, '填齐了不提示补填');

  // 报名后改：不再报名，只改报名表
  const edit = s.env.openPage('pages/signup-form/index', { id: 'f' });
  await tick();
  eq([edit.data.mode, edit.data.fields.find((f) => f.id === 'name').value], ['edit', '王小明'], '再进来是修改，带着填过的内容');
  input(edit, 'name', '王大明');
  edit.onSubmit();
  await tick();
  eq(s.calls.filter((c) => c.action === 'signup').length, 1, '修改不会再报一次名');
  eq(s.calls.filter((c) => c.action === 'saveAnswers').pop().answers.name, '王大明', '修改交给 saveAnswers');
  edit.onUnload();

  // 填表时运营改了选项：云端说格式不对，页面重新读取，选过但已经没有的标出来，提示报名表更新了
  const fresh = record('g', { form: FORM });
  s.options.events.push(fresh);
  s.handlers.event = (data) => (data.id === 'g' ? { event: fresh, readOnly: false, mine: null, live: [] } : { event, readOnly: false, mine: mine, live: [] });
  const stale = s.env.openPage('pages/signup-form/index', { id: 'g' });
  await tick();
  input(stale, 'name', '王小明');
  option(stale, 'gender', '男');
  input(stale, 'idno', 'E12345678');
  stale.onAgree();
  fresh.form = FORM.map((f) => (f.id === 'gender' ? Object.assign({}, f, { options: ['先生', '女士'] }) : f));
  s.handlers.signup = () => { throw Object.assign(new Error('bad'), { business: 'bad_answer' }); };
  stale.onSubmit();
  await tick(); await tick();
  eq(stale.data.fields.find((f) => f.id === 'gender').options.map((o) => o.text), ['先生', '女士'], '重新读取后换成新的选项');
  ok(stale.data.fields.find((f) => f.id === 'gender').error && !stale.values.gender, '选过但已经没有的去掉并标出来');
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, stale.data.copy.errors.form_changed, '提示报名表刚更新');
  eq(stale.values.name, '王小明', '别的项填的内容留着');
  ok(stale.data.fields.some((f) => f.id === 'idno' && f.value === 'E12345678'), '护照号这类带字母的证件号码能填');
  stale.onUnload();
  ok(!require('fs').readFileSync(path.join(ROOT, 'pages/signup-form/index.wxml'), 'utf8').includes('idcard'), '证件号码不用只有数字和 X 的身份证键盘');

  // 旧版本报的名没填表：详情里提示补填
  mine = { answers: {}, complete: false };
  await detail.onRetry();
  eq(detail.data.form.todo, true, '没填齐时提示去补填');
  detail.onUnload();
}

/** 已报名的人打开报名表时没读到云端：不显示一张空表让人保存（保存会把之前填的冲掉），停在读取失败 */
async function signupFormLoadFailure() {
  const event = record('h', { form: FORM });
  const s = session({ member: { nickname: '会员', points: 500, memberNo: '100001' }, events: [event] });
  s.env.wx.setStorageSync('sx_signups', ['h']);
  require(path.join(ROOT, 'utils/store.js')).sync();
  s.handlers.bootstrap = () => ({ member: s.options.member, plan: null, reminders: [], signups: ['h'], news: false, notice: null, inbox: [] });
  await require(path.join(ROOT, 'utils/events.js')).refresh(true);
  await tick();
  s.handlers.event = () => { throw new Error('offline'); };
  const page = s.env.openPage('pages/signup-form/index', { id: 'h' });
  await tick();
  ok(page.data.loadFailed && !page.data.fields.length, '读不到时停在读取失败，不显示空表');
  page.onSubmit();
  await tick();
  eq(s.calls.filter((c) => c.action === 'saveAnswers' || c.action === 'signup').length, 0, '读取失败时点提交什么也不交');
  s.handlers.event = () => ({ event, readOnly: false, mine: { answers: { name: '王小明', gender: '男', idno: '11010519491231002X' }, complete: true }, live: [] });
  await page.onRetry();
  eq([page.data.loadFailed, page.data.mode, page.data.fields.find((f) => f.id === 'name').value], [false, 'edit', '王小明'], '重新加载后带着填过的内容');
  page.onUnload();
}

/** 现场互动：扫码进来；只给会员的先去加入再回来；抽奖按云端结果转，次数用完了点了有提示 */
async function interactFlow() {
  const s = session({ events: [] });
  const item = { id: 'w1', kind: 'wheel', title: '幸运大转盘', note: '', eventId: '', audience: 'member', open: true, tries: 1,
    prizes: [{ id: 'p1', name: '运动毛巾' }, { id: 'p2', name: '帽子' }] };
  let blocked = 'not_member';
  let results = [];
  s.handlers.interaction = () => ({ interaction: item, blocked: blocked, mine: { used: results.length, tries: 1, left: 1 - results.length, results: results } });
  s.handlers.draw = () => {
    results = [{ n: 1, win: true, prizeName: '帽子', code: '123456', redeemed: false, at: Date.now() }];
    return { result: { n: 1, win: true, prizeId: 'p2', prizeName: '帽子', code: '123456' }, mine: { used: 1, tries: 1, left: 0, results: results } };
  };
  const page = s.env.openPage('pages/interact/index', { scene: encodeURIComponent('w1') });
  page.onShow();
  await tick();
  eq([page.data.item.id, page.data.blocked, page.data.wheel.labels.length], ['w1', 'not_member', 8], '扫码进来按 scene 打开互动，两个奖品各配一格谢谢参与，不到 6 格整组重复');
  page.onDraw();
  eq(s.calls.filter((c) => c.action === 'draw').length, 0, '还不是会员时不抽');
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, page.data.copy.errors.not_member, '点了说明要先加入');
  page.onBlocked();
  eq(s.env.wx.__calls.filter((c) => c.api === 'switchTab').pop().args.url, '/pages/me/index', '去加入会员');
  page.onUnload();
  const me = s.env.openPage('pages/me/index');
  await require(path.join(ROOT, 'utils/store.js')).register('phone-code').then((r) => me.afterRegister(r));
  await tick();
  eq(s.env.wx.__calls.filter((c) => c.api === 'navigateTo').pop().args.url, '/pages/interact/index?id=w1', '加入后回到这个互动');
  me.onUnload();

  blocked = '';
  const again = s.env.openPage('pages/interact/index', { id: 'w1' });
  again.onShow();
  await tick();
  const timers = [];
  const realTimeout = global.setTimeout;
  global.setTimeout = (fn) => { timers.push(fn); return 0; };
  try {
    again.onDraw();
    await tick();
    eq(s.calls.filter((c) => c.action === 'draw').length, 1, '会员点了就抽');
    ok(again.data.spinning && again.data.rotation >= 360 * 6, '转盘至少转 6 圈');
    // 停下时指针（正上方）落在「帽子」那一格
    const size = 360 / again.segments.length;
    const at = ((360 - (again.data.rotation % 360)) % 360);
    eq(again.segments[Math.floor(at / size)].prizeId, 'p2', '停在抽中的奖品上');
    timers.forEach((fn) => fn());
  } finally { global.setTimeout = realTimeout; }
  const modal = s.env.wx.__calls.filter((c) => c.api === 'showModal').pop().args;
  ok(modal.title === again.data.copy.wheel.winTitle && modal.content.includes('123456') && modal.content.includes('帽子'), '转完弹出结果和领奖码');
  eq([again.data.spinning, again.data.mine.left, again.data.mine.results[0].code], [false, 0, '123456'], '记录里有领奖码，次数用完');
  again.onDraw();
  eq(s.calls.filter((c) => c.action === 'draw').length, 1, '次数用完不再抽');
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, again.data.copy.wheel.noLeft, '点了说明次数用完了');
  again.onUnload();

  // 没带 id（旧的转发卡片）：打开正在进行的那一个；没有进行中的就说没有
  s.handlers.events = () => ({ events: [], live: [{ id: 'w1', title: '幸运大转盘', kind: 'wheel', eventId: '' }] });
  const bare = s.env.openPage('pages/interact/index', {});
  bare.onShow();
  await tick();
  eq(bare.data.item && bare.data.item.id, 'w1', '没带 id 时打开正在进行的互动');
  bare.onUnload();
  s.handlers.events = () => ({ events: [], live: [] });
  require(path.join(ROOT, 'utils/events.js')).refresh(true);
  await tick();
  const none = s.env.openPage('pages/interact/index', {});
  none.onShow();
  await tick();
  eq([none.data.item, none.data.error], [null, 'none'], '没有进行中的互动时说明，不报错');
  none.onUnload();
  const list = s.env.openPage('pages/events/index');
  list.onShow();
  await tick();
  eq(list.data.live, [], '互动关掉后活动页没有入口');
  s.handlers.events = () => ({ events: [], live: [{ id: 'w1', title: '幸运大转盘', kind: 'wheel', eventId: '' }] });
  await list.onRetry();
  eq(list.data.live.map((x) => x.id), ['w1'], '打开后活动页出现入口');
  list.onLive({ currentTarget: { dataset: { id: 'w1' } } });
  eq(s.env.wx.__calls.filter((c) => c.api === 'navigateTo').pop().args.url, '/pages/interact/index?id=w1', '点入口进互动页');
  list.onUnload();
}

/**
 * 机会加起来 100% 的转盘（云端给 full）：只放奖品，四个奖品排成八格，两种颜色隔着排；
 * 保底奖刚发完、这一下没抽中时，换成带谢谢参与的转盘再停到谢谢参与上
 */
async function fullWheelFlow() {
  const s = session({ events: [] });
  const item = { id: 'w2', kind: 'wheel', title: '幸运大转盘', note: '', eventId: '', audience: 'all', open: true, tries: 2, full: true,
    prizes: [{ id: 'p1', name: '贴纸' }, { id: 'p2', name: '号码挂带' }, { id: 'p3', name: '抽绳袋' }, { id: 'p4', name: '能量胶PRO 一盒' }] };
  let results = [];
  let next = { n: 1, win: true, prizeId: 'p4', prizeName: '能量胶PRO 一盒', code: '234567' };
  s.handlers.interaction = () => ({ interaction: item, blocked: '', mine: { used: results.length, tries: 2, left: 2 - results.length, results: results } });
  s.handlers.draw = () => {
    results = results.concat([{ n: next.n, win: next.win, prizeName: next.prizeName, code: next.code, redeemed: false, at: Date.now() }]);
    return { result: next, mine: { used: results.length, tries: 2, left: 2 - results.length, results: results } };
  };
  const page = s.env.openPage('pages/interact/index', { id: 'w2' });
  page.onShow();
  await tick();
  const labels = page.data.wheel.labels;
  eq(labels.map((l) => l.text), ['贴纸', '号码挂带', '抽绳袋', '能量胶PRO 一盒', '贴纸', '号码挂带', '抽绳袋', '能量胶PRO 一盒'], '四个奖品排成八格，没有谢谢参与');
  eq(labels.map((l) => l.dark), [false, true, false, true, false, true, false, true], '两种颜色隔一格换一次');
  const stopAt = (p) => {
    const size = 360 / p.segments.length;
    return p.segments[Math.floor(((360 - (p.data.rotation % 360)) % 360) / size)];
  };
  const timers = [];
  const realTimeout = global.setTimeout;
  global.setTimeout = (fn) => { timers.push(fn); return 0; };
  try {
    page.onDraw();
    await tick();
    eq(stopAt(page).prizeId, 'p4', '停在抽中的能量胶上');
    timers.splice(0).forEach((fn) => fn());
    next = { n: 2, win: false, prizeId: '', prizeName: '', code: '' };
    page.onDraw();
    await tick();
    eq([page.data.wheel.labels.length, page.data.wheel.labels.filter((l) => l.thanks).length], [8, 4], '保底奖刚发完：换成每个奖品配一格谢谢参与的转盘');
    eq(stopAt(page).thanks, true, '停在谢谢参与上');
    timers.splice(0).forEach((fn) => fn());
  } finally { global.setTimeout = realTimeout; }
  eq(s.env.wx.__calls.filter((c) => c.api === 'showModal').pop().args.title, page.data.copy.wheel.loseTitle, '转完弹出没抽中');
  page.onUnload();
  const interact = require(path.join(ROOT, 'utils/interact.js'));
  const odd = interact.segments([1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: 'p' + n, name: 'n' + n })), '谢谢参与', true);
  eq(odd.length, 14, '七个奖品时重复成十四格，首尾颜色不撞');
}

/** 手机端后台：按模块拼报名表、建大转盘、核销领奖码，交给云端的数据对不对 */
async function adminToolsFlow() {
  const admin = { nickname: '运营', points: 0, memberNo: '100001', admin: true };
  const s = session({ member: admin, events: [record('a', { form: FORM }), record('b')] });
  s.handlers.adminEvents = () => ({ events: s.options.events, newsWaiting: 0 });
  s.handlers.adminSaveEvent = (data) => ({ event: Object.assign({ id: 'new' }, data.event) });
  const editor = s.env.openPage('pages/admin-event/index', {});
  await tick();
  eq(editor.data.copyNames, ['活动 a'], '别的活动的报名表可以沿用');
  const add = (key) => editor.onFieldAdd({ currentTarget: { dataset: { key: key } } });
  add('name'); add('gender'); add('single'); add('idno');
  eq(editor.data.form.fields.map((f) => [f.kind, f.label]), [['text', '姓名'], ['single', '性别'], ['single', ''], ['idno', '证件号码']], '按模块加项，预先填好标题');
  ok(editor.data.hasIdno, '有证件号码时提醒是敏感信息');
  editor.onInput({ currentTarget: { dataset: { field: 'title' } }, detail: { value: '新活动' } });
  editor.onTime({ currentTarget: { dataset: { field: 'date', part: 'date' } }, detail: { value: '2030-01-01' } });
  editor.onSave();
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, '活动时间要选到几点几分', '活动时间只选了日期不保存（会按 0 点存）');
  editor.onTime({ currentTarget: { dataset: { field: 'date', part: 'time' } }, detail: { value: '08:00' } });
  editor.onSave();
  eq(s.calls.filter((c) => c.action === 'adminSaveEvent').length, 0, '单选题没写标题和选项时不保存');
  editor.onFieldInput({ currentTarget: { dataset: { index: 2, field: 'label' } }, detail: { value: '参加过几次' } });
  editor.onFieldInput({ currentTarget: { dataset: { index: 2, field: 'optionsText' } }, detail: { value: '第一次\n 两到三次 \n\n更多' } });
  editor.onFieldMove({ currentTarget: { dataset: { index: 3, to: 'up' } } });
  editor.onFieldRequired({ currentTarget: { dataset: { index: 0 } } });
  editor.onFieldInput({ currentTarget: { dataset: { index: 0, field: 'hint' } }, detail: { value: ' 和证件上的一致 ' } });
  editor.onSave();
  await tick();
  const saved = s.calls.filter((c) => c.action === 'adminSaveEvent').pop().event.form;
  eq(saved.map((f) => f.hint), ['和证件上的一致', undefined, undefined, undefined], '填写说明交上去，没写的不带');
  eq(saved.map((f) => [f.kind, f.label, f.required, f.options]), [
    ['text', '姓名', false, undefined], ['single', '性别', true, ['男', '女']], ['idno', '证件号码', true, undefined], ['single', '参加过几次', true, ['第一次', '两到三次', '更多']]
  ], '报名表按调好的顺序和必填交上去，选项一行一个');
  ok(saved.every((f) => /^[a-zA-Z0-9_-]{1,24}$/.test(f.id)), '每项有 id');
  editor.onUnload();

  const copy = s.env.openPage('pages/admin-event/index', {});
  await tick();
  copy.onFieldCopy({ detail: { value: 0 } });
  eq(copy.data.form.fields.map((f) => f.label), FORM.map((f) => f.label), '沿用别的活动的报名表');
  ok(copy.data.form.fields.every((f) => FORM.every((g) => g.id !== f.id)), '沿用过来的每项换了新 id');
  copy.onUnload();

  s.handlers.adminSaveInteraction = (data) => ({ interaction: Object.assign({ id: 'w1', status: 'off', version: 1 }, data.interaction) });
  s.handlers.adminInteractions = () => ({ interactions: [] });
  const ix = s.env.openPage('pages/admin-interact/index', {});
  await tick();
  eq(ix.data.form.audience, 'member', '新建的互动默认只给会员');
  const set = (field, value) => ix.onInput({ currentTarget: { dataset: { field: field } }, detail: { value: value } });
  const prize = (i, field, value) => ix.onPrizeInput({ currentTarget: { dataset: { index: i, field: field } }, detail: { value: value } });
  set('title', '幸运大转盘');
  prize(0, 'name', '毛巾'); prize(0, 'total', '10'); prize(0, 'chance', '60');
  ix.onPrizeAdd();
  prize(1, 'name', '帽子'); prize(1, 'total', '5'); prize(1, 'chance', '50');
  ix.onSave();
  eq(s.calls.filter((c) => c.action === 'adminSaveInteraction').length, 0, '机会加起来超过 100% 不保存');
  prize(1, 'chance', '12.5');
  ok(ix.data.chanceText.includes('72.5') && ix.data.chanceText.includes('27.5'), '实时算出合计和谢谢参与的机会');
  prize(1, 'chance', '40');
  ok(ix.data.chanceText.includes('只放奖品') && ix.data.chanceText.includes('改发毛巾'), '正好 100% 时说转盘上只放奖品、发完的改发机会最大的那个');
  prize(1, 'chance', '12.5');
  ix.onSave();
  await tick();
  const x = s.calls.filter((c) => c.action === 'adminSaveInteraction').pop().interaction;
  eq([x.kind, x.title, x.tries, x.prizes.map((p) => [p.name, p.total, p.chance])], ['wheel', '幸运大转盘', 1, [['毛巾', 10, 60], ['帽子', 5, 12.5]]], '数字转好交上去');
  ix.onUnload();

  let redeemed = false;
  s.handlers.adminDraws = () => ({ interaction: { id: 'w1', title: '幸运大转盘' }, draws: 9, wins: [
    { id: 'd1', prizeName: '帽子', code: '123456', redeemed: redeemed, at: Date.now(), memberNo: '100002', nickname: '小王', phone: '13800001234' },
    { id: 'd2', prizeName: '毛巾', code: '654321', redeemed: false, at: Date.now(), memberNo: '', nickname: '', phone: '' }
  ] });
  s.handlers.adminRedeem = (data) => { redeemed = data.redeemed; return { id: data.id, redeemed: redeemed, already: false }; };
  const dw = s.env.openPage('pages/admin-draws/index', { id: 'w1' });
  await tick();
  ok(dw.data.countText.includes('9') && dw.data.shown.length === 2, '中奖名单和抽奖次数');
  dw.onQuery({ detail: { value: '1234' } });
  eq(dw.data.shown.map((x) => x.code), ['123456'], '按领奖码筛');
  eq(dw.data.list[1].who, dw.data.copy.notMember, '不是会员的写明');
  const realModal = s.env.wx.showModal;
  s.env.wx.showModal = (o) => o.success({ confirm: true });
  try {
    dw.onRedeem({ currentTarget: { dataset: { id: 'd1' } } });
    await tick();
  } finally { s.env.wx.showModal = realModal; }
  eq(s.calls.filter((c) => c.action === 'adminRedeem').pop(), { action: 'adminRedeem', id: 'd1', redeemed: true }, '确认后核销');
  eq(dw.data.list[0].redeemed, true, '核销后重读，显示已领取');
  // 名单没列全：输入完整的领奖码，到云端按码查
  s.handlers.adminDraws = (data) => (data.code
    ? { interaction: { id: 'w1', title: '幸运大转盘', redeemed: 1 }, draws: 3000, winsTotal: 2500, partial: false, code: data.code,
      wins: [{ id: 'd9', prizeName: '毛巾', code: data.code, redeemed: false, at: Date.now(), memberNo: '', nickname: '', phone: '' }] }
    : { interaction: { id: 'w1', title: '幸运大转盘', redeemed: 1 }, draws: 3000, winsTotal: 2500, partial: true,
      wins: [{ id: 'd1', prizeName: '帽子', code: '123456', redeemed: true, at: Date.now(), memberNo: '', nickname: '', phone: '' }] });
  await dw.load();
  ok(dw.data.partialText.includes('1') && dw.data.countText.includes('2500'), '没列全时说明，人数按云端的总数写');
  dw.onQuery({ detail: { value: '777777' } });
  await tick();
  eq(s.calls.filter((c) => c.action === 'adminDraws').pop().code, '777777', '名单里没有就到云端按码查');
  eq(dw.data.shown.map((x) => x.code), ['777777'], '查到的显示出来，可以核销');
  dw.onUnload();
}

/** 我的礼品：菜单上写几份待领，消息弹窗上「去看看」去礼品页，领取后显示码、可以复制，领完了有提示 */
async function giftsFlow() {
  const day = 24 * HOUR;
  const s = session({ member: { nickname: '会员', points: 500, memberNo: '100001' } });
  s.handlers.bootstrap = () => ({ member: s.options.member, plan: null, reminders: [], signups: [], news: false, notice: null, gifts: 1,
    inbox: [{ id: 'm1', title: '你有一份礼品', content: '换购券已经放进「我的礼品」', link: 'gifts' }] });
  // 启动时的那一次同步取到这条消息（云函数替身按调用时的 handlers 应答）。弹窗上替用户点「去看看」
  const modals = [];
  s.env.wx.showModal = (m) => { modals.push(m); m.success({ confirm: true, cancel: false }); };
  await tick(); await tick();
  eq(modals.length, 1, '弹一次');
  const modal = modals[0];
  eq([modal.title, modal.showCancel, modal.confirmText, modal.cancelText], ['你有一份礼品', true, '去看看', '知道了'], '带去处的消息多一个「去看看」');
  eq(s.env.wx.__calls.filter((c) => c.api === 'navigateTo').pop().args.url, '/pages/gifts/index', '点「去看看」去我的礼品');
  ok(s.calls.some((c) => c.action === 'readInbox'), '看过的消息告诉云端');
  delete s.env.wx.showModal;
  s.env.wx.showModal = (m) => { s.env.wx.__calls.push({ api: 'showModal', args: m }); if (m.success) m.success({}); };

  const me = s.env.openPage('pages/me/index');
  await tick();
  eq([me.data.menu[0].icon, me.data.menu[0].text, me.data.menu[0].badge], ['ticket', '我的礼品', '1 份待领取'], '菜单最上面是我的礼品，写着几份待领');

  const now = Date.now();
  s.handlers.gifts = () => ({ gifts: [
    { id: 'g1', title: '换购券', note: '下单时把兑换码发给客服', endAt: now + 3 * day, claimed: false, code: '', claimedAt: null, expired: false },
    { id: 'g2', title: '老券', note: '已领的', endAt: null, claimed: true, code: 'OLD-1', claimedAt: now - day, expired: false },
    { id: 'g3', title: '过期券', note: '没领的', endAt: now - day, claimed: false, code: '', claimedAt: null, expired: true }
  ] });
  const page = s.env.openPage('pages/gifts/index');
  await tick();
  eq(page.data.gifts.map((g) => [g.id, g.claimed, g.expired, !!g.meta]), [['g1', false, false, true], ['g2', true, false, true], ['g3', false, true, true]], '三种状态都列出来，最下面一行写截止、领取时间或已过期');
  eq(page.data.waiting, '1', '头部写一份待领');
  let html = s.env.renderHtml();
  ok(html.includes('OLD-1') && html.includes('领取') && html.includes('已过领取时间'), '领了的显示码，没领的有领取按钮，过期的写已过领取时间');
  ok(!/\[[^\]]*\]/.test(page.data.gifts.map((g) => g.meta).join('')), '没有露出方括号占位');

  s.handlers.claimGift = () => { const e = new Error('no_codes'); e.business = 'no_codes'; throw e; };
  page.onClaim({ currentTarget: { dataset: { id: 'g1' } } });
  await tick();
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, '这份礼品暂时领完了，请稍后再来', '领完了有提示');
  ok(!page.data.gifts[0].claiming && !page.data.gifts[0].claimed, '按钮恢复，可以再点');
  s.handlers.claimGift = (d) => ({ gift: { id: d.id, title: '换购券', note: '下单时把兑换码发给客服', endAt: now + 3 * day, claimed: true, code: 'SX-001', claimedAt: now, expired: false } });
  page.onClaim({ currentTarget: { dataset: { id: 'g1' } } });
  await tick();
  eq([page.data.gifts[0].code, page.data.waiting], ['SX-001', '0'], '领到了：显示码，待领变成 0');
  ok(s.env.wx.__calls.some((c) => c.api === 'vibrateShort'), '领到时轻震一下');
  eq(me.data.menu[0].badge, '', '「我的」菜单上的待领也没了');
  page.onCopy({ currentTarget: { dataset: { code: 'SX-001' } } });
  eq(s.env.wx.__calls.filter((c) => c.api === 'setClipboardData').pop().args.data, 'SX-001', '复制兑换码');
  page.onUnload();

  s.handlers.gifts = () => { throw new Error('offline'); };
  const failed = s.env.openPage('pages/gifts/index');
  await tick();
  html = s.env.renderHtml();
  ok(failed.data.loadError && html.includes('暂时没能加载') && !html.includes('还没有礼品'), '读不到时显示重试，不说没有礼品');
  failed.onUnload();
  me.onUnload();
}

/** 有新活动通知我：加入后会员页上点一下就订上；报名、抽奖时顺带订上，同不同意都照常报名、抽奖 */
async function newsAlongFlow() {
  const subs = (s) => s.env.wx.__calls.filter((c) => c.api === 'requestSubscribeMessage').length;
  const reject = (s) => { s.env.wx.requestSubscribeMessage = (o) => { s.env.wx.__calls.push({ api: 'requestSubscribeMessage', args: o }); o.success({ tmpl: 'reject' }); }; };

  // 加入会员后：会员卡下面出现「有新活动时通知你」，点一下弹订阅窗，订上后收起；「以后再说」也收起
  const s = session({ member: null });
  s.handlers.subscribeNews = () => ({ news: true });
  await tick();
  const me = s.env.openPage('pages/me/index');
  await tick();
  ok(!me.data.newsAsk, '还没加入时没有这一块');
  me.onPhone({ detail: { code: 'phone-code' } });
  await tick(); await tick();
  ok(me.data.registered && me.data.newsAsk, '加入后出现「有新活动时通知你」');
  const html = s.env.renderHtml();
  ok(html.includes('有新活动时通知你') && html.includes('总是保持以上选择') && html.includes('以后再说'), '写着勾上「总是保持以上选择」以后会自动续上');
  me.onNewsLater();
  ok(!me.data.newsAsk, '「以后再说」收起来');
  me.setData({ newsAsk: true });
  const before = subs(s);
  await me.onNewsAsk();
  await tick();
  eq(subs(s) - before, 1, '点一下弹订阅窗');
  ok(s.calls.some((c) => c.action === 'subscribeNews') && !me.data.newsAsk, '订上了，这一块收起来');
  eq(s.env.wx.__calls.filter((c) => c.api === 'showToast').pop().args.title, '已订阅，有新活动时通知你', '订上了说一句');
  me.onUnload();

  // 已经订阅着的：加入后不出这一块
  const s2 = session({ member: null });
  s2.handlers.bootstrap = () => ({ member: null, plan: null, reminders: [], signups: [], news: true, notice: null, inbox: [] });
  await tick();
  const me2 = s2.env.openPage('pages/me/index');
  me2.onPhone({ detail: { code: 'phone-code' } });
  await tick(); await tick();
  ok(me2.data.registered && !me2.data.newsAsk, '已经订阅着的不再问');
  me2.onUnload();

  // 报名时同意了订阅：报名记着模板（取消时通知），同时订上新活动通知；拒绝了也照常报名
  const event = record('na1');
  const s3 = session({ member: { nickname: '会员', points: 500, memberNo: '100001' }, events: [event] });
  s3.handlers.subscribeNews = () => ({ news: true });
  await tick();
  const detail = s3.env.openPage('pages/event-detail/index', { id: 'na1' });
  await tick();
  detail.onSignup();
  await tick(); await tick();
  eq([s3.calls.filter((c) => c.action === 'signup').pop().templateId, s3.calls.filter((c) => c.action === 'subscribeNews').length], ['tmpl', 1], '报名时同意一次：报名和新活动通知都订上');
  detail.onUnload();
  const s4 = session({ member: { nickname: '会员', points: 500, memberNo: '100001' }, events: [record('na2')] });
  reject(s4);
  await tick();
  const detail4 = s4.env.openPage('pages/event-detail/index', { id: 'na2' });
  await tick();
  detail4.onSignup();
  await tick(); await tick();
  eq([s4.calls.filter((c) => c.action === 'signup').length, s4.calls.filter((c) => c.action === 'subscribeNews').length], [1, 0], '拒绝订阅也照常报名，不登记新活动通知');
  detail4.onUnload();

  // 抽奖：没订阅时先弹订阅窗再抽；拒绝了也照常抽；已经订阅着的不再弹
  const wheel = (s5) => {
    const item = { id: 'w9', kind: 'wheel', title: '大转盘', note: '', eventId: '', audience: 'all', open: true, tries: 3, prizes: [{ id: 'p1', name: '毛巾' }] };
    s5.handlers.interaction = () => ({ interaction: item, blocked: '', mine: { used: 0, tries: 3, left: 3, results: [] } });
    s5.handlers.draw = () => ({ result: { n: 1, win: false }, mine: { used: 1, tries: 3, left: 2, results: [] } });
  };
  const s5 = session({ member: { nickname: '会员', points: 500, memberNo: '100001' } });
  wheel(s5);
  reject(s5);
  await tick();
  const page = s5.env.openPage('pages/interact/index', { id: 'w9' });
  page.onShow();
  await tick();
  const realTimeout = global.setTimeout;
  global.setTimeout = () => 0;
  try {
    page.onDraw();
    await tick();
    const order = s5.env.wx.__calls.map((c) => c.api).filter((x) => x === 'requestSubscribeMessage');
    eq([order.length, s5.calls.filter((c) => c.action === 'draw').length, s5.calls.filter((c) => c.action === 'subscribeNews').length], [1, 1, 0], '没订阅时先问一次；拒绝了照常抽，不登记');
  } finally { global.setTimeout = realTimeout; }
  page.onUnload();
  const s6 = session({ member: { nickname: '会员', points: 500, memberNo: '100001' } });
  wheel(s6);
  s6.handlers.bootstrap = () => ({ member: s6.options.member, plan: null, reminders: [], signups: [], news: true, notice: null, inbox: [] });
  await tick();
  const page6 = s6.env.openPage('pages/interact/index', { id: 'w9' });
  page6.onShow();
  await tick();
  global.setTimeout = () => 0;
  try {
    page6.onDraw();
    await tick();
    eq([subs(s6), s6.calls.filter((c) => c.action === 'draw').length], [0, 1], '已经订阅着的直接抽，不弹订阅窗');
  } finally { global.setTimeout = realTimeout; }
  page6.onUnload();
}

/** 后台「文字和图片」改过的：先用本机缓存，同步到云端的改动后首页、产品页当场换上；原文对不上的改动不用 */
async function contentOverridesFlow() {
  const home = require(path.join(ROOT, '../reference/content/home.json'));
  const products = require(path.join(ROOT, '../reference/content/products.json'));
  const PACK = 'assets/product/energy-gel-grape-v2.png';
  let content = {
    version: 3,
    texts: [
      { key: 'home.hero.headline.0', text: '云端的字', base: home.hero.headline[0] },
      { key: 'products.energyGel.tag', text: '云端的标签', base: products.energyGel.tag }
    ],
    images: []
  };
  let release;
  // 同步先挂着：首页在同步完成前就显示出来
  const bootstrap = () => new Promise((r) => { release = () => r({ member: null, plan: null, reminders: [], signups: [], news: false, notice: null, inbox: [], content: content }); });
  const s = session({
    handlers: { bootstrap: bootstrap },
    storage: { sx_content: {
      texts: [
        { key: 'home.hero.headline.0', text: '缓存里的字', base: home.hero.headline[0] },
        { key: 'home.hero.headline.1', text: '旧原文上的改动', base: '发版前的原文' }
      ],
      images: [{ path: PACK, file: 'assets/custom/abc.png' }, { path: 'assets/product/x.png', file: '../../evil.png' }]
    } }
  });
  const page = s.env.openPage('pages/home/index');
  eq(page.data.hero.headline, ['缓存里的字', home.hero.headline[1]], '先用本机缓存里的改动；原文后来改了的那条不用');
  ok(page.data.picks.some((x) => /\/assets\/custom\/abc\.png$/.test(x.image)), '换过的图用新图的路径，前缀不变');
  ok(s.env.renderHtml().includes('缓存里的字'), '页面上显示改过的字');
  ok(!JSON.stringify(page.data).includes('evil'), '不在 assets/custom/ 下的路径不认');

  await tick();
  release();
  await tick();
  eq(page.data.hero.headline[0], '云端的字', '同步到了：首页当场换上');
  ok(page.data.picks.every((x) => x.image.indexOf('/assets/custom/') < 0 && /\/assets\/product\//.test(x.image)), '云端已经恢复原图：换回原图');
  eq(page.data.stats.map((x) => x.shown), home.stats.map((x) => x.value), '重摆后三个数字直接显示数完的值');
  eq(s.env.wx.getStorageSync('sx_content').texts.length, 2, '云端的改动存进本机，下次打开先用');
  page.onUnload();

  const product = s.env.openPage('pages/product/index', { id: 'energy-gel' });
  eq(product.data.p.tag, '云端的标签', '之后打开的页面直接是改过的字');
  content = { version: 4, texts: [], images: [{ path: PACK, file: 'assets/custom/def.jpg' }] };
  s.handlers.bootstrap = () => ({ member: null, plan: null, reminders: [], signups: [], news: false, notice: null, inbox: [], content: content });
  product.onFlavor({ currentTarget: { dataset: { key: product.data.p.flavors[1].key } } });
  const flavor = product.data.flavor;
  await require(path.join(ROOT, 'utils/store.js')).sync();
  eq(product.data.p.tag, products.energyGel.tag, '后台恢复原文：产品页当场换回原文');
  eq(product.data.flavor, flavor, '重摆时选中的口味不变');
  ok(JSON.stringify(product.data.packs).indexOf('assets/custom/def.jpg') >= 0, '产品页的包装图换成新图');

  // 云函数还是旧版、没带 content：什么也不动
  s.handlers.bootstrap = () => ({ member: null, plan: null, reminders: [], signups: [], news: false, notice: null, inbox: [] });
  await require(path.join(ROOT, 'utils/store.js')).sync();
  eq(s.env.wx.getStorageSync('sx_content').images, [{ path: PACK, file: 'assets/custom/def.jpg' }], '没带 content 时本机的改动留着');
  product.onUnload();
}

/**
 * 后台改的字和图在页面、组件加载之后才到（第一次打开小程序时常见）：
 * 已经开着的底部导航页、已经摆出来的组件当场换上，之后打开的页面直接是新的，和「本机早就缓存了改动」时摆出来的一模一样。
 * 页面和组件的 JS 只执行一次（keepModules），模块加载时抄成常量的字会在这里露出来。
 * 每一句都改（原文后面加个 ※），每一张图都换。
 */
async function contentEverywhereFlow() {
  const catalog = require(path.join(ROOT, '../cloudfunctions/api/content-catalog.json'));
  const content = {
    version: 1,
    texts: catalog.texts.map((t) => ({ key: t.key, text: t.text + '※', base: t.text })),
    images: catalog.images.map((img, i) => ({ path: img.path, file: 'assets/custom/c' + i + '.' + img.type }))
  };
  const event = record('c', { form: FORM, image: 'assets/photos/web/mountain-ridge.jpg' });
  const TABS = ['pages/home/index', 'pages/fuel/index', 'pages/events/index', 'pages/me/index'];
  const ALL_PAGES = TABS.map((r) => [r]).concat([
    ['pages/product/index', { id: 'energy-gel' }], ['pages/product/index', { id: 'energy-gel-pro' }],
    ['pages/event-detail/index', { id: 'c' }], ['pages/signup-form/index', { id: 'c' }],
    ['pages/points/index', null, true], ['pages/gifts/index', null, true], ['pages/interact/index', { scene: 'w1' }], ['pages/doc/index', { type: 'privacy' }]
  ]);
  const COMPONENTS = [
    ['components/product-compare/index', { current: 'energy-gel' }], ['components/dual-carb/index', { short: true }],
    ['components/shop-entry/index', {}], ['components/member-cta/index', {}], ['custom-tab-bar/index', {}]
  ];
  const label = (r) => r[0] + (r[1] ? ' ' + JSON.stringify(r[1]) : '');
  // 首页的三个数字进入视口后从 0 数上去，重摆时直接显示数完的值：比较前统一成数完的样子
  const settle = (page) => { if (page.route === 'pages/home/index') page.setData({ stats: page.data.stats.map((x) => Object.assign({}, x, { shown: x.value })) }); };
  // 样式随打开过的页面累加，只比 body
  const body = (env) => env.renderHtml().split('<body>')[1];
  const firstDiff = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };

  function scenario(late, member) {
    let release = null;
    // 会员报了这场活动：详情页显示「已报名」和报名表卡片
    const boot = () => ({ member: member, plan: null, reminders: [], signups: member ? ['c'] : [], news: false, notice: null, inbox: [], content: content });
    const s = session({
      keepModules: true,
      member: member,
      events: [event],
      past: [{ name: '往期赛事', year: '2025', image: '', home: true }],
      // 两种情况下手机上都已经存着自己的报名（老会员），只有后台改的字和图是早到还是晚到的区别
      storage: Object.assign(member ? { sx_signups: ['c'] } : {}, late ? {} : { sx_content: { texts: content.texts, images: content.images } }),
      handlers: {
        // 第一次同步挂着，放行以后（同步期间有写入时会重取）直接返回
        bootstrap: late ? () => (release === true ? boot() : new Promise((r) => { release = () => { release = true; r(boot()); }; })) : boot,
        event: () => ({ event: event, readOnly: false, mine: null, live: [{ id: 'w1', title: '幸运大转盘', kind: 'wheel', eventId: 'c' }] }),
        interaction: () => ({ interaction: { id: 'w1', kind: 'wheel', title: '幸运大转盘', note: '', eventId: '', audience: 'all', open: true, tries: 1, prizes: [{ id: 'p1', name: '帽子' }] },
          blocked: '', mine: { used: 0, tries: 1, left: 1, results: [] } }),
        gifts: () => ({ gifts: [] })
      }
    });
    return { s: s, release: () => typeof release === 'function' && release() };
  }

  async function render(env, route, query) {
    const page = env.openPage(route, query);
    await tick();
    settle(page);
    return { page: page, html: body(env) };
  }

  for (const member of [null, { nickname: '会员', points: 500, memberNo: '100001', createdAt: Date.now() }]) {
    const who = member ? '会员' : '没加入的人';
    // 积分、礼品页只给会员看（没加入的人一进来就被带去加入页）
    const PAGES = ALL_PAGES.filter((r) => member || !r[2]);
    // 本机早就缓存了改动：这是该有的样子
    const cached = scenario(false, member);
    await tick();
    const want = {};
    for (const r of PAGES) {
      const { page, html } = await render(cached.s.env, r[0], r[1]);
      want[label(r)] = html;
      if (page.onUnload) page.onUnload();
    }
    const wantComp = COMPONENTS.map((c) => JSON.stringify(cached.s.env.component(c[0], c[1]).data));

    // 改动在页面、组件加载之后才到：所有页面都先开着（扫码、点转发卡片直接进来的页面，同步完成前就在屏幕上），
    // 改动到了以后不切页面、不重新 onShow，直接看它们现在摆的样子
    const late = scenario(true, member);
    const open = [];
    for (const r of PAGES) open.push((await render(late.s.env, r[0], r[1])).page);
    const comps = COMPONENTS.map((c) => late.s.env.component(c[0], c[1]));
    await tick();
    late.release();
    await tick();
    for (let k = 0; k < PAGES.length; k++) {
      const r = PAGES[k];
      const page = open[k];
      Object.assign(late.s.env, { page: page, pages: [page], tabBar: page.__tabBar });
      settle(page);
      const html = body(late.s.env);
      const i = firstDiff(html, want[label(r)]);
      ok(html === want[label(r)], who + '：开着的 ' + label(r) + ' 没换上加载后才到的改动\n  该是：' + want[label(r)].slice(Math.max(0, i - 80), i + 80) + '\n  实际：' + html.slice(Math.max(0, i - 80), i + 80));
    }
    // 之后再打开的页面（非底部导航页每次进来是新的实例）也是新的
    for (const r of PAGES) {
      if (TABS.indexOf(r[0]) >= 0) continue;
      const got = await render(late.s.env, r[0], r[1]);
      ok(got.html === want[label(r)], who + '：之后打开的 ' + label(r) + ' 是新的');
      if (got.page.onUnload) got.page.onUnload();
    }
    COMPONENTS.forEach((c, i) => {
      eq(JSON.stringify(comps[i].data), wantComp[i], who + '：已经摆出来的 ' + c[0] + ' 当场换上');
      eq(JSON.stringify(late.s.env.component(c[0], c[1]).data), wantComp[i], who + '：之后新摆的 ' + c[0] + ' 也是新的');
    });
    open.forEach((page) => { if (page.onUnload) page.onUnload(); });
  }
}

/** 代码拿 content 里的字去对照的地方：后台改了显示的字，对照照样对得上 */
async function contentLookups() {
  const member = require(path.join(ROOT, '../reference/content/member.json'));
  const s = session({
    keepModules: true,
    member: { nickname: '会员', points: 500, memberNo: '100001', createdAt: Date.now() },
    storage: { sx_content: { texts: [
      { key: 'member.join.perks.0.title', text: '会员优先报名', base: member.join.perks[0].title },
      { key: 'member.me.perks.1', text: '免费试用装', base: member.me.perks[1] }
    ], images: [] } }
  });
  await tick();
  const me = s.env.openPage('pages/me/index');
  eq(me.data.perks.map((p) => p.title), ['优先报名', '免费试用装', '积分', '抽奖'], '会员页的权益名称用改过的字');
  eq(me.data.perks.map((p) => p.icon), member.join.perks.map((p) => p.icon), '只改了一边的名称，图标照样对得上');
  me.onUnload();
  // 首页的双碳脚注去掉「食用…」那一句，和设计稿首页一致
  const short = s.env.component('components/dual-carb/index', { short: true }).data.shortFootnote;
  ok(short.indexOf('食用') < 0 && short.indexOf('曲线为示意。数据参考自') > 0, '首页的双碳脚注不含「食用」那一句');
  // 转盘正在转的时候改动到了：只换「谢谢参与」那几格的字，格子和转到的角度不动
  const interactJson = require(path.join(ROOT, '../reference/content/interact.json'));
  s.handlers.interaction = () => ({ interaction: { id: 'w1', kind: 'wheel', title: '幸运大转盘', note: '', eventId: '', audience: 'all', open: true, tries: 2, prizes: [{ id: 'p1', name: '帽子' }] },
    blocked: '', mine: { used: 0, tries: 2, left: 2, results: [] } });
  s.handlers.draw = () => ({ result: { n: 1, win: false }, mine: { used: 1, tries: 2, left: 1, results: [{ n: 1, win: false, at: Date.now() }] } });
  const wheel = s.env.openPage('pages/interact/index', { id: 'w1' });
  await tick();
  wheel.onDraw();
  await tick();
  const spun = { rotation: wheel.data.rotation, keys: wheel.data.wheel.labels.map((l) => l.key), background: wheel.data.wheel.background };
  ok(wheel.data.spinning && spun.rotation !== 0, '转盘在转');
  require(path.join(ROOT, 'utils/overrides.js')).update({ texts: [{ key: 'interact.wheel.thanks', text: '下次好运', base: interactJson.wheel.thanks }], images: [] });
  eq([wheel.data.rotation, wheel.data.wheel.labels.map((l) => l.key), wheel.data.wheel.background, wheel.data.spinning], [spun.rotation, spun.keys, spun.background, true], '转着的时候换字，格子和角度不动');
  ok(wheel.data.wheel.labels.filter((l) => l.thanks).every((l) => l.text === '下次好运') && wheel.data.wheel.labels.some((l) => l.thanks), '「谢谢参与」那几格换成改过的字');
  wheel.onUnload();

  const catalog = require(path.join(ROOT, '../cloudfunctions/api/content-catalog.json'));
  ok(!catalog.texts.some((t) => t.key === 'member.join.agreement'), '协议那句话（书名号里的字是代码认的）不在后台改');
  ok(!catalog.texts.some((t) => /(^|\.)_/.test(t.key) || t.key === 'home.dualCarb.note'), '写给开发看的说明不在后台改');
}

/**
 * 产品目录（utils/catalog.js）：加一款产品只改 content。
 * 还没上线的（lineup 里 detail 为 false）打不开、首页产品线上不带箭头；改成 true 以后能点开，详情页按 sections 里的模块拼出来。
 * 两款能量胶的分区顺序和重构前一样。
 */
async function productCatalogFlow() {
  const s = session();
  await tick();
  const products = require(path.join(ROOT, 'content/products.js'));
  const catalog = require(path.join(ROOT, 'utils/catalog.js'));
  const { go } = require(path.join(ROOT, 'utils/page.js'));
  const navs = () => s.env.wx.__calls.filter((c) => c.api === 'navigateTo').map((c) => c.args.url);
  const lineupOf = (page) => page.data.stages.reduce((all, st) => all.concat(st.products), []);
  const GELS = ['energy-gel', 'energy-gel-pro'];
  const PICKS = ['energy-gel', 'energy-gel-pro', 'booster-gel', 'hydration-mix'];
  const OPEN = ['booster-gel', 'energy-gel', 'energy-gel-pro', 'hydration-mix'];

  eq(catalog.all().filter((p) => catalog.hasDetail(p.id)).map((p) => p.id), OPEN, '现在能点开的是焕能凝胶、两款能量胶和电解质冲饮粉');
  let home = s.env.openPage('pages/home/index');
  await tick();
  eq(home.data.picks.map((p) => p.id), PICKS, '首屏下面的入口卡是能点开的四款，按 pick 的数字排，两款能量胶在前');
  eq(lineupOf(home).filter((p) => p.detail).map((p) => p.id), OPEN, '产品线上只有能点开的带箭头');
  if (home.onUnload) home.onUnload();
  // 还没上线的：CLEAR SHOT、REVITAL DRINK 在产品线上但 detail 是 false
  let page;
  for (const id of ['clear-shot', 'revital-drink']) {
    const before = navs().length;
    go(id);
    eq(navs().length, before, '还没上线的产品：go 不跳 ' + id);
    page = s.env.openPage('pages/product/index', { id });
    eq(page.data.id, 'energy-gel', '旧链接打开还没上线的产品：显示能量胶BASIC ' + id);
    page.onUnload();
  }

  // 两款能量胶：分区的进场顺序（对应 id="rv-<key>"）和改成按模块拼之前写死的一样，速选对比照旧
  page = s.env.openPage('pages/product/index', { id: 'energy-gel' });
  eq(page.data.reveal, ['facts', 'keyPoints', 'sources', 'dualCarb', 'density', 'caffeine', 'electrolytes', 'clean', 'scenes', 'howTo', 'nutrition', 'compare'], '能量胶BASIC 的分区顺序不变');
  ok(page.data.packs && page.data.packs.length === 1 && page.data.compare, '能量胶BASIC：两支包装的首屏、有速选对比');
  page.onUnload();
  page = s.env.openPage('pages/product/index', { id: 'energy-gel-pro' });
  eq(page.data.reveal, ['facts', 'keyPoints', 'hbcd', 'release', 'taste', 'lean', 'ingredients', 'scenes', 'guide', 'qa', 'nutrition', 'compare'], '能量胶PRO 的分区顺序不变');
  eq([page.data.packs, page.data.usage.map((x) => x.type)], [null, ['steps', 'qa']], '能量胶PRO：一支包装的首屏，食用指南和 Q&A 用通用模块');
  page.onUnload();

  // 焕能凝胶：只用通用模块拼
  go('booster-gel');
  eq(navs().pop(), '/pages/product/index?id=booster-gel', '焕能凝胶：go 能跳过去');
  page = s.env.openPage('pages/product/index', { id: 'booster-gel' });
  eq([page.data.id, page.data.packs, page.data.compare], ['booster-gel', null, false], '焕能凝胶：一支包装的首屏，不在速选对比里');
  eq([page.data.body.map((x) => x.type), page.data.usage.map((x) => x.type)], [['grid', 'grid', 'grid', 'grid'], ['steps']], '焕能凝胶：POINT.01 到 04 用四格，食用方法用 steps');
  eq(page.data.reveal, ['facts', 'keyPoints', 'slow', 'energyUp', 'easy', 'formula', 'scenes', 'usage', 'nutrition'], '焕能凝胶：进场顺序跟着 sections 走');
  let html = s.env.renderHtml().split('<body>')[1]; // 只看 body：样式表里也有这些类名
  ok(page.data.reveal.every((key) => html.indexOf('id="rv-' + key + '"') >= 0), '焕能凝胶：每个分区都摆出来了');
  ok(html.indexOf('id="rv-compare"') < 0 && html.indexOf('product-scenes__link') < 0, '焕能凝胶：没有速选对比，场景推荐不带补给计算的按钮');
  ok(html.indexOf('product-scenes__body') < 0, '焕能凝胶：使用建议只有一句的，不摆空的说明');
  ok(!/\[[^\]]*\]/.test(html.replace(/<[^>]*>/g, '')), '焕能凝胶：页面上没有方括号占位');
  page.onUnload();

  // 电解质冲饮粉：同样只用通用模块拼，首屏是一支条状包装
  go('hydration-mix');
  eq(navs().pop(), '/pages/product/index?id=hydration-mix', '电解质冲饮粉：go 能跳过去');
  page = s.env.openPage('pages/product/index', { id: 'hydration-mix' });
  eq([page.data.id, page.data.packs, page.data.compare], ['hydration-mix', null, false], '电解质冲饮粉：一支包装的首屏，不在速选对比里');
  eq([page.data.body.map((x) => x.type), page.data.usage.map((x) => x.type)], [['grid', 'grid', 'grid', 'grid'], ['steps']], '电解质冲饮粉：POINT.01 到 04 用四格，这样喝用 steps');
  eq(page.data.reveal, ['facts', 'keyPoints', 'hydrate', 'minerals', 'light', 'formula', 'scenes', 'usage', 'nutrition'], '电解质冲饮粉：进场顺序跟着 sections 走');
  html = s.env.renderHtml().split('<body>')[1];
  ok(page.data.reveal.every((key) => html.indexOf('id="rv-' + key + '"') >= 0), '电解质冲饮粉：每个分区都摆出来了');
  ok(html.indexOf('assets/product/hydration-mix.png') >= 0, '电解质冲饮粉：首屏用的是它自己的包装图');
  ok(html.indexOf('id="rv-compare"') < 0 && html.indexOf('product-scenes__link') < 0 && html.indexOf('product-scenes__body') < 0, '电解质冲饮粉：没有速选对比，场景推荐不带按钮、不摆空的说明');
  ok(!/\[[^\]]*\]/.test(html.replace(/<[^>]*>/g, '')), '电解质冲饮粉：页面上没有方括号占位');
  page.onUnload();

  // 上线：只把 content 里的 detail 改成 true（拿 CLEAR SHOT 的占位骨架试）
  const entry = products.lineup.reduce((all, st) => all.concat(st.products), []).find((p) => p.id === 'clear-shot');
  entry.detail = true;
  try {
    go('clear-shot');
    eq(navs().pop(), '/pages/product/index?id=clear-shot', '上线后 go 能跳到这一款');
    page = s.env.openPage('pages/product/index', { id: 'clear-shot' });
    eq([page.data.id, page.data.packs, page.data.compare], ['clear-shot', null, false], '一支包装的首屏，不在速选对比里');
    eq([page.data.body.map((x) => x.type), page.data.usage.map((x) => x.type)], [['grid'], ['steps', 'qa']], '成分与原理、食用方法按 sections 里的模块拼');
    eq(page.data.reveal, ['facts', 'keyPoints', 'points', 'scenes', 'usage', 'qa', 'nutrition'], '进场顺序跟着 sections 走，没有速选对比');
    html = s.env.renderHtml().split('<body>')[1];
    ok(page.data.reveal.every((key) => html.indexOf('id="rv-' + key + '"') >= 0), '每个分区都摆出来了');
    page.onUnload();
    home = s.env.openPage('pages/home/index');
    await tick();
    ok(lineupOf(home).find((p) => p.id === 'clear-shot').detail, '首页产品线上这一款能点开了');
    eq(home.data.picks.map((p) => p.id), PICKS, '首屏入口卡不变（pick 没开）');
    if (home.onUnload) home.onUnload();
  } finally {
    entry.detail = false;
  }
}

(async () => {
  await contentEverywhereFlow();
  await productCatalogFlow();
  await contentLookups();
  await contentOverridesFlow();
  await newsAlongFlow();
  await giftsFlow();
  await calendarFlow();
  await adminToolsFlow();
  await signupFormFlow();
  await signupFormLoadFailure();
  await interactFlow();
  await fullWheelFlow();
  await activityFailureAndRetry();
  await directDetailAndLoginReturn();
  await historyAndReadOnly();
  await pointsAndHomeRefresh();
  await historyReturnIgnoresOlderFlight();
  await snapshotsAndBoundaries();
  console.log('用户流程恢复测试通过：' + checks + ' 项');
})().catch((e) => { console.error(e); process.exitCode = 1; });
