$ErrorActionPreference = "Stop"

# Token comes from git credential manager; nothing is stored here.
$credInput = "protocol=https`nhost=github.com`nusername=Eric8844`n`n"
$token = ($credInput | git credential fill 2>$null | Select-String "^password=" | ForEach-Object { $_.Line.Substring(9) })
if (-not $token) { throw "no github token" }

$repo = "Eric8844/novalink-lumen-next"
$tag = "v0.1.3"
$headers = @{
  Authorization = "token $token"
  Accept = "application/vnd.github+json"
  "User-Agent" = "novalink-lumen-next"
}

$rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/tags/$tag" -Headers $headers
$assets = @(Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/$($rel.id)/assets" -Headers $headers | Where-Object { $_ -and $_.name })

$zip = "E:\NovaLink 软件系列\release\NovaLink.Lumen.Next_0.1.3_source.zip"
$zipName = "NovaLink.Lumen.Next_0.1.3_source.zip"

$exists = $assets | Where-Object { $_.name -eq $zipName }
if ($exists) {
  Write-Host "removing previous source asset $($exists.name)"
  Invoke-RestMethod -Method Delete -Uri $exists.url -Headers $headers | Out-Null
}

$bytes = [System.IO.File]::ReadAllBytes($zip)
Write-Host "uploading $zipName ($($bytes.Length) bytes)"
$uploadUrl = "https://uploads.github.com/repos/$repo/releases/$($rel.id)/assets?name=$([uri]::EscapeDataString($zipName))"
$uploaded = Invoke-RestMethod -Method Post -Uri $uploadUrl -Headers $headers -ContentType "application/octet-stream" -Body $bytes
Write-Host "asset: $($uploaded.browser_download_url)"

# 说明里补上源码包的位置
$notes = (Get-Content "E:\NovaLink 软件系列\novalink-lumen-next\scripts\release-0.1.3.md" -Raw -Encoding UTF8).Trim()
if (-not $notes.Contains("源码包")) {
  $notes = $notes + "`n`n## 源码包`n`n`"NovaLink.Lumen.Next_0.1.3_source.zip`" 是这个版本的完整源码（已排除依赖和构建产物），解压后 ``pnpm install && pnpm tauri build`` 即可。"
}
$patch = @{
  tag_name = $tag
  name = "NovaLink Lumen Next $tag"
  body = $notes
  draft = $false
  prerelease = $false
} | ConvertTo-Json -Depth 6
$rel2 = Invoke-RestMethod -Method Patch -Uri $rel.url -Headers $headers -ContentType "application/json; charset=utf-8" -Body $patch
Write-Host "notes chars: $($rel2.body.Length)"
Write-Host "done: $($rel2.html_url)"
