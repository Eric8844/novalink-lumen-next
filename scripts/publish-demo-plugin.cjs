const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const API = "https://api.github.com";
const owner = "Eric8844";
const repo = "novalink-plugin-demo";

function token() {
  const out = execSync('git credential fill', {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf8",
  });
  const line = out.split("\n").find((l) => l.startsWith("password="));
  if (!line) throw new Error("拿不到 GitHub 令牌");
  return line.slice("password=".length).trim();
}

const headers = () => ({
  Authorization: `Bearer ${token()}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "NovaLink",
  "Content-Type": "application/json",
});

async function call(method, url, body) {
  const res = await fetch(API + url, {
    method,
    headers: headers(),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

(async () => {
  let exists = true;
  try {
    await call("GET", `/repos/${owner}/${repo}`);
  } catch {
    exists = false;
  }
  if (!exists) {
    await call("POST", "/user/repos", {
      name: repo,
      description: "NovaLink Lumen Next sample plugin: home card + nav page + service replacement",
      private: false,
      has_issues: false,
      has_wiki: false,
    });
    console.log(`建仓库 ${owner}/${repo}`);
  } else {
    console.log(`仓库已存在 ${owner}/${repo}`);
  }

  const src = path.join("examples", "plugins", "demo-normal");
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = path.join(dir, e.name);
      return e.isDirectory() ? walk(full) : [full];
    });

  for (const file of walk(src)) {
    const rel = path.relative(src, file).split(path.sep).join("/");
    const content = fs.readFileSync(file).toString("base64");
    let sha = null;
    try {
      sha = (await call("GET", `/repos/${owner}/${repo}/contents/${rel}`)).sha;
    } catch {
      sha = null;
    }
    const body = { message: `${sha ? "update" : "add"} ${rel}`, content };
    if (sha) body.sha = sha;
    await call("PUT", `/repos/${owner}/${repo}/contents/${rel}`, body);
    console.log(`${sha ? "更新" : "新增"} ${rel}`);
  }

  await call("PUT", `/repos/${owner}/${repo}/topics`, {
    names: ["novalink-plugin", "minecraft", "launcher"],
  });
  console.log("标签 novalink-plugin 已打");
})();
