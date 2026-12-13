const fs = require("fs");

/* ---------------- core.ts ---------------- */
let c = fs.readFileSync("src/core.ts", "utf8");

if (!c.includes("accountProfiles(")) {
  c = c.replace(
    "  accountSwitch(id: string): Promise<Env>;",
    [
      "  accountSwitch(id: string): Promise<Env>;",
      "  /** 这个账号下的全部角色（LittleSkin / 正版多角色号才有） */",
      "  accountProfiles(id: string): Promise<Profile[]>;",
      "  /** 在这个账号下换一个角色，名字和皮肤一起换 */",
      "  accountPick(id: string, uuid: string): Promise<Env>;",
    ].join("\n"),
  );
}

if (!c.includes("async accountProfiles(")) {
  c = c.replace(
    "  async accountSwitch(id: string): Promise<Env> {",
    [
      "  async accountProfiles(id: string): Promise<Profile[]> {",
      "    const one = this.envState.account;",
      "    if (!one || one.id !== id) return [];",
      "    return one.profiles ?? [];",
      "  }",
      "",
      "  async accountPick(id: string, uuid: string): Promise<Env> {",
      "    const one = this.envState.account;",
      "    if (!one || one.id !== id) return { ...this.envState };",
      "    const target = (one.profiles ?? []).find((p) => p.uuid === uuid);",
      "    if (target) {",
      "      one.name = target.name;",
      "      one.uuid = target.uuid;",
      "      one.skin = target.skin;",
      "      one.slim = target.slim;",
      "      one.pickedProfile = target.uuid;",
      "    }",
      "    return { ...this.envState };",
      "  }",
      "",
      "  async accountSwitch(id: string): Promise<Env> {",
    ].join("\n"),
  );
}

if (!c.includes("lumen_account_profiles")) {
  c = c.replace(
    '  accountSwitch(id: string): Promise<Env> {\n    return this.invoke("lumen_account_switch", { id });\n  }',
    [
      "  accountSwitch(id: string): Promise<Env> {",
      '    return this.invoke("lumen_account_switch", { id });',
      "  }",
      "",
      "  accountProfiles(id: string): Promise<Profile[]> {",
      '    return this.invoke("lumen_account_profiles", { id });',
      "  }",
      "",
      "  accountPick(id: string, uuid: string): Promise<Env> {",
      '    return this.invoke("lumen_account_pick", { id, uuid });',
      "  }",
    ].join("\n"),
  );
}
fs.writeFileSync("src/core.ts", c, "utf8");

/* ---------------- views.ts: 角色小标签 ---------------- */
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("acct-roles")) {
  v = v.replace(
    "      <span class=\"acct-main\">\n        <b>${esc(a.name)}${isCurrent ? `<span class=\"acct-now\">当前</span>` : \"\"}</b>\n        <small>${note}</small>\n      </span>",
    [
      '      <span class="acct-main">',
      '        <b>${esc(a.name)}${isCurrent ? `<span class="acct-now">当前</span>` : ""}</b>',
      "        <small>${note}</small>",
      "      </span>",
      "${(a.profiles ?? []).length > 1",
      '        ? `<div class="acct-roles">${(a.profiles ?? [])',
      '            .map((p) =>',
      '              `<button class="role${p.uuid === a.uuid ? " is-on" : ""}" data-act="account-profile" data-id="${esc(a.id)}" data-uuid="${esc(p.uuid)}" title="${esc(p.name)}">${p.skin ? `<span class="role-face" style="${skinFaceStyle(p.skin)}"></span>` : ""}${esc(p.name)}</button>`,',
      '            )',
      '            .join("")}</div>`',
      '        : ""}',
    ].join("\n"),
  );
  console.log("views.ts: 角色标签");
}
fs.writeFileSync("src/views.ts", v, "utf8");
