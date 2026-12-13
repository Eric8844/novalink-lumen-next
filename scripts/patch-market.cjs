const fs = require("fs");
const path = "src-tauri/src/plugin_market.rs";
let text = fs.readFileSync(path, "utf8");

const start = text.indexOf("pub async fn market(data_dir: &Path");
const end = text.indexOf("fn safe_rel(raw: &str) -> Option<String> {");
if (start < 0 || end < 0) throw new Error("markers");

const body = [
  "pub async fn market(data_dir: &Path, refresh: bool, query: Option<&str>) -> Result<Vec<MarketItem>, String> {",
  "    let cache = cache_path(data_dir, query);",
  "    if !refresh {",
  "        if let Ok(raw) = std::fs::read_to_string(&cache) {",
  "            if let Ok(parsed) = serde_json::from_str::<Cache>(&raw) {",
  "                if now_secs().saturating_sub(parsed.at) < CACHE_SECS {",
  "                    return Ok(parsed.items);",
  "                }",
  "            }",
  "        }",
  "    }",
  "",
  '    let client = reqwest::Client::builder()',
  "        .timeout(Duration::from_secs(24))",
  '        .user_agent("NovaLink-Lumen-Next")',
  "        .build()",
  '        .map_err(|e| format!("网络组件没起来：{e}"))?;',
  "",
  '    let word = query.unwrap_or("").trim();',
  "    let url = if word.is_empty() {",
  '        format!("https://api.github.com/search/repositories?q=topic:{TOPIC}&sort=stars&order=desc&per_page=24")',
  "    } else {",
  "        let encoded: String = word",
  "            .bytes()",
  "            .map(|b| {",
  "                let ch = b as char;",
  "                if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {",
  "                    ch.to_string()",
  "                } else {",
  '                    format!("%{b:02X}")',
  "                }",
  "            })",
  "            .collect();",
  "        format!(",
  '            "https://api.github.com/search/repositories?q={encoded}+topic:{TOPIC}&sort=stars&order=desc&per_page=30"',
  "        )",
  "    };",
  "",
  "    let (raw, _) = fetch_bytes(&client, &lines(&url))",
  "        .await",
  '        .map_err(|e| format!("插件市场这会儿连不上（{e}），检查网络后再试一次。"))?;',
  "    let reply: SearchReply =",
  '        serde_json::from_slice(&raw).map_err(|_| "插件市场返回的内容看不懂，过一会儿再试一次。".to_string())?;',
  "",
  "    let installed = installed_ids(data_dir);",
  "    let mut items: Vec<MarketItem> = Vec::new();",
  "    for repo in reply.items {",
  '        let manifest_url = format!("https://raw.githubusercontent.com/{}/HEAD/plugin.toml", repo.full_name);',
  "        // 一个仓库没有清单就跳过：市场里只放真的能装的。",
  "        let Ok((raw, label)) = fetch_bytes(&client, &lines(&manifest_url)).await else {",
  "            continue;",
  "        };",
  "        let Ok(text) = String::from_utf8(raw) else { continue };",
  "        let Ok(parsed) = toml::from_str::<MarketToml>(&text) else { continue };",
  "        items.push(MarketItem {",
  "            installed: installed.iter().any(|id| id == &parsed.plugin.id),",
  "            id: parsed.plugin.id,",
  "            name: parsed.plugin.name,",
  "            description: parsed.plugin.description.unwrap_or_default(),",
  "            repo: repo.full_name,",
  "            stars: repo.stargazers_count,",
  "            version: parsed.plugin.version,",
  "            icon: parsed.plugin.icon,",
  "            source: label,",
  "        });",
  "    }",
  "",
  "    items.sort_by(|a, b| b.stars.cmp(&a.stars));",
  "    if let Ok(raw) = serde_json::to_string(&Cache { at: now_secs(), items: items.clone() }) {",
  "        let _ = std::fs::write(&cache, raw);",
  "    }",
  "    Ok(items)",
  "}",
  "",
  "",
].join("\n");

text = text.slice(0, start) + body + text.slice(end);

// 去掉起草时留下的占位函数与未用结构。
const drop1 = text.indexOf("fn manifest_of_repo(");
if (drop1 >= 0) {
  const dropEnd = text.indexOf("pub async fn market(data_dir: &Path");
  text = text.slice(0, drop1) + text.slice(dropEnd);
}
const owned = text.indexOf("#[derive(Debug, Clone, Serialize, Deserialize)]\n#[serde(rename_all = \"camelCase\")]\nstruct MarketItemOwned");
if (owned >= 0) {
  const ownedEnd = text.indexOf("fn now_secs()");
  text = text.slice(0, owned) + text.slice(ownedEnd);
}

fs.writeFileSync(path, text);
console.log("market rewritten");
