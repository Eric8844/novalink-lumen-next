use std::time::Instant;

#[tokio::main]
async fn main() {
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap();

    for (name, url) in [
        ("token", "https://login.live.com/oauth20_token.srf"),
        ("authorize", "https://login.live.com/oauth20_authorize.srf"),
        ("xbl", "https://user.auth.xboxlive.com/user/authenticate"),
        ("xsts", "https://xsts.auth.xboxlive.com/xsts/authorize"),
        ("mc", "https://api.minecraftservices.com/minecraft/profile"),
    ] {
        let started = Instant::now();
        let res = client.get(url).send().await;
        match res {
            Ok(r) => println!("{name}: status {} in {:?}", r.status(), started.elapsed()),
            Err(e) => println!("{name}: ERR {e} in {:?}", started.elapsed()),
        }
    }

    let started = Instant::now();
    let res = client
        .post("https://login.live.com/oauth20_token.srf")
        .form(&[
            ("client_id", "00000000402b5328"),
            ("code", "FAKE"),
            ("grant_type", "authorization_code"),
            ("redirect_uri", "https://login.live.com/oauth20_desktop.srf"),
            ("scope", "service::user.auth.xboxlive.com::MBI_SSL"),
        ])
        .send()
        .await;
    match res {
        Ok(r) => {
            let status = r.status();
            let text = r.text().await.unwrap_or_default();
            println!("tokenPOST: {status} in {:?} :: {}", started.elapsed(), &text[..text.len().min(180)]);
        }
        Err(e) => println!("tokenPOST: ERR {e} in {:?}", started.elapsed()),
    }
}
