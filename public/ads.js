'use strict';
/* ---------- Facebook Ads: browse the Ad Library, filter, and pull out each advertiser's site and product link ---------- */
const AD = { list: [], next: '', total: 0, busy: false, err: '', needsKey: false, searched: false };
const adf = () => Object.assign({ brand: '', from: '', to: '', days: '0', media: 'any', links: 'any', text: '' }, store.get('adf', {}));
const adSetF = (k, v) => { store.set('adf', { ...adf(), [k]: v }); };
const fmtDay = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Unknown');
// A date input reports a value as soon as any year is typed (year "2" becomes 0002), so only years that make sense count as a filter.
const goodDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && v >= '2000-01-01' && v <= '2100-12-31' ? v : '');
const httpUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };

function vAds() {
  const q = store.get('adq', {});
  const opt = (v, cur, label) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
  $('#view').innerHTML = `
    <div class="card pad"><h3>Facebook ad library</h3>
      <div class="hint">Find businesses that run Facebook and Instagram ads. Each ad shows when it started, whether it has photos or video, the site it sends people to, and the product link.</div>
      <div class="grid g2" style="margin-top:10px">
        <div><label for="aQ">Keyword or brand</label><input id="aQ" type="search" value="${esc(q.q || '')}" placeholder="e.g. teeth whitening, roofing, med spa" autocapitalize="off" enterkeyhint="search"></div>
        <div class="adrow">
          <div><label for="aC">Country</label><select id="aC">${[['us', 'United States'], ['ca', 'Canada'], ['gb', 'United Kingdom'], ['au', 'Australia'], ['ALL', 'All countries']].map(([v, t]) => opt(v, q.country || 'us', t)).join('')}</select></div>
          <div><label for="aS">Ads</label><select id="aS">${opt('active', q.status || 'active', 'Running now')}${opt('all', q.status || 'active', 'Running or stopped')}</select></div>
        </div>
        <div class="adrow">
          <div><label for="aM">Format</label><select id="aM">${opt('all', q.media || 'all', 'Photo or video')}${opt('image', q.media || 'all', 'Photo ads')}${opt('video', q.media || 'all', 'Video ads')}</select></div>
          <div><label for="aO">Order</label><select id="aO">${opt('most_recent', q.sort || 'most_recent', 'Newest first')}${opt('impressions_high_to_low', q.sort || 'most_recent', 'Most reach first')}</select></div>
        </div>
        <div style="display:flex;align-items:flex-end"><button class="btn p" data-act="adSearch" id="adGo">${ico('search')} Search ads</button></div>
      </div>
    </div>
    <div id="adres"></div>`;
  $('#aQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); A.adSearch($('#adGo')); } });
  renderAds();
}

function adQuery(next) {
  const o = { q: $('#aQ').value.trim(), country: $('#aC').value, status: $('#aS').value, media: $('#aM').value, sort: $('#aO').value };
  store.set('adq', o);
  return next ? { ...o, next: AD.next } : o;
}

A.adSearch = async (btn) => {
  if (AD.busy) return;
  const body = adQuery(false);
  if (!body.q) return toast('Type what the advertiser sells, or a brand name');
  AD.busy = true; AD.err = ''; AD.needsKey = false; AD.list = []; AD.next = ''; AD.searched = true; renderAds();
  try { const r = await api('ads-search', { method: 'POST', body }); AD.list = r.ads; AD.next = r.next || ''; AD.total = r.total || 0; }
  catch (e) { AD.err = e.message; AD.needsKey = !!(e.data && e.data.needsKey); }
  AD.busy = false; renderAds();
};
A.adMore = async () => {
  if (AD.busy || !AD.next) return;
  AD.busy = true; renderAds();
  try {
    const r = await api('ads-search', { method: 'POST', body: adQuery(true) });
    const have = new Set(AD.list.map((a) => a.id));
    AD.list.push(...r.ads.filter((a) => !have.has(a.id))); AD.next = r.next || '';
  } catch (e) { toast(e.message, 5000); }
  AD.busy = false; renderAds();
};

const adVisible = () => {
  const f = adf(), days = Number(f.days) || 0, t = f.text.toLowerCase(), from = goodDay(f.from), to = goodDay(f.to);
  return AD.list.filter((a) =>
    (!f.brand || a.pageId === f.brand || a.page === f.brand) &&
    (!from || (a.start && a.start >= from)) &&
    (!to || (a.start && a.start <= to)) &&
    (!days || a.days >= days) &&
    (f.media === 'any' || (f.media === 'photo' && a.hasPhoto) || (f.media === 'video' && a.hasVideo) || (f.media === 'both' && a.hasPhoto && a.hasVideo)) &&
    (f.links === 'any' || (f.links === 'site' && a.kind === 'site') || (f.links === 'nosite' && a.kind !== 'site')) &&
    (!t || (a.page + ' ' + a.text + ' ' + a.title + ' ' + a.domain).toLowerCase().includes(t)));
};

function adCard(a, since) {
  const photo = a.images[0], vid = a.videos[0];
  const media = vid
    ? `<video controls preload="none" playsinline ${vid.poster ? `poster="${esc(vid.poster)}"` : ''} src="${esc(vid.url)}"></video>`
    : photo ? `<img src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<div class="am-none">No image</div>`;
  const tags = [a.hasVideo ? 'Video' : '', a.hasPhoto ? (a.images.length > 1 ? a.images.length + ' photos' : 'Photo') : '', a.active ? '' : 'Stopped'].filter(Boolean);
  const site = a.kind === 'site'
    ? `<a href="${esc(a.site)}" target="_blank" rel="noopener noreferrer">${esc(a.domain)}</a>`
    : a.kind === 'social' ? `<span class="hint">None (sends to ${esc(a.domain)})</span>` : `<span class="hint">None listed</span>`;
  const prod = a.link ? `<a href="${esc(a.link)}" target="_blank" rel="noopener noreferrer" title="${esc(a.link)}">${esc(a.link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</a>` : `<span class="hint">None listed</span>`;
  const first = since[a.pageId || a.page];
  return `<article class="ad">
    <div class="am">${media}${tags.length ? `<span class="atags">${tags.map((t) => `<i>${esc(t)}</i>`).join('')}</span>` : ''}</div>
    <div class="ab">
      <div class="ah"><b>${esc(a.page || 'Unknown brand')}</b>${a.cats[0] ? `<span class="hint"> · ${esc(a.cats[0])}</span>` : ''}</div>
      <div class="hint">Started ${esc(fmtDay(a.start))}${a.days ? ` · ${a.days} day${a.days === 1 ? '' : 's'}` : ''}${first && first < a.start ? ` · brand's earliest here ${esc(fmtDay(first))}` : ''}${a.platforms.length ? ' · ' + esc(a.platforms.join(', ')) : ''}</div>
      ${a.title || a.text ? `<div class="at">${esc(a.title ? a.title + (a.text ? ' — ' : '') : '')}${esc(a.text.slice(0, 160))}${a.text.length > 160 ? '…' : ''}</div>` : ''}
      <dl class="al"><dt>Site</dt><dd>${site}</dd><dt>Product link</dt><dd>${prod}</dd></dl>
      <div class="aa">
        <button class="btn s" data-act="adLead" data-id="${esc(a.id)}">${ico('users')} Add to leads</button>
        ${a.link ? `<button class="btn s g" data-act="adCopy" data-id="${esc(a.id)}">Copy link</button>` : ''}
        ${a.libraryUrl ? `<a class="btn s g" href="${esc(a.libraryUrl)}" target="_blank" rel="noopener noreferrer">Ad Library</a>` : ''}
      </div>
    </div></article>`;
}

const adActive = () => { const f = adf(); return ['brand', 'from', 'to', 'text'].some((k) => f[k]) || f.days !== '0' || f.media !== 'any' || f.links !== 'any'; };
function adListHtml(vis) {
  return `${vis.length ? `<div class="adgrid">${vis.map((a) => adCard(a, adSince())).join('')}</div>` : `<div class="card pad empty" style="margin-top:14px"><b>No ads match these filters</b><div class="hint">${AD.next ? 'Loosen a filter, or load more ads.' : 'Loosen a filter.'}</div></div>`}
    <div style="text-align:center;margin:14px 0">${AD.next ? `<button class="btn" data-act="adMore" ${AD.busy ? 'disabled' : ''}>${AD.busy ? 'Loading…' : 'Load more ads'}</button>` : ''}</div>`;
}
// Earliest start seen per brand: "when they first started advertising" within what has been loaded.
function adSince() {
  const since = {};
  AD.list.forEach((a) => { const k = a.pageId || a.page; if (a.start && (!since[k] || a.start < since[k])) since[k] = a.start; });
  return since;
}
const adCountText = (n) => `<b>${n}</b> of ${AD.list.length} ads shown${AD.total ? ` · about ${AD.total.toLocaleString()} match this search` : ''}`;

function renderAds() {
  const el = $('#adres'); if (!el) return;
  const go = $('#adGo'); if (go) go.disabled = AD.busy;
  if (AD.err) { el.innerHTML = `<div class="card pad" style="margin-top:14px"><div style="color:var(--bad)">${esc(AD.err)}${AD.needsKey ? ` <a href="#/settings?t=sources">Open Data sources</a>` : ''}</div></div>`; return; }
  if (!AD.searched) { el.innerHTML = `<div class="card pad empty" style="margin-top:14px"><b>Search to see ads</b><div class="hint">Try a service your target businesses sell. Ads that send people to Facebook or Instagram instead of a website usually belong to businesses with no site.</div></div>`; return; }
  if (AD.busy && !AD.list.length) { el.innerHTML = `<div class="card pad" style="margin-top:14px"><span class="spin"></span> Searching the Ad Library…</div>`; return; }
  const f = adf();
  const brands = new Map();
  AD.list.forEach((a) => { const k = a.pageId || a.page; const b = brands.get(k) || { n: a.page || 'Unknown', c: 0 }; b.c++; brands.set(k, b); });
  const vis = adVisible();
  const sel = (k, v, t) => `<option value="${v}" ${String(f[k]) === String(v) ? 'selected' : ''}>${t}</option>`;
  const active = adActive();
  el.innerHTML = `
    <div class="card pad adfil" style="margin-top:14px">
      <div class="adfg">
        <div><label for="fB">Brand</label><select id="fB" data-change="adFilter" data-k="brand"><option value="">All brands (${brands.size})</option>${[...brands].sort((x, y) => y[1].c - x[1].c || x[1].n.localeCompare(y[1].n)).map(([k, b]) => `<option value="${esc(k)}" ${f.brand === k ? 'selected' : ''}>${esc(b.n)} (${b.c})</option>`).join('')}</select></div>
        <div><label for="fFrom">Ad started after</label><input id="fFrom" type="date" min="2000-01-01" max="2100-12-31" value="${esc(f.from)}" data-change="adFilter" data-k="from"></div>
        <div><label for="fTo">Ad started before</label><input id="fTo" type="date" min="2000-01-01" max="2100-12-31" value="${esc(f.to)}" data-change="adFilter" data-k="to"></div>
        <div><label for="fDays">Running for</label><select id="fDays" data-change="adFilter" data-k="days">${sel('days', '0', 'Any length')}${sel('days', '7', '7+ days')}${sel('days', '30', '30+ days')}${sel('days', '90', '90+ days')}${sel('days', '180', '180+ days')}</select></div>
        <div><label for="fMed">Has</label><select id="fMed" data-change="adFilter" data-k="media">${sel('media', 'any', 'Any media')}${sel('media', 'photo', 'Photo')}${sel('media', 'video', 'Video')}${sel('media', 'both', 'Photo and video')}</select></div>
        <div><label for="fLnk">Links to</label><select id="fLnk" data-change="adFilter" data-k="links">${sel('links', 'any', 'Anything')}${sel('links', 'site', 'Their own website')}${sel('links', 'nosite', 'No website (Facebook, Instagram, etc.)')}</select></div>
        <div><label for="fTxt">Search these results</label><input id="fTxt" type="search" value="${esc(f.text)}" placeholder="Brand, ad text, domain" data-change="adFilter" data-k="text"></div>
      </div>
      <div class="adbar"><span class="hint" id="adcount">${adCountText(vis.length)}</span><span class="sp"></span><button class="btn s g" id="adclr" data-act="adReset" ${active ? '' : 'hidden'}>Clear filters</button></div>
    </div>
    <div id="adlist">${adListHtml(vis)}</div>`;
}

C.adFilter = (t) => {
  adSetF(t.dataset.k, t.value);
  if (['from', 'to', 'text'].includes(t.dataset.k)) { // refresh only the results so the field being typed in is left alone
    const vis = adVisible(), l = $('#adlist'), c = $('#adcount');
    if (l && c) { l.innerHTML = adListHtml(vis); c.innerHTML = adCountText(vis.length); const x = $('#adclr'); if (x) x.hidden = !adActive(); return; }
  }
  renderAds();
};
A.adReset = () => { store.set('adf', {}); renderAds(); };
A.adCopy = async (b) => {
  const a = AD.list.find((x) => x.id === b.dataset.id); if (!a || !a.link) return;
  try { await navigator.clipboard.writeText(a.link); toast('Product link copied'); } catch { toast(a.link, 6000); }
};
A.adLead = (b) => act(b, async () => {
  const a = AD.list.find((x) => x.id === b.dataset.id); if (!a) return;
  if (S.leads.some((l) => l.name.toLowerCase() === a.page.toLowerCase())) return toast(`${a.page} is already in your leads`);
  const notes = `Runs Facebook ads (since ${fmtDay(a.start)}). ${a.link ? 'Product link: ' + a.link : ''}${a.kind === 'social' ? ' Ad sends people to ' + a.domain + ', no website of its own.' : ''}`.trim();
  const r = await api('leads', { method: 'POST', body: { name: a.page, category: a.cats[0] || '', website: a.site, notes } });
  setLead(r.lead); chrome(); toast(`Added ${a.page} to your leads`);
});
