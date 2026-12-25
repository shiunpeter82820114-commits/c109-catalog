/**
 * Continuous BOOTH Event Updater for Comiket Catalog
 * Usage: node --use-system-ca scripts/update-booth.mjs [--event=c109]
 */
import fs from 'node:fs';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '..');
const DATA_JSON = path.join(PROJECT_DIR, 'data', 'exhibitors.json');
const DATA_JS = path.join(PROJECT_DIR, 'data', 'exhibitors.js');

const eventArg = process.argv.find(a => a.startsWith('--event='));
const EVENT_SLUG = eventArg ? eventArg.split('=')[1].toLowerCase() : 'c109';
const BASE_URL = `https://booth.pm/ja/events/${EVENT_SLUG}`;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
};

function decodeHtml(str) {
  return str.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}

function toHighResBoothImg(url) {
  return url ? url.replace(/\/c\/\d+x\d+[^/]*\//, '/') : null;
}

function norm(s) {
  return (s || '').toLowerCase().replace(/（.*?）|\(.*?\)|【.*?】|\[.*?\]/g, '').replace(/[\s・･\-_~〜!！?？/／.,。、:：]/g, '').trim();
}

function addItemAnnotation(name) {
  if (!name || /[（(][^）)]*[\u4e00-\u9fff][^）)]*[）)]$/.test(name.trim())) return name;
  const rules = [
    [/抱き枕カバー|抱き枕/, '抱枕套'], [/タペストリー/, '掛軸'], [/プレイマット|デスクマット|ラバーマット/, '桌墊'],
    [/アクリルスタンド|アクスタ|アクリルフィギュア|ジオラマスタンド/, '立牌'], [/アクリルキーホルダー|アクキー|キーホルダー|チャーム/, '吊飾'],
    [/アクリルブロック|アクリルパネル|アクリルボード|アクリルプレート/, '壓克力板'], [/缶バッジ|カンバッジ/, '徽章'],
    [/クリアファイル/, '資料夾'], [/スリーブ|カードスリーブ/, '卡套'], [/ステッカー|シール/, '貼紙'],
    [/ポストカード|ポスカ|チェキ|ブロマイド/, '明信片／拍立得'], [/色紙/, '色紙'], [/カレンダー/, '年曆'],
    [/Tシャツ|パーカー|トートバッグ|バッグ|サコッシュ/, '服飾／包袋'], [/マウスパッド/, '滑鼠墊'],
    [/コスプレ写真集|写真集|ROM/, '寫真集'], [/イラスト集|画集|アートブック|設定資料/, '畫集'],
    [/新刊セット|フルセット|全部セット|グッズセット|セット/, '套組'], [/CD|アルバム|シングル|サントラ|EP|音楽/, '音樂CD'],
    [/小説|ノベル/, '小說'], [/アンソロジー|漫画|マンガ|コミック|合同誌/, '漫畫'],
    [/評論|ガイド|研究|解説|名鑑|レポ/, '評論／資訊本'], [/新刊/, '新刊'],
  ];
  for (const [re, label] of rules) if (re.test(name)) return `${name}（${label}）`;
  return name;
}

function inferCategory(text, boothCatLabel) {
  const t = `${text} ${boothCatLabel || ''}`.toLowerCase();
  if (/ホロライブ|hololive|にじさんじ|ぶいすぽ|vtuber|vチューバー|雨海ルカ|星街|フブキ|いろは/.test(t)) return 'VTuber・實況';
  if (/ブルーアーカイブ|ブルアカ|原神|崩壊|スターレイル|ゼンゼロ|鳴潮|nikke|fgo|fate|アズールレーン|艦これ|ウマ娘|学マス|シャニマス|アークナイツ|東方|vrchat|trpg/.test(t)) return '遊戲・RPG';
  if (/cd|音楽|ボーカロイド|vocaloid|ミク|ep|アルバム|ライブ|アイドル/.test(t)) return '偶像・音樂';
  if (/鉄道|時刻表|戦跡|歴史|レトロ/.test(t)) return '復古・鐵道';
  if (/評論|解説|研究|ガイド|入門|技術書|マップ/.test(t)) return '評論・資訊';
  if (/写真集|コスプレ|イラスト|画集|タペストリー|抱き枕|アクスタ|スリーブ|プレイマット/.test(t)) return '插畫・寫真';
  if (/漫画|マンガ|小説|ノベル|コミック|合同誌/.test(t)) return '漫畫・小說';
  if (/アニメ|原画|作監|業界/.test(t)) return '動畫業界本';
  return '插畫・寫真';
}

function parseItemsFromHtml(html) {
  const items = [];
  const parts = html.split('<li class="item-card ');
  for (let i = 1; i < parts.length; i++) {
    const block = parts[i].split('</li>')[0];
    const idMatch = block.match(/data-product-id="(\d+)"/);
    if (!idMatch) continue;
    const id = idMatch[1];
    const brandMatch = block.match(/data-product-brand="([^"]*)"/);
    const nameMatch = block.match(/data-product-name="([^"]*)"/);
    const priceMatch = block.match(/data-product-price="([^"]*)"/);
    const imgMatch = block.match(/data-original="(https:\/\/booth\.pximg\.net\/[^"]+)"/);
    const shopNameMatch = block.match(/class="item-card__shop-name"[^>]*>([^<]+)</);
    const shopUrlMatch = block.match(/class="item-card__shop-name-anchor[^"]*"[^>]*href="([^"]+)"/);
    const catLabelMatch = block.match(/class="item-card__category-anchor[^"]*"[^>]*>([^<]+)</);
    const itemUrlMatch = block.match(/href="(https:\/\/[^"]*booth\.pm\/(?:ja\/)?items\/\d+)"/);
    const priceNum = priceMatch && /^\d+$/.test(priceMatch[1]) ? parseInt(priceMatch[1], 10) : null;
    items.push({
      id,
      name: nameMatch ? decodeHtml(nameMatch[1]) : '',
      price: priceNum,
      brand: brandMatch ? decodeHtml(brandMatch[1]) : '',
      shopName: shopNameMatch ? decodeHtml(shopNameMatch[1].trim()) : (brandMatch ? decodeHtml(brandMatch[1]) : ''),
      shopUrl: shopUrlMatch ? shopUrlMatch[1] : (brandMatch ? `https://${brandMatch[1]}.booth.pm/` : ''),
      itemUrl: itemUrlMatch ? itemUrlMatch[1] : `https://booth.pm/ja/items/${id}`,
      categoryLabel: catLabelMatch ? decodeHtml(catLabelMatch[1].trim()) : '',
      image: imgMatch ? toHighResBoothImg(imgMatch[1]) : null,
    });
  }
  return items;
}

async function fetchWithRetry(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
    if (res.ok) return await res.text();
    await new Promise(r => setTimeout(r, 2500 * attempt));
  }
  throw new Error(`Failed to fetch ${url}`);
}

console.log(`Updating catalog from ${BASE_URL}...`);
const p1Html = await fetchWithRetry(BASE_URL);
const maxPage = Math.max(1, ...[...p1Html.matchAll(/page=(\d+)/g)].map(m => parseInt(m[1], 10)));
const allItems = new Map();
for (const it of parseItemsFromHtml(p1Html)) allItems.set(it.id, it);

for (let page = 2; page <= maxPage; page++) {
  await new Promise(r => setTimeout(r, 1200));
  try {
    const html = await fetchWithRetry(`${BASE_URL}?page=${page}`);
    for (const it of parseItemsFromHtml(html)) allItems.set(it.id, it);
    if (page % 5 === 0 || page === maxPage) console.log(`Fetched page ${page}/${maxPage} (unique items: ${allItems.size})`);
  } catch (e) {
    console.warn(`Skipped page ${page}: ${e.message}`);
  }
}

const existingData = JSON.parse(fs.readFileSync(DATA_JSON, 'utf8'));
const exhibitors = existingData.exhibitors;
const byBrand = new Map();
for (const ex of exhibitors) {
  const m = (ex.boothUrl || ex.sourceUrl || '').match(/https?:\/\/([a-z0-9-]+)\.booth\.pm/i);
  if (m) byBrand.set(m[1].toLowerCase(), ex);
}

const shopsMap = new Map();
for (const it of allItems.values()) {
  const key = (it.brand || it.shopName || it.id).toLowerCase();
  if (!shopsMap.has(key)) shopsMap.set(key, { brand: it.brand, shopName: it.shopName, shopUrl: it.shopUrl, items: [] });
  shopsMap.get(key).items.push(it);
}

let newCircles = 0, newItems = 0, filledImgs = 0;
for (const shop of shopsMap.values()) {
  const key = (shop.brand || '').toLowerCase();
  const target = byBrand.get(key);
  if (target) {
    const seen = new Set(target.items.map(i => norm(i.name)));
    for (const it of shop.items) {
      if (!seen.has(norm(it.name))) {
        target.items.push({ id: `b-${it.id}`, name: addItemAnnotation(it.name), price: it.price, tag: 'BOOTH' });
        seen.add(norm(it.name));
        newItems++;
      }
    }
    if (!target.image) {
      const img = shop.items.find(i => i.image)?.image;
      if (img) { target.image = img; filledImgs++; }
    }
  } else {
    const firstImg = shop.items.find(i => i.image)?.image || null;
    exhibitors.push({
      id: `booth-${shop.brand || Date.now()}`,
      name: shop.shopName || shop.brand,
      author: shop.brand ? `@${shop.brand}` : '同人社團',
      type: 'doujin',
      days: [1, 2, 3],
      space: `BOOTH / ${EVENT_SLUG.toUpperCase()}`,
      hall: 'BOOTH',
      category: inferCategory(shop.items.map(i => i.name).join(' '), shop.items[0]?.categoryLabel),
      image: firstImg,
      gallery: shop.items.filter(i => i.image).slice(0, 8).map(i => ({ url: i.image, source: 'BOOTH', label: i.name })),
      payment: `BOOTH 線上販售／${EVENT_SLUG.toUpperCase()} 頒布物`,
      perk: '',
      sourceUrl: shop.shopUrl || `https://${shop.brand}.booth.pm/`,
      sourceLabel: `BOOTH ${EVENT_SLUG.toUpperCase()}`,
      xHandle: '',
      items: shop.items.map(it => ({ id: `b-${it.id}`, name: addItemAnnotation(it.name), price: it.price, tag: 'BOOTH' })),
    });
    newCircles++;
    newItems += shop.items.length;
  }
}

const meta = {
  lastUpdated: new Date().toISOString(),
  totalExhibitors: exhibitors.length,
  totalItems: exhibitors.reduce((s, e) => s + (e.items?.length || 0), 0),
  withImages: exhibitors.filter(e => e.image).length,
};

fs.writeFileSync(DATA_JSON, JSON.stringify({ meta, exhibitors }, null, 2), 'utf8');
fs.writeFileSync(DATA_JS, `window.CATALOG_META = ${JSON.stringify(meta)};\nwindow.INITIAL_EXHIBITORS = ${JSON.stringify(exhibitors)};\n`, 'utf8');
console.log(`Update complete! +${newCircles} new circles, +${newItems} new items, +${filledImgs} filled images. Total: ${meta.totalExhibitors} circles / ${meta.totalItems} items.`);
