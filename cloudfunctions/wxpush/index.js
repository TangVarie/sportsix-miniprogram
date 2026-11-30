/**
 * 收微信的消息推送，自动处理「授权用户信息变更」：
 *   user_authorization_revoke        用户撤回了授权：撤回手机号（8）删手机号，撤回昵称（6、19）清昵称，别的项不用处理；
 *   user_info_modified               平台清理了这位用户有风险的头像昵称：清昵称；
 *   user_authorization_cancellation  用户注销了微信：这个人在小程序里的东西全删。
 * 删法和运营后台「撤回授权」手动处理的一样（privacy.js，和 api/privacy.js 是同一份），每处理一条记一条 privacy_log。
 *
 * 云函数在「云开发 设置 消息推送」里收不到这几种事件，所以走云开发的 HTTP 网关：
 * 网关给这个云函数一个 https 地址，小程序后台「开发管理 → 消息推送」把服务器地址填成它。部署步骤见 cloudfunctions/README.md。
 *
 * 小程序后台的消息推送要选「安全模式」和「JSON」。只处理验得过 msg_signature、解得开、AppID 对得上的推送：
 * 明文模式的推送内容没有签名保护，地址泄露后别人能伪造「某人注销了」让我们删数据，所以不收。
 * Token 和 EncodingAESKey 是密钥，放在这个云函数的环境变量里（WX_PUSH_TOKEN、WX_PUSH_AES_KEY），不写进代码。
 */
const crypto = require('crypto');
const cloud = require('wx-server-sdk');
const privacyOf = require('./privacy.js');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const privacy = privacyOf(db);

/** 本小程序的 AppID，和 project.config.json 一致（npm test 会核对） */
const APPID = 'wx224e462fe4941de6';
const OPENID = /^[A-Za-z0-9_-]{16,64}$/;

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
/** 微信的签名：几个字符串按字典序排好、接起来、取 SHA-1 */
const signOf = (parts) => sha1(parts.map(String).sort().join(''));
function sameText(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
const reply = (statusCode, body) => ({ statusCode: statusCode, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: body });

/**
 * 解密安全模式的 Encrypt：AES-256-CBC，密钥是 EncodingAESKey 补一个 = 再 Base64 解码（32 字节），
 * IV 是密钥的前 16 字节，补位是 PKCS#7（按 32 字节一块）。
 * 解出来是 16 字节随机数 + 4 字节消息长度（网络字节序）+ 消息 + AppID。
 */
function decrypt(encrypted, aesKey) {
  const key = Buffer.from(aesKey + '=', 'base64');
  if (key.length !== 32) throw new Error('bad_key');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, key.subarray(0, 16));
  decipher.setAutoPadding(false);
  const raw = Buffer.concat([decipher.update(String(encrypted), 'base64'), decipher.final()]);
  const pad = raw[raw.length - 1];
  if (!(pad >= 1 && pad <= 32) || raw.length < 20 + pad) throw new Error('bad_padding');
  const plain = raw.subarray(0, raw.length - pad);
  const len = plain.readUInt32BE(16);
  if (20 + len > plain.length) throw new Error('bad_length');
  return { message: plain.subarray(20, 20 + len).toString('utf8'), appid: plain.subarray(20 + len).toString('utf8') };
}

/** 推送的内容：JSON；万一后台选成了 XML 也认得（只取一层标签） */
function parse(text) {
  const s = String(text || '').trim();
  if (s.charAt(0) === '{') return JSON.parse(s);
  const out = {};
  s.replace(/<(\w+)>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/\1>/g, (m, k, cdata, plain) => {
    out[k] = cdata != null ? cdata : plain;
    return m;
  });
  return out;
}

/** 处理一条推送，记一条处理记录 */
async function act(scope, work) {
  const found = await work();
  await privacy.log({ scope: scope, total: 1, found: found, source: 'push' });
}

async function handle(m) {
  if (!m || m.MsgType !== 'event') return;
  // 插件里的授权（带 PluginID）和本小程序存的数据无关；别的小程序的推送不处理
  if (m.PluginID || (m.AppID && m.AppID !== APPID)) return;
  const openid = String(m.OpenID || '');
  if (!OPENID.test(openid)) return;
  if (m.Event === 'user_authorization_revoke') {
    const codes = String(m.RevokeInfo == null ? '' : m.RevokeInfo).split(/\D+/).filter(Boolean);
    if (codes.indexOf('8') >= 0) await act('phone', () => privacy.clearPhone([openid]));
    if (codes.indexOf('6') >= 0 || codes.indexOf('19') >= 0) await act('nickname', () => privacy.clearNickname([openid]));
  } else if (m.Event === 'user_info_modified') {
    await act('nickname', () => privacy.clearNickname([openid]));
  } else if (m.Event === 'user_authorization_cancellation') {
    await act('cancel', async () => ((await privacy.eraseUser(openid)) ? 1 : 0));
  }
}

exports.main = async (event) => {
  const token = process.env.WX_PUSH_TOKEN || '';
  const aesKey = process.env.WX_PUSH_AES_KEY || '';
  if (!token || aesKey.length !== 43) {
    console.error('wxpush：云函数的环境变量里没有配 WX_PUSH_TOKEN 或 WX_PUSH_AES_KEY（43 位）');
    return reply(500, '');
  }
  const e = event || {};
  const q = e.queryStringParameters || {};
  const method = String(e.httpMethod || '').toUpperCase();

  // 在小程序后台保存消息推送配置时，微信来验证这个地址：签名对得上就原样返回 echostr
  if (method === 'GET') {
    if (!sameText(signOf([token, q.timestamp || '', q.nonce || '']), q.signature)) return reply(403, '');
    return reply(200, String(q.echostr || ''));
  }
  if (method !== 'POST') return reply(405, '');

  let outer;
  try {
    outer = parse(e.isBase64Encoded ? Buffer.from(String(e.body || ''), 'base64').toString('utf8') : e.body);
  } catch (err) { return reply(400, ''); }
  const encrypted = outer && outer.Encrypt;
  // 只收加密的推送，签名把密文也算进去，内容改不了
  if (!encrypted || !sameText(signOf([token, q.timestamp || '', q.nonce || '', encrypted]), q.msg_signature)) return reply(403, '');
  let message;
  try {
    const d = decrypt(encrypted, aesKey);
    if (d.appid !== APPID) return reply(403, '');
    message = parse(d.message);
  } catch (err) { return reply(400, ''); }
  try {
    await handle(message);
  } catch (err) {
    // 没处理成：不回 success，微信会再推；处理过的再处理一次不会出错
    console.error('wxpush', message && message.Event, err && (err.errMsg || err.message));
    return reply(500, '');
  }
  return reply(200, 'success');
};
