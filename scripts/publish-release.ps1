param(
  [Parameter(Mandatory = $true)][string]$Version,
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$NotesPath
)

$ErrorActionPreference = "Stop"

# Token comes from git credential manager; the script never stores it.
$credInput = "protocol=https`nhost=github.com`nusername=Eric8844`n`n"
$token = ($credInput | git credential fill 2>$null | Select-String "^password=" | ForEach-Object { $_.Line.Substring(9) })
if (-not $token) { throw "no github token from git credential manager" }

$repo = "Eric8844/novalink-lumen-next"
$tag = "v$Version"
$headers = @{
  Authorization          = "token $token"
  Accept                 = "application/vnd.github+json"
  "User-Agent"           = "novalink-lumen-next"
}

if (-not $NotesPath) { $NotesPath = "scripts/release-$Version.md" }
if (-not (Test-Path $NotesPath)) { throw "notes file missing: $NotesPath" }
$notes = (Get-Content $NotesPath -Raw -Encoding UTF8).Trim()
if (-not (Test-Path $Installer)) { throw "installer missing: $Installer" }
$asset = Get-Item $Installer

$existing = $null
try {
  $existing = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/tags/$tag" -Headers $headers
} catch { $existing = $null }

$body = @{
  tag_name         = $tag
  target_commitish = "main"
  name           = "NovaLink Lumen Next $tag"
  body           = $notes
  draft          = $false
  prerelease     = $false
} | ConvertTo-Json -Depth 6

if ($existing) {
  Write-Host "release $tag exists, updating notes"
  $release = Invoke-RestMethod -Method Patch -Uri $existing.url -Headers $headers -ContentType "application/json; charset=utf-8" -Body $body
} else {
  Write-Host "creating release $tag"
  $release = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$repo/releases" -Headers $headers -ContentType "application/json; charset=utf-8" -Body $body
}

$uploadUrl = "https://uploads.github.com/repos/$repo/releases/$($release.id)/assets?name=$([uri]::EscapeDataString($asset.Name))"
$assetBytes = [System.IO.File]::ReadAllBytes($asset.FullName)

# 同名资产已经在的，先删掉再传，否则会撞名或留下旧包。
# GitHub 上传时会把文件名里的空格换成点，所以两种写法都算同名。
$targetName = $asset.Name -replace " ", "."
$old = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/$($release.id)/assets" -Headers $headers
foreach ($a in @($old)) {
  if ($a -and ($a.name -eq $asset.Name -or $a.name -eq $targetName)) {
    Write-Host "removing old asset $($a.name) ($($a.size) bytes)"
    Invoke-RestMethod -Method Delete -Uri $a.url -Headers $headers | Out-Null
  }
}

Write-Host "uploading $($asset.Name) ($($assetBytes.Length) bytes)"
$uploaded = Invoke-RestMethod -Method Post -Uri $uploadUrl -Headers $headers -ContentType "application/octet-stream" -Body $assetBytes

Write-Host "done: $($release.html_url)"
Write-Host "asset: $($uploaded.browser_download_url)"
