// 把「奔跑吧，角色 1.1」推到 GitHub 仓库：Eric8844/novalink-plugin-runner
// 用 git credential 里存的 token；把仓库里的文件逐个 PUT 过去，再补上插件市场要的 topic。
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const REPO = "Eric8844/novalink-plugin-runner";
const DIR = path.resolve("../novalink-plugin-runner");
const BRANCH = "main";

function token() {
  const out = execSync("git credential fill", {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
  });
  const m = out.match(/password=(.+)/);
  if (!m) throw new Error("没找到 GitHub token");
  return m[1].trim();
}

const TOKEN = token();
const headers = {
  Authorization: `Bearer ${TOKEN}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "NovaLink-Hub",
  "X-GitHub-Api-Version": "2022-11-28",
};

async function api(method, url, body) {
  const res = await fetch(`https://api.github.com${url}`, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

const FILES = ["plugin.toml", "index.js", "ui.css", "ui.js", "icon.svg", "README.md", "host.d.ts"];

async function shaOf(file) {
  const got = await api("GET", `/repos/${REPO}/contents/${file}?ref=${BRANCH}`);
  if (got.status === 200 && got.json?.sha) return got.json.sha;
  return null;
}

(async () => {
  const repo = await api("GET", `/repos/${REPO}`);
  console.log("仓库：", repo.status, repo.json?.full_name ?? repo.text.slice(0, 120));

  for (const file of FILES) {
    const full = path.join(DIR, file);
    if (!fs.existsSync(full)) {
      console.log(`跳过（本地没有）：${file}`);
      continue;
    }
    const content = fs.readFileSync(full);
    const sha = await shaOf(file);
    const put = await api("PUT", `/repos/${REPO}/contents/${file}`, {
      message: `runner 1.1: ${file}`,
      content: content.toString("base64"),
      branch: BRANCH,
      ...(sha ? { sha } : {}),
    });
    console.log(`${file}：`, put.status, put.status >= 200 && put.status < 300 ? "ok" : put.text.slice(0, 160));
  }

  // 市场按 topic 搜仓库，没这个标识就搜不到
  const topics = await api("PUT", `/repos/${REPO}/topics`, { names: ["novalink-plugin", "minecraft", "launcher-plugin"] });
  console.log("topic：", topics.status);

  const check = await api("GET", `/repos/${REPO}/contents/plugin.toml?ref=${BRANCH}`);
  if (check.status === 200) {
    const raw = Buffer.from(check.json.content, "base64").toString("utf8");
    console.log("远端 plugin.toml 版本：", /version\s*=\s*"([^"]+)"/.exec(raw)?.[1]);
  }
})();
