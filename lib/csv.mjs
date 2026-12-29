const columns = {
  id: '视频ID', account: '账号', title: '标题', published: '发布时间',
  likes: '点赞数', observed: '采集时间', url: '视频链接',
};
const keys = Object.keys(columns);
const required = keys.slice(0, 5);
const chinaOffset = 8 * 3600_000;

function fail(line, reason) {
  throw new Error(`CSV 第 ${line} 行，${reason}`);
}

// Keep the starting physical line number even when a title spans several lines.
function* records(input) {
  const text = input.replace(/^\uFEFF/, '');
  let line = 1;
  let start = 1;
  let fields = [];
  let field = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    const newline = ch === '\n' || ch === '\r';
    const crlf = ch === '\r' && text[i + 1] === '\n';
    if (quoted) {
      if (ch === undefined) fail(start, '双引号未闭合');
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += ch;
        if (crlf) field += text[++i];
        if (newline) line++;
      }
    } else if (ch === ',' || newline || ch === undefined) {
      fields.push(field);
      field = '';
      closed = false;
      if (ch !== ',') {
        if (fields.length > 1 || fields[0].trim()) yield { fields, line: start };
        fields = [];
        if (crlf) i++;
        start = ++line;
      }
    } else if (closed) {
      fail(line, '右双引号后只能接英文逗号或换行');
    } else if (ch === '"') {
      if (field.length) fail(line, '字段内的双引号请写成两个双引号，并用双引号包住整个字段');
      quoted = true;
    } else {
      field += ch;
    }
  }
}

function readHeader(fields, line) {
  const header = new Map();
  fields.forEach((name, index) => {
    const key = keys.find(k => [k, columns[k].toLowerCase()].includes(name.trim().toLowerCase()));
    if (!key) return; // Extra columns from other tools are harmless.
    if (header.has(key)) fail(line, `表头中的「${columns[key]}」重复了`);
    header.set(key, index);
  });
  const missing = required.filter(key => !header.has(key));
  if (missing.length) fail(line, `缺少表头「${missing.map(key => columns[key]).join('、')}」，请使用模板`);
  return header;
}

function parseTime(value, label, line) {
  if (/^\d{10}$/.test(value)) return Number(value) * 1000;
  if (/^\d{13}$/.test(value)) return Number(value);
  const parts = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(value);
  if (parts) {
    const [, year, month, day, hour, minute, second = '00', fraction = '', zone = '+08:00'] = parts;
    const date = `${year}-${month}-${day}`;
    const local = `${date}T${hour}:${minute}:${second}.${fraction.padEnd(3, '0')}`;
    const ms = Date.parse(local + zone);
    // Date.parse normalizes 02-30 and 24:00 on some runtimes.
    if (Number.isFinite(ms) && new Date(local + 'Z').toISOString().startsWith(date)) return ms;
  }
  fail(line, `${label}无效，请填写 YYYY-MM-DD HH:mm:ss（北京时间）、ISO 时间或 10/13 位时间戳`);
}

function readUrl(value, line) {
  if (!value) return '';
  if (value.length > 2048 || /[\s\\]/.test(value) || !/^https:\/\//i.test(value) || !URL.canParse(value)) {
    fail(line, '视频链接格式有误，请填写抖音 HTTPS 链接或留空');
  }
  const url = new URL(value);
  if (url.username || url.password || url.port || !/(^|\.)douyin\.com$/.test(url.hostname)) {
    fail(line, '仅支持 douyin.com 域名下的 HTTPS 链接');
  }
  return url.href;
}

// Quote spreadsheet formulas, keep long numeric IDs as text, and escape literal
// apostrophes so an exported row can be read back without losing a character.
function needsPrefix(text) {
  return /^[\s\u200b]*[=+@\-'＝＋＠－]/u.test(text) || /^[\t\r\n]/.test(text) || /^\d{15,}$|^0\d+$/.test(text);
}

function restore(text) {
  return text.startsWith("'") && needsPrefix(text.slice(1)) ? text.slice(1) : text;
}

export function parseCsv(text, now = Date.now()) {
  if (typeof text !== 'string') fail(1, '请上传 UTF-8 编码的 CSV 文本');
  const rows = [];
  let header;
  let width;
  for (const { fields, line } of records(text)) {
    if (fields.some(value => /[\0\uFFFD]/.test(value))) fail(line, '发现无效字符，请用 UTF-8 编码保存文件');
    if (!header) {
      header = readHeader(fields, line);
      width = fields.length;
      continue;
    }
    if (rows.length >= 10_000) fail(line, '每次最多导入 10000 条记录，请拆分文件');
    if (fields.length > width || required.some(key => header.get(key) >= fields.length)) {
      fail(line, '列数与表头不符，含英文逗号的字段需用双引号包住');
    }
    const get = key => restore((fields[header.get(key)] ?? '').trim());
    const id = get('id');
    const account = get('account');
    const title = get('title');
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id) || /^\d+e\d+$/i.test(id)) {
      fail(line, '视频ID 应为 1 至 128 位字母、数字、下划线或短横线，请避免科学计数法');
    }
    if (!account || [...account].length > 100 || /[\r\n]/.test(account)) fail(line, '账号需为 1 至 100 字的单行昵称');
    if (!title || [...title].length > 2000) fail(line, '标题需为 1 至 2000 字');
    const published = parseTime(get('published'), '发布时间', line);
    const observed = get('observed') ? parseTime(get('observed'), '采集时间', line) : now;
    if (observed > now) fail(line, '采集时间不能晚于当前时间');
    if (published > observed) fail(line, '采集时间不能早于发布时间');
    const count = get('likes');
    if (!/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) {
      fail(line, '点赞数应为非负整数，请填写完整数字，去掉逗号和「万」等单位');
    }
    rows.push({ id, account, title, published, likes: Number(count), observed, url: readUrl(get('url'), line) });
  }
  if (!rows.length) fail(1, '没有可导入的数据，请检查表头和数据行');
  return rows;
}

function formatTime(ms) {
  return new Date(ms + chinaOffset).toISOString().slice(0, -1).replace('T', ' ').replace(/\.000$/, '');
}

function cell(value) {
  const text = String(value ?? '');
  const prefix = needsPrefix(text) ? "'" : '';
  return `"${prefix}${text.replaceAll('"', '""')}"`;
}

export function formatCsv(rows) {
  const lines = [Object.values(columns).join(',')];
  for (const row of rows) {
    lines.push(keys.map(key => cell(key === 'published' || key === 'observed' ? formatTime(row[key]) : row[key])).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function templateCsv(now = Date.now()) {
  const hour = 3600_000;
  const video = { id: 'sample-001', account: '示例账号', title: '下班后，如何用 15 分钟做一顿晚餐？ #快手菜', published: now - 26 * hour, url: '' };
  return formatCsv([
    { ...video, likes: 320, observed: now - 24 * hour },
    { ...video, likes: 1780, observed: now },
  ]);
}
