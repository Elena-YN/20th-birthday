#!/usr/bin/env node
/* 定时从飞书多维表格拉取祝福留言，回填 index.html 的 WALL_NOTES。
   依赖环境变量：FEISHU_APP_ID、FEISHU_APP_SECRET；BASE_TOKEN / TABLE_ID 可在下方默认值改。 */
import fs from 'fs';
import path from 'path';

const APP_ID = process.env.FEISHU_APP_ID;
const APP_SECRET = process.env.FEISHU_APP_SECRET;
const BASE_TOKEN = process.env.BASE_TOKEN || 'U7tTbYs5saIeNdsLstwcV4kTnKb';
const TABLE_ID = process.env.TABLE_ID || 'tblRIedmnCdlGkug';
const SITE_DIR = process.env.SITE_DIR || '.';

const SCROLL_NAMES = ['信纸一 · 初心', '信纸二 · 此刻', '信纸三 · 远方'];

function normalizeText(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) {
    return v.map(x => {
      if (x == null) return '';
      if (typeof x === 'string') return x;
      if (typeof x === 'object') return x.text || x.name || '';
      return String(x);
    }).join('').trim();
  }
  if (typeof v === 'object') return String(v.text || v.name || '').trim();
  return String(v).trim();
}

function normalizeSelect(v) {
  if (Array.isArray(v)) return normalizeText(v[0]);
  return normalizeText(v);
}

function formatDate(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y} · ${m}`;
}

async function api(url, options = {}) {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || (data.code && data.code !== 0)) {
    throw new Error(`Feishu API ${url} -> ${r.status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  if (!APP_ID || !APP_SECRET) {
    console.log('未配置 FEISHU_APP_ID / FEISHU_APP_SECRET，跳过同步。');
    process.exit(0);
  }

  const tokenResp = await api('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'POST',
    body: JSON.stringify({ app_id: APP_ID, app_secret: APP_SECRET })
  });
  const token = tokenResp.tenant_access_token;

  let records = [];
  let pageToken = '';
  do {
    const qs = `page_size=100${pageToken ? '&page_token=' + encodeURIComponent(pageToken) : ''}`;
    const data = await api(
      `https://open.feishu.cn/open-apis/bitable/v1/apps/${BASE_TOKEN}/tables/${TABLE_ID}/records?${qs}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    records = records.concat(data.data?.items || []);
    pageToken = data.data?.has_more ? data.data.page_token : '';
  } while (pageToken);

  const notes = records.map(rec => {
    const f = rec.fields || {};
    const scrollName = normalizeSelect(f['信纸归属']);
    const scroll = SCROLL_NAMES.indexOf(scrollName);
    const text = normalizeText(f['祝福内容']);
    const name = normalizeText(f['昵称']) || '一位朋友';
    const date = formatDate(f['提交时间']);
    return { name, date, scroll: scroll >= 0 ? scroll : 1, text };
  }).filter(n => n.text);

  const htmlPath = path.join(SITE_DIR, 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');

  const body = notes.map(n =>
    `  { name: ${JSON.stringify(n.name)}, date: ${JSON.stringify(n.date)}, scroll: ${n.scroll}, text: ${JSON.stringify(n.text)} },`
  ).join('\n');
  const block = `/* WALL_NOTES_START */\nconst WALL_NOTES = [\n${body}\n];\n/* WALL_NOTES_END */`;

  const re = /\/\* WALL_NOTES_START \*\/[\s\S]*?\/\* WALL_NOTES_END \*\//;
  if (!re.test(html)) throw new Error('index.html 未找到 WALL_NOTES 标记');
  const next = html.replace(re, block);

  if (next === html) {
    console.log('留言无变化，不提交。');
    return;
  }
  fs.writeFileSync(htmlPath, next);
  console.log(`已回填 ${notes.length} 条留言。`);
}

main().catch(e => { console.error(e); process.exit(1); });
