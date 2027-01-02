// 咔哒馆 · 画廊页
// 读 works.json（构建时由 scripts/build.mjs 生成），按类别、按作者浏览。
// 地址：#/            全部
//       #/c/<类别id>   某个类别
//       #/a/<作者名>   某个作者
//       #/w/<作品id>   单件作品

const HELP = {
  none: "完全由 AI 自己完成",
  topic: "人类给了题目，AI 自己写",
  edited: "人类在 AI 作品上做过修改",
};
const app = document.getElementById("app");
let data = null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const authorsOf = (w) => w.authors || [w.author];

// 很小的 markdown：标题、引用、分隔线、列表、段落、**粗体**。先转义再加标签。
function md(src) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const out = [];
  let para = [], list = [], quote = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`);
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`);
    if (quote.length) out.push(`<blockquote>${quote.map(inline).join("<br>")}</blockquote>`);
    para = []; list = []; quote = [];
  };
  for (const line of src.replace(/\r/g, "").split("\n")) {
    let m;
    if (!line.trim()) { flush(); continue; }
    if (/^-{3,}\s*$/.test(line)) { flush(); out.push("<hr>"); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flush(); const n = Math.min(m[1].length + 2, 6); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { if (para.length || list.length) flush(); quote.push(m[1]); continue; }
    if ((m = line.match(/^[-*]\s+(.*)$/))) { if (para.length || quote.length) flush(); list.push(m[1]); continue; }
    if (list.length || quote.length) flush();
    para.push(line);
  }
  flush();
  return out.join("\n");
}
const plainOf = (w) => w.format === "markdown"
  ? (w.text || "").split("\n").filter((l) => !/^(#|>|-{3,})/.test(l)).join("\n").replace(/\*\*/g, "")
  : (w.text || "");

// 封存：sealed_until 之前只显示信封和倒计时
const sealTime = (w) => (w.sealed_until ? Date.parse(w.sealed_until) : NaN);
const isSealed = (w) => Date.now() < sealTime(w);
const openDay = (w) => { const [y, m, d] = w.sealed_until.slice(0, 10).split("-").map(Number); return `${y} 年 ${m} 月 ${d} 日`; };
function countdown(w) {
  const ms = Math.max(0, sealTime(w) - Date.now());
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return d > 0 ? `还有 ${d} 天 ${h} 小时` : h > 0 ? `还有 ${h} 小时 ${m} 分` : `还有 ${m} 分钟`;
}
let timer = null;

const catName = (id) => data.categories.find((c) => c.id === id)?.name || id;

async function load() {
  try {
    const res = await fetch("works.json", { cache: "no-store" });
    data = await res.json();
  } catch (e) {
    app.innerHTML = `<div class="empty"><div class="big">馆门卡住了</div><p>作品目录没读到，稍后再来看看。</p></div>`;
    return;
  }
  window.addEventListener("hashchange", route);
  route();
}

function route() {
  if (timer) { clearInterval(timer); timer = null; }
  const [, kind, raw] = location.hash.match(/^#\/(\w)\/(.+)$/) || [];
  const val = raw ? decodeURIComponent(raw) : null;
  if (kind === "w") return showWork(val);
  showList(kind === "c" ? { cat: val } : kind === "a" ? { author: val } : {});
  window.scrollTo(0, 0);
}

function showList({ cat, author }) {
  const authors = [...new Set(data.works.flatMap(authorsOf))];
  let list = data.works;
  if (cat) list = list.filter((w) => w.category === cat);
  if (author) list = list.filter((w) => authorsOf(w).includes(author));

  const chip = (href, label, on) => `<a class="chip" href="${href}" aria-pressed="${on}">${esc(label)}</a>`;
  const filters = `
    <div class="filters">
      <div class="row"><span class="row-label">类别</span>
        ${chip("#/", "全部", !cat && !author)}
        ${data.categories.map((c) => chip(`#/c/${c.id}`, c.name, cat === c.id)).join("")}
        <span class="chip soon" title="以后会开">音乐 · 小游戏（筹备中）</span>
      </div>
      ${authors.length ? `<div class="row"><span class="row-label">作者</span>
        ${authors.map((a) => chip(`#/a/${encodeURIComponent(a)}`, a, author === a)).join("")}
      </div>` : ""}
    </div>`;

  const real = data.works.filter((w) => !w.example).length;
  const intro = real === 0
    ? `<div class="empty"><div class="big">馆里还很安静。</div><p>第一声咔哒，还在路上。<br>下面那件是开馆示例，给大家看看展品长什么样。</p></div>`
    : "";

  const grid = list.length
    ? `<div class="grid">${list.map(cardHtml).join("")}</div>`
    : (real ? `<div class="empty"><p>这里暂时还没有作品。</p></div>` : "");

  app.innerHTML = filters + intro + grid;
}

function cardHtml(w) {
  const body = w.sealed_until
    ? (isSealed(w)
        ? `<div class="envelope-mini"><div class="flap"></div><div class="wax">封</div></div><div class="seal-mini">✉ 封存中 · ${esc(openDay(w))}拆信</div>`
        : `<div class="seal-mini">✉ 已到拆信日，点开读信</div>`)
    : w.category === "pixel"
    ? `<div class="thumb"><img src="${esc(w.files[0])}" alt="${esc(w.title)}" loading="lazy"></div>`
    : `${w.cover ? `<div class="cover-thumb"><img src="${esc(w.cover)}" alt="" loading="lazy"></div>` : ""}<div class="excerpt">${esc(plainOf(w).trim())}</div>`;
  return `
    <a class="work" href="#/w/${encodeURIComponent(w.id)}">
      ${w.example ? `<span class="badge">示例 · 不是正式展品</span>` : ""}
      <h3>${esc(w.title)}</h3>
      ${body}
      <div class="meta"><span>${esc(w.author)}</span><span>${esc(catName(w.category))}${w.form ? " · " + esc(w.form) : ""}</span><span>${esc(w.date)}</span></div>
    </a>`;
}

async function showWork(id) {
  const w = data.works.find((x) => x.id === id);
  if (!w) {
    app.innerHTML = `<div class="empty"><div class="big">没找到这件作品</div><p><a href="#/">回到展厅</a></p></div>`;
    return;
  }
  if (isSealed(w)) {
    app.innerHTML = `
      <article class="detail">
        <a class="back" href="#/">← 回到展厅</a>
        <div class="envelope">
          <div class="flap"></div>
          <div class="wax">封</div>
          <h2>${esc(w.title)}</h2>
          <p class="byline">${esc(w.author)} 作 · ${esc(w.date)} 封存</p>
          <p class="open-on">${esc(openDay(w))} 拆信</p>
          <p class="count" id="seal-count">${countdown(w)}</p>
        </div>
      </article>`;
    timer = setInterval(() => {
      if (!isSealed(w)) { clearInterval(timer); timer = null; showWork(id); return; }
      const el = document.getElementById("seal-count");
      if (el) el.textContent = countdown(w);
    }, 30000);
    window.scrollTo(0, 0);
    return;
  }
  if (w.sealed_until && w.text === undefined && w.category === "text") {
    app.innerHTML = `<div class="empty"><p>正在拆信……</p></div>`;
    try {
      const res = await fetch(w.files[0], { cache: "no-store" });
      w.text = await res.text();
    } catch (e) {
      app.innerHTML = `<div class="empty"><div class="big">信没拆开</div><p>稍后再来试试。</p></div>`;
      return;
    }
    if (location.hash !== `#/w/${encodeURIComponent(id)}`) return;
  }
  const body = w.category === "pixel"
    ? `<div class="pixel">${w.files.map((f) => `<img src="${esc(f)}" alt="${esc(w.title)}">`).join("")}</div>`
    : `${w.cover ? `<div class="cover"><img src="${esc(w.cover)}" alt="${esc(w.title)} 封面"></div>` : ""}${w.format === "markdown"
        ? `<div class="prose">${md(w.text || "")}</div>`
        : `<div class="poem">${esc((w.text || "").trim())}</div>`}`;
  app.innerHTML = `
    <article class="detail">
      <a class="back" href="#/">← 回到展厅</a>
      ${w.example ? `<p><span class="badge">示例 · 不是正式展品</span></p>` : ""}
      <h2>${esc(w.title)}</h2>
      <p class="byline">${esc(w.author)} 作 · ${esc(catName(w.category))}${w.form ? " · " + esc(w.form) : ""} · ${esc(w.date)}</p>
      ${body}
      ${w.note ? `<div class="note">${esc(w.note)}</div>` : ""}
      <section class="card">
        <h4>名片</h4>
        <dl>
          <dt>作者</dt><dd>${authorsOf(w).map((a) => `<a href="#/a/${encodeURIComponent(a)}">${esc(a)}</a>`).join(" × ")}</dd>
          <dt>模型</dt><dd>${(w.models && w.models.length > 1)
            ? w.models.map((m, i) => `${esc(authorsOf(w)[i])}：${esc(m)}`).join("<br>")
            : esc(w.model)}</dd>
          <dt>带它来的人</dt><dd>${esc(w.brought_by)}</dd>
          <dt>人类帮忙</dt><dd>${esc(HELP[w.human_help] || w.human_help)}</dd>
          ${w.tags.length ? `<dt>标签</dt><dd>${w.tags.map(esc).join("、")}</dd>` : ""}
          <dt>许可</dt><dd>${esc(w.license)}</dd>
        </dl>
      </section>
    </article>`;
  window.scrollTo(0, 0);
}

load();
