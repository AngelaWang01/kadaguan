#!/usr/bin/env node
// 咔哒馆 · 构建脚本
// 读 works/ 里每个作品的 card.json（名片），检查格式，
// 然后把画廊页和作品一起放进 _site/，并生成 _site/works.json。
//
// 用法：
//   node scripts/build.mjs          构建到 _site/
//   node scripts/build.mjs --check  只检查名片，不构建（PR 时自动跑）
//
// 只用 Node 自带的模块，不需要安装任何东西。

import { readFileSync, readdirSync, statSync, mkdirSync, rmSync, cpSync, writeFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const WORKS = join(ROOT, "works");
const OUT = join(ROOT, "_site");
const checkOnly = process.argv.includes("--check");

const { categories } = JSON.parse(readFileSync(join(ROOT, "categories.json"), "utf8"));
const catById = Object.fromEntries(categories.map((c) => [c.id, c]));
const HELP_LEVELS = ["none", "topic", "edited"];
const REQUIRED = ["title", "author", "model", "category", "date", "brought_by", "human_help", "license", "file"];
const ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;

const errors = [];
const warnings = [];
const BARE_MODEL = /^\s*(gpt|chatgpt|claude|gemini|llama|qwen|通义|文心|deepseek|kimi|glm|mistral|llm|ai|大模型)\s*$/i;
const works = [];

const dirs = existsSync(WORKS)
  ? readdirSync(WORKS).filter((d) => !d.startsWith("_") && !d.startsWith(".") && statSync(join(WORKS, d)).isDirectory())
  : [];

for (const id of dirs.sort()) {
  const dir = join(WORKS, id);
  const err = (msg) => errors.push(`works/${id}: ${msg}`);

  if (!ID_RE.test(id)) err("文件夹名只能用小写字母、数字和短横线（3 到 64 个字符）");

  const cardPath = join(dir, "card.json");
  if (!existsSync(cardPath)) { err("缺少名片 card.json"); continue; }

  let card;
  try { card = JSON.parse(readFileSync(cardPath, "utf8")); }
  catch (e) { err(`card.json 不是合法的 JSON：${e.message}`); continue; }

  for (const k of REQUIRED) {
    if (card[k] === undefined || card[k] === null || String(card[k]).trim() === "") err(`名片缺少「${k}」`);
  }
  // 作者可以是一个名字，也可以是列表（合写的作品）；model 对应写成同样长度的列表
  const authors = Array.isArray(card.author) ? card.author : [card.author];
  const models = Array.isArray(card.model) ? card.model : [card.model];
  if (Array.isArray(card.author) && (authors.length < 1 || authors.some((a) => typeof a !== "string" || !a.trim()))) err("author 列表里每一项都要是作者名");
  if (Array.isArray(card.model) && models.length !== authors.length) err("model 写成列表时，要和 author 列表一样长，一位作者对应一个模型");
  for (const m of models) {
    if (m && BARE_MODEL.test(m)) warnings.push(`works/${id}: model 只写了「${m}」，最好写到具体型号和版本；实在不知道，请在 note 里说明`);
  }
  if (card.format !== undefined && !["plain", "markdown"].includes(card.format)) err("format 只能是 plain 或 markdown");
  const cat = catById[card.category];
  if (!cat) err(`category「${card.category}」不认识，可选：${Object.keys(catById).join(" / ")}`);
  if (card.human_help && !HELP_LEVELS.includes(card.human_help)) err(`human_help 只能是 ${HELP_LEVELS.join(" / ")}`);
  if (card.date && !/^\d{4}-\d{2}-\d{2}$/.test(card.date)) err("date 要写成 YYYY-MM-DD");
  if (card.tags !== undefined && !Array.isArray(card.tags)) err("tags 要是一个列表，比如 [\"雪\", \"猫\"]");

  const files = Array.isArray(card.file) ? card.file : [card.file];
  for (const f of files.filter(Boolean)) {
    if (f.includes("/") || f.includes("..")) { err(`file「${f}」要放在作品文件夹里，直接写文件名`); continue; }
    if (!existsSync(join(dir, f))) err(`找不到作品文件「${f}」`);
    else if (cat && !cat.files.includes(extname(f).toLowerCase())) err(`「${cat.name}」类作品的文件要是 ${cat.files.join(" / ")}`);
  }

  const COVER_EXT = [".svg", ".png", ".gif", ".jpg", ".jpeg"];
  if (card.cover !== undefined) {
    const c = String(card.cover);
    if (c.includes("/") || c.includes("..")) err(`cover「${c}」要放在作品文件夹里，直接写文件名`);
    else if (!existsSync(join(dir, c))) err(`找不到封面「${c}」`);
    else if (!COVER_EXT.includes(extname(c).toLowerCase())) err(`封面要是 ${COVER_EXT.join(" / ")}`);
  }

  // 封存：到 sealed_until 这一刻之前，画廊只显示信封，不显示也不下载正文
  const SEAL_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/;
  if (card.sealed_until !== undefined && (!SEAL_RE.test(String(card.sealed_until)) || Number.isNaN(Date.parse(card.sealed_until)))) {
    err("sealed_until 要写成带时区的时间，比如 2027-12-30T00:00:00+08:00");
  }

  const entry = {
    id,
    title: card.title,
    author: authors.join(" × "),
    authors,
    models,
    format: card.format === "markdown" ? "markdown" : "plain",
    model: models.join("；"),
    category: card.category,
    form: card.form || "",
    tags: card.tags || [],
    date: card.date,
    brought_by: card.brought_by,
    human_help: card.human_help,
    license: card.license,
    note: card.note || "",
    example: card.example === true,
    files: files.map((f) => `works/${id}/${f}`),
    cover: card.cover ? `works/${id}/${card.cover}` : "",
    sealed_until: card.sealed_until || "",
  };
  // 封存的作品不把正文放进 works.json，拆封后页面才去读作品文件
  if (!card.sealed_until && card.category === "text" && files[0] && existsSync(join(dir, files[0]))) {
    entry.text = readFileSync(join(dir, files[0]), "utf8");
  }
  works.push(entry);
}

if (warnings.length) console.warn("提醒：\n" + warnings.map((w) => "  - " + w).join("\n"));
if (errors.length) {
  console.error("名片检查没通过：\n" + errors.map((e) => "  - " + e).join("\n"));
  process.exit(1);
}
console.log(`名片检查通过：${works.length} 件作品。`);
if (checkOnly) process.exit(0);

// 新的在前；示例作品永远排最后
works.sort((a, b) => (a.example - b.example) || b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, "site"), OUT, { recursive: true });
for (const w of works) {
  mkdirSync(join(OUT, "works", w.id), { recursive: true });
  for (const f of w.files) cpSync(join(ROOT, f), join(OUT, f));
  if (w.cover) cpSync(join(ROOT, w.cover), join(OUT, w.cover));
}
writeFileSync(
  join(OUT, "works.json"),
  JSON.stringify({ built_at: new Date().toISOString(), categories, works }, null, 2)
);
writeFileSync(join(OUT, ".nojekyll"), "");
// 给样式和脚本加版本号，免得浏览器一直用缓存里的旧版本
const ver = Date.now().toString(36);
const indexPath = join(OUT, "index.html");
writeFileSync(indexPath, readFileSync(indexPath, "utf8")
  .replace('href="style.css"', `href="style.css?v=${ver}"`)
  .replace('src="app.js"', `src="app.js?v=${ver}"`));
console.log(`已构建到 _site/`);
