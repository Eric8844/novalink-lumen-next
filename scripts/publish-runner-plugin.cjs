const https = require("https");
const fs = require("fs");
const path = require("path");

const TOKEN = process.env.GH_TOKEN;
const OWNER = "Eric8844";
const PLUGIN_DIR = "E:\\NovaLink 软件系列\\ovalink-plugin-runner-tmp";

async function api(method, urlPath, body, type = "application/json") {
  const res = await fetch(`https://api.github.com${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "novalink-publisher",
      ...(body ? { "Content-Type": type } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error(`${method} ${urlPath} → ${res.status} ${text.slice(0, 200)}`);
  return data;
}

(async () => {
  if (!TOKEN) throw new Error("缺 GH_TOKEN");

  for (const repo of ["novalink-plugin-demo", "novalink-plugin-recorder"]) {
    try {
      await api("PUT", `/repos/${OWNER}/${repo}/topics`, { names: [] });
      console.log(`下架 ${repo}: topic 已清空`);
    } catch (e) {
      console.log(`下架 ${repo} 失败: ${e.message}`);
    }
  }

  const runner = "novalink-plugin-runner";
  let repo = null;
  try {
    repo = await api("GET", `/repos/${OWNER}/${runner}`);
    console.log(`仓库已存在: ${repo.html_url}`);
  } catch {
    repo = await api("POST", "/user/repos", {
      name: runner,
      description: "NovaLink Lumen Next 插件：让主页的角色 3D 模型一直奔跑",
      private: false,
      has_issues: true,
    });
    console.log(`建仓库: ${repo.html_url}`);
  }

  const dir = "E:\\NovaLink 软件系列\\novalink-plugin-runner";
  for (const [file, repoPath] of [
    ["plugin.toml", "plugin.toml"],
    ["index.js", "index.js"],
    ["ui.css", "ui.css"],
  ]) {
    const content = fs.readFileSync(path.join(dir, file));
    let sha;
    try {
      const existing = await api("GET", `/repos/${OWNER}/${runner}/contents/${repoPath}`);
      sha = existing.sha;
    } catch {
      sha = undefined;
    }
    const payload = {
      message: sha ? `update ${file}` : `add ${file}`,
      content: content.toString("base64"),
      branch: "main",
      ...(sha ? { sha } : {}),
    };
    if (!sha) {
      const meta = await api("GET", `/repos/${OWNER}/${runner}`);
      if (!meta.default_branch) throw new Error("仓库没有默认分支");
    }
    await api("PUT", `/repos/${OWNER}/${runner}/contents/${repoPath}`, payload);
    console.log(`上传 ${file} (${content.length} B)`);
  }

  await api("PUT", `/repos/${OWNER}/${runner}/topics`, { names: ["novalink-plugin"] });
  console.log("topic novalink-plugin 已打");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
