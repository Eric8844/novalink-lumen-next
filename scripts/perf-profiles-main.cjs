const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");

/* 1) 换角色 + 拉角色列表 */
if (!m.includes("async function pickProfile(")) {
  m = m.replace(
    "async function renameAccount(id: string): Promise<void> {",
    [
      "async function pickProfile(id: string, uuid: string): Promise<void> {",
      "  accountBusyNote(id);",
      "  try {",
      "    const env = await core.accountPick(id, uuid);",
      '    await afterAccountChange(env, "角色换好了");',
      "    if (store.login) paintLogin();",
      "  } catch (err) {",
      '    toast(friendly(err, "没换成，再点一次试试。"), "warn");',
      "  } finally {",
      "    accountBusyNote(null);",
      "  }",
      "}",
      "",
      "/**",
      " * 多角色号第一次点开账号卡时去服务器查角色与皮肤，查过就写回账号里，",
      " * 下次打开不用再等。只有一条角色（普通号）时什么都不做。",
      " */",
      "async function ensureProfiles(): Promise<void> {",
      "  const current = store.env?.account;",
      '  if (!current || current.kind === "offline") return;',
      "  if (profileFetched.has(current.id)) return;",
      "  profileFetched.add(current.id);",
      "  try {",
      "    const list = await core.accountProfiles(current.id);",
      "    const row = (store.accounts ?? []).find((a) => a.id === current.id);",
      "    if (row) row.profiles = list;",
      '    if (store.view === "settings" && store.setTab === "account") {',
      '      patchBlocks(panelEl, { accounts: accountsSection(store) });',
      "    }",
      "  } catch {",
      "    // 查角色只是锦上添花：失败就保持单角色显示，不打扰人",
      "    profileFetched.delete(current.id);",
      "  }",
      "}",
      "",
      "const profileFetched = new Set<string>();",
      "",
      "async function renameAccount(id: string): Promise<void> {",
    ].join("\n"),
  );
}

/* 2) click 分支 */
if (!m.includes('case "account-profile":')) {
  m = m.replace(
    '    case "account-switch":',
    [
      '    case "account-profile": {',
      '      const id = d.id ?? "";',
      '      const uuid = d.uuid ?? "";',
      '      if (id && uuid) void pickProfile(id, uuid);',
      "      break;",
      "    }",
      '    case "account-switch":',
    ].join("\n"),
  );
}

/* 3) 进账号页时补齐角色 */
if (!m.includes("void ensureProfiles();")) {
  m = m.replace(
    "  patchBlocks(panelEl, { setbody: settingsBody(store) });",
    "  patchBlocks(panelEl, { setbody: settingsBody(store) });\n  if (tab === \"account\") void ensureProfiles();",
  );
}

fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: 角色切换");
