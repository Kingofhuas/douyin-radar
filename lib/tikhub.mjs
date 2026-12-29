// https://docs.tikhub.io/186826223e0
const ENDPOINT = 'https://api.tikhub.io/api/v1/douyin/app/v3/fetch_user_post_videos';
const PAGE_SIZE = 20;

export function parseAccount(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  if (/^https?:\/\/v\.douyin\.com\//i.test(value)) {
    throw new Error('请先在浏览器打开分享短链，再复制地址栏里的抖音主页完整链接。');
  }
  const profile = /^https?:\/\/(?:www\.)?douyin\.com\/user\/([^/?#\s]+)\/?(?:[?#]\S*)?$/i.exec(value);
  const id = profile?.[1] ?? value;
  if (!/^MS4w[A-Za-z0-9_-]{16,252}$/.test(id)) {
    throw new Error('请输入抖音主页链接 https://www.douyin.com/user/MS4w… 或以 MS4w 开头的 sec_user_id。');
  }
  return id;
}

function serviceError(code) {
  // Never pass upstream messages, request details or tokens through to the UI.
  switch (integer(code)) {
    case 401:
    case 403: return new Error('TikHub 鉴权失败，请检查 API 密钥和访问权限。');
    case 402: return new Error('TikHub 余额不足，请检查账户。');
    case 429: return new Error('TikHub 请求过于频繁，请稍后再试。');
    case 422: return new Error('TikHub 参数校验失败，请检查主页链接。');
    default: return new Error('TikHub 未能返回作品，请检查服务状态和账号可见性。');
  }
}

function integer(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function label(value, fallback, maxLength) {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return [...(clean || fallback)].slice(0, maxLength).join('');
}

function extractPosts(payload, secId, observed) {
  if (integer(payload?.code) !== 200) throw serviceError(payload?.code);
  const data = payload.data;
  if (data?.status_code !== undefined && integer(data.status_code) !== 0) {
    throw new Error('抖音未返回作品，请检查账号可见性或稍后再试。');
  }
  if (!Array.isArray(data?.aweme_list)) throw new Error('TikHub 响应缺少作品列表。');

  const posts = new Map();
  for (const item of data.aweme_list.slice(0, PAGE_SIZE)) {
    const id = item?.aweme_id;
    const likes = integer(item?.statistics?.digg_count);
    const published = integer(item?.create_time) * 1000;
    if (typeof id !== 'string' || !/^[1-9]\d{0,24}$/.test(id) || posts.has(id)) continue;
    if (likes === null || !published || published > observed) continue;
    if (item.author?.sec_uid && item.author.sec_uid !== secId) continue;

    posts.set(id, {
      id,
      account: label(item.author?.nickname, secId, 100),
      title: label(item.desc, '无标题作品', 2000),
      published,
      likes,
      observed,
      url: 'https://www.douyin.com/video/' + id,
    });
  }
  if (data.aweme_list.length && !posts.size) {
    throw new Error('没有可用的作品记录，请检查作品 ID、作者、发布时间和点赞数。');
  }
  return [...posts.values()];
}

// One billable request per account. Do not follow redirects, retry or paginate.
export async function fetchPosts(secId, token, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const id = parseAccount(secId);
  if (typeof token !== 'string' || !/^[!-~]+$/.test(token.trim())) {
    throw new Error('请配置有效的 TikHub API 密钥。');
  }
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    sec_user_id: id, max_cursor: '0', count: String(PAGE_SIZE), sort_type: '0', channel: 'normal',
  });
  const signal = AbortSignal.timeout(15_000);
  let response, body;
  try {
    response = await fetchImpl(url.href, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + token.trim(), Accept: 'application/json' },
      redirect: 'error',
      signal,
    });
    if (response.ok) body = await response.text();
    else await response.body?.cancel();
  } catch (error) {
    if (signal.aborted || ['TimeoutError', 'AbortError'].includes(error?.name)) {
      throw new Error('TikHub 请求超时，请稍后再试。');
    }
    throw new Error('无法连接 TikHub，请检查网络。');
  }
  if (!response.ok) throw serviceError(response.status);
  let payload;
  try {
    // Numeric IDs can exceed 53 bits. Recover the original JSON digits before storing.
    payload = JSON.parse(body, (key, value, context) =>
      key === 'aweme_id' && typeof value === 'number' ? context.source : value);
  } catch {
    throw new Error('TikHub 返回的数据不是有效的 JSON。');
  }
  return extractPosts(payload, id, now);
}
