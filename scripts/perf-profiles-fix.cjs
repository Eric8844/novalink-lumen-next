const fs = require("fs");

let a = fs.readFileSync("src-tauri/src/auth.rs", "utf8");

// 离线账号
a = a.replace(
  [
    "        name: name.to_string(),",
    "        uuid: account::offline_uuid(name),",
    "        access_token: String::new(),",
    "        client_token: String::new(),",
    "        skin: None,",
    "        slim: false,",
    "    })",
  ].join("\n"),
  [
    "        name: name.to_string(),",
    "        uuid: account::offline_uuid(name),",
    "        access_token: String::new(),",
    "        client_token: String::new(),",
    "        skin: None,",
    "        slim: false,",
    "        profiles: Vec::new(),",
    "        picked: None,",
    "    })",
  ].join("\n"),
);

// 正版账号
a = a.replace(
  [
    "        access_token: access,",
    "        client_token: String::new(),",
    "        skin,",
  ].join("\n"),
  [
    "        access_token: access,",
    "        client_token: String::new(),",
    "        skin,",
  ].join("\n"),
);
fs.writeFileSync("src-tauri/src/auth.rs", a, "utf8");

let m = fs.readFileSync("src-tauri/src/lib.rs", "utf8");
m = m.replace(
  "let _ = accounts::set_skin_data(&hub.data_dir, &picked.id, &data, slim);\n            }\n        }\n    }\n    build_env(hub).await",
  "let _ = accounts::set_skin_data(&hub.data_dir, &picked.id, &data, Some(slim));\n            }\n        }\n    }\n    build_env(hub).await",
);
fs.writeFileSync("src-tauri/src/lib.rs", m, "utf8");
console.log("fixed");
