// Facebook / Instagram ads from Meta's Ad Library, through SearchAPI.io (SEARCHAPI_KEY).
// Meta's own Ad Library API only returns political and issue ads in the US, so ordinary business ads need a provider that reads the public library.
const T = (ms) => AbortSignal.timeout(ms);
const API = 'https://www.searchapi.io/api/v1/search';
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// Hosts that are not a business website: an ad pointing here means the advertiser has no site of its own to send people to.
const SOCIAL = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch|m\.me|messenger\.com|instagram\.com|wa\.me|whatsapp\.com|tiktok\.com|linktr\.ee|linktree\.com|bit\.ly|youtube\.com|youtu\.be|google\.com|goo\.gl|forms\.gle|calendly\.com|beacons\.ai)$/i;
const TRACK = /^(utm_.*|fbclid|gclid|gbraid|wbraid|msclkid|ttclid|igshid|fb_.*|mc_.*|_ga|_gl|ref|ref_src)$/i;

export const safeUrl = (u) => {
  try {
    const x = new URL(String(u || '').trim());
    return /^https?:$/.test(x.protocol) ? x.href : '';
  } catch {
    return '';
  }
};

// Ads sometimes carry Facebook's redirect wrapper (l.facebook.com/l.php?u=...). Unwrap it, then drop tracking parameters.
export function cleanLink(raw) {
  let u = safeUrl(raw);
  if (!u) return '';
  try {
    let x = new URL(u);
    if (/^l\.(facebook|instagram)\.com$/i.test(x.hostname) && x.searchParams.get('u')) {
      const inner = safeUrl(x.searchParams.get('u'));
      if (inner) x = new URL(inner);
    }
    for (const k of [...x.searchParams.keys()]) if (TRACK.test(k)) x.searchParams.delete(k);
    x.hash = '';
    return x.href.replace(/\?$/, '');
  } catch {
    return u;
  }
}

export function linkInfo(raw) {
  const link = cleanLink(raw);
  if (!link) return { link: '', site: '', domain: '', kind: 'none' };
  const x = new URL(link);
  const domain = x.hostname.replace(/^www\./, '');
  const kind = SOCIAL.test(domain) ? 'social' : 'site';
  return { link, site: kind === 'site' ? x.origin : '', domain, kind };
}

const isoDay = (v) => {
  if (v == null || v === '') return '';
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
};

const pick = (o, ...ks) => { for (const k of ks) if (o && o[k]) return o[k]; return ''; };

// One ad from the provider, reduced to what the page shows. Defensive: field names differ a little between ad formats.
export function normalizeAd(a, now = Date.now()) {
  const s = a.snapshot || {};
  const cards = Array.isArray(s.cards) ? s.cards : [];
  const images = [], videos = [];
  const addImg = (o) => { const u = safeUrl(pick(o, 'resized_image_url', 'original_image_url', 'watermarked_resized_image_url', 'url')); if (u && !images.includes(u)) images.push(u); };
  (Array.isArray(s.images) ? s.images : []).forEach(addImg);
  cards.forEach(addImg);
  const addVid = (o) => {
    const url = safeUrl(pick(o, 'video_hd_url', 'video_sd_url', 'url'));
    const poster = safeUrl(pick(o, 'video_preview_image_url', 'preview_image_url', 'thumbnail'));
    if (url && !videos.some((v) => v.url === url)) videos.push({ url, poster });
  };
  (Array.isArray(s.videos) ? s.videos : []).forEach(addVid);
  cards.forEach((c) => { if (c.video_hd_url || c.video_sd_url) addVid(c); });

  const l = linkInfo(s.link_url || (cards.find((c) => c.link_url) || {}).link_url);
  const start = isoDay(a.start_date), end = isoDay(a.end_date);
  const startMs = start ? Date.parse(start) : 0;
  const endMs = end ? Date.parse(end) : now;
  const id = String(a.ad_archive_id || a.id || '');
  return {
    id,
    page: clip(a.page_name || s.page_name, 120),
    pageId: String(a.page_id || s.page_id || ''),
    pageUrl: safeUrl(s.page_profile_uri),
    pageLikes: Number(s.page_like_count) || 0,
    cats: (Array.isArray(s.page_categories) ? s.page_categories : []).map((c) => clip(c, 60)).filter(Boolean).slice(0, 3),
    active: a.is_active !== false && !(end && endMs < now - 2 * 864e5),
    start,
    end,
    days: startMs ? Math.max(0, Math.round((endMs - startMs) / 864e5)) : 0,
    platforms: (Array.isArray(a.publisher_platform) ? a.publisher_platform : []).map((p) => String(p).toLowerCase()).slice(0, 5),
    format: clip(s.display_format, 20).toLowerCase(),
    title: clip(s.title, 140),
    text: clip(s.body && (s.body.text || s.body), 500),
    cta: clip(s.cta_text, 40),
    variants: Number(a.collation_count) || 1,
    images: images.slice(0, 6),
    videos: videos.slice(0, 3),
    hasPhoto: images.length > 0,
    hasVideo: videos.length > 0,
    ...l,
    libraryUrl: id ? 'https://www.facebook.com/ads/library/?id=' + encodeURIComponent(id) : '',
  };
}

// Searches the library. Pulls up to `pages` pages per call so the browser needs few round trips.
export async function searchAds(env, p) {
  if (!env.SEARCHAPI_KEY) {
    const e = new Error('Add SEARCHAPI_KEY in Cloudflare (Settings → Variables and Secrets), then redeploy. Free key at searchapi.io.');
    e.needsKey = true;
    throw e;
  }
  const q = clip(p.q, 120);
  const pageId = String(p.pageId || '').replace(/\D/g, '').slice(0, 24);
  if (!q && !pageId) throw new Error('Type what the advertiser sells, or a brand name.');
  const country = /^[A-Za-z]{2}$/.test(p.country || '') ? String(p.country).toLowerCase() : /^all$/i.test(p.country || '') ? 'ALL' : 'us';
  const pick1 = (v, ok, d) => (ok.includes(v) ? v : d);
  const base = {
    engine: 'meta_ad_library',
    country,
    active_status: pick1(p.status, ['active', 'inactive', 'all'], 'active'),
    media_type: pick1(p.media, ['all', 'video', 'image', 'meme', 'image_and_meme', 'none'], 'all'),
    sort_by: pick1(p.sort, ['most_recent', 'impressions_high_to_low'], 'most_recent'),
  };
  if (pageId) base.page_id = pageId;
  if (q) base.q = q;
  const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && Date.parse(v) <= Date.now() ? v : '');
  if (ymd(p.from)) base.start_date = p.from;
  let token = String(p.next || '').slice(0, 4000);
  const ads = [];
  let total = 0, next = '';
  const pages = Math.min(Math.max(parseInt(p.pages, 10) || 2, 1), 3);
  for (let i = 0; i < pages; i++) {
    const body = { ...base };
    if (token) body.next_page_token = token;
    const r = await fetch(API, { method: 'POST', signal: T(25000), headers: { Authorization: 'Bearer ' + env.SEARCHAPI_KEY.trim(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) {
      if (ads.length) break; // keep what we have
      throw new Error('Ad Library lookup failed: ' + clip(j.error || 'HTTP ' + r.status, 200));
    }
    total = total || Number(j.search_information && j.search_information.total_results) || 0;
    for (const a of j.ads || []) ads.push(normalizeAd(a));
    token = (j.pagination && j.pagination.next_page_token) || '';
    next = token;
    if (!token) break;
  }
  const seen = new Set();
  return { ads: ads.filter((a) => a.id && !seen.has(a.id) && seen.add(a.id)), next, total };
}
