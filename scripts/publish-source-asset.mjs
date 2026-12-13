// 把源码包传成 release 的第二个资产，并在说明里补一段。
// 用法：node --use-system-ca scripts/publish-source-asset.mjs --tag v0.1.4 --zip <path> --notes <md>
// token 由调用方从 git credential 取出来放进 GH_TOKEN，不落盘。
import fs from "node:fs";
import path from "node:path";

const token = process.env.GH_TOKEN;
if (!token) {
  console.error("GH_TOKEN missing");
  process.exit(1);
}

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const repo = "Eric8844/novalink-lumen-next";
const tag = arg("tag", "v0.1.4");
const zip = arg("zip", `E:\\NovaLink 软件系列\\release\\NovaLink.Lumen.Next_${tag.slice(1)}_source.zip`);
const notesPath = arg("notes", `scripts/release-${tag.slice(1)}.md`);
const zipName = path.basename(zip);

const api = "https://api.github.com";
const headers = {
  Authorization: `token ${token}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "novalink-lumen-next",
};

const rel = await (await fetch(`${api}/repos/${repo}/releases/tags/${tag}`, { headers })).json();
if (!rel || !rel.id) {
  console.error("release not found:", tag);
  process.exit(1);
}
const assetsRaw = await (await fetch(`${api}/repos/${repo}/releases/${rel.id}/assets`, { headers })).json();
const list = Array.isArray(assetsRaw) ? assetsRaw : [];

const old = list.find((a) => a.name === zipName);
if (old) {
  console.log("removing previous source asset", old.name);
  await fetch(`${api}/repos/${repo}/releases/assets/${old.id}`, { method: "DELETE", headers });
}

const bytes = fs.readFileSync(zip);
console.log(`uploading ${zipName} (${bytes.length} bytes)`);
const up = await fetch(
  `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(zipName)}`,
  { method: "POST", headers: { ...headers, "Content-Type": "application/octet-stream" }, body: bytes },
);
const uploaded = await up.json();
if (!up.ok) {
  console.error("upload failed", up.status, JSON.stringify(uploaded).slice(0, 300));
  process.exit(1);
}
console.log("asset:", uploaded.browser_download_url);

const notes = fs.readFileSync(notesPath, "utf8").trim();
const withSource = notes.includes("源码包")
  ? notes
  : `${notes}\n\n## 源码包\n\n\`${zipName}\` 是这个版本的完整源码（已排除依赖与构建产物），解压后 \`pnpm install\` + \`pnpm tauri build\` 即可。`;

const patched = await (
  await fetch(`${api}/repos/${repo}/releases/${rel.id}`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ tag_name: tag, name: `NovaLink Lumen Next ${tag}`, body: withSource, draft: false, prerelease: false }),
  })
).json();
console.log("notes chars:", patched.body?.length, "url:", patched.html_url);
