#requires -Version 5.1
<#
.SYNOPSIS
  把一个插件目录发布成 GitHub 上的公开仓库，并打上插件市场认的 topic。

.DESCRIPTION
  一条命令干完：git init / 提交 / 打 tag / 推送 / 用 GitHub API 打 topic。
  仓库根必须已经有 plugin.json（市场就是靠它认出这是「nova-link 插件」。

  token 只从环境变量 GH_TOKEN 读，不落盘、不写进 .git/config：
  推送时用一次性 http.extraheader 带上去，脚本结束就没了。

.PARAMETER PluginDir
  插件目录。默认是启动器仓库旁边的 novalink-plugin-recorder。

.PARAMETER Repo
  owner/name。默认 eric8844/novalink-plugin-recorder。

.EXAMPLE
  $env:GH_TOKEN = 'ghp_...'
  .\scripts\publish-plugin.ps1
#>
[CmdletBinding()]
param(
  [string]$PluginDir = (Join-Path $PSScriptRoot '..\..\novalink-plugin-recorder'),
  [string]$Repo = 'Eric8844/novalink-plugin-recorder',
  [string]$Branch = 'main',
  [string]$Topic = 'novalink-plugin',
  [string]$Token = $env:GH_TOKEN,
  [string]$GitUserName = 'Eric8844',
  [string]$GitUserEmail = ''
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Text) {
  Write-Host "==> $Text" -ForegroundColor Cyan
}

function Invoke-GitHub([string]$Method, [string]$Path, $Body) {
  $headers = @{
    Authorization          = "token $Token"
    Accept                 = 'application/vnd.github+json'
    'User-Agent'           = 'novalink-publish'
    'X-GitHub-Api-Version' = '2022-11-28'
  }
  $uri = "https://api.github.com$Path"
  if ($null -eq $Body) {
    return Invoke-RestMethod -Method $Method -Uri $uri -Headers $headers
  }
  $json = $Body | ConvertTo-Json -Depth 6 -Compress
  return Invoke-RestMethod -Method $Method -Uri $uri -Headers $headers -Body $json -ContentType 'application/json'
}

# --- 前置检查 -------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($Token)) {
  throw "缺凭据：先给一个 GitHub token，再跑这条命令。`n  `$env:GH_TOKEN = 'ghp_xxx'`n  .\scripts\publish-plugin.ps1`n`n需要的权限：repo（建仓库、推代码）+ 仓库的 Administration 写（改 topic）。"
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$dir = (Resolve-Path -LiteralPath $PluginDir).Path
$manifestPath = Join-Path $dir 'plugin.json'
if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "这个目录的根上没有 plugin.json：$dir`n插件市场只认仓库根上的 plugin.json。"
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]::IsNullOrWhiteSpace($manifest.id)) {
  throw 'plugin.json 里没有 id。'
}
$version = $manifest.version
if ([string]::IsNullOrWhiteSpace($version)) {
  $version = '0.0.0'
}
$tag = "v$version"
if ([string]::IsNullOrWhiteSpace($GitUserEmail)) {
  $GitUserEmail = "$GitUserName@users.noreply.github.com"
}

Write-Step "插件：$($manifest.name)（$($manifest.id)）版本 $version"

# --- 本地仓库 -------------------------------------------------------------
if (-not (Test-Path -LiteralPath (Join-Path $dir '.git'))) {
  Write-Step '初始化本地仓库'
  git -C $dir init | Out-Null
  git -C $dir symbolic-ref HEAD "refs/heads/$Branch"
}
git -C $dir config user.name $GitUserName
git -C $dir config user.email $GitUserEmail

# 这类项目一定会有的垃圾，别让它们进仓库
$ignore = Join-Path $dir '.gitignore'
if (-not (Test-Path -LiteralPath $ignore)) {
  Set-Content -LiteralPath $ignore -Encoding UTF8 -Value @(
    'node_modules/',
    'dist/',
    '.DS_Store',
    'Thumbs.db',
    '*.log'
  )
}

Write-Step '提交'
git -C $dir add -A
$dirty = git -C $dir status --porcelain
if ([string]::IsNullOrWhiteSpace($dirty)) {
  Write-Host '    没有新改动，直接推现有的。'
} else {
  git -C $dir commit -m "release: $($manifest.name) $version" | Out-Null
}

$existing = git -C $dir tag --list $tag
if ([string]::IsNullOrWhiteSpace($existing)) {
  git -C $dir tag -a $tag -m "$($manifest.name) $version"
  Write-Host "    打了 tag $tag"
}

# --- GitHub 仓库 ----------------------------------------------------------
$owner, $name = $Repo.Split('/', 2)
if (-not $name) {
  throw "仓库要写成 owner/name 的形式，现在是：$Repo"
}

try {
  Invoke-GitHub 'GET' "/repos/$owner/$name" $null | Out-Null
  Write-Step "仓库已存在：https://github.com/$owner/$name"
} catch {
  Write-Step "创建公开仓库 $owner/$name"
  $body = @{
    name        = $name
    description = $manifest.description
    private     = $false
    has_issues  = $true
    has_wiki    = $false
  }
  Invoke-GitHub 'POST' '/user/repos' $body | Out-Null
}

# --- 推送 ----------------------------------------------------------------
# 用一次性的 Authorization 头推，token 不进 .git/config 也不进命令行历史
$basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$Token"))
$remote = "https://github.com/$owner/$name.git"
$auth = "http.https://github.com/.extraheader=AUTHORIZATION: basic $basic"

function Push-Git([string]$Ref) {
  # 网络抖动是常态：连不上就退一步、再来一次，三次还不行才认输。
  # 这里临时把 ErrorActionPreference 放软，否则 git 打到 stderr 的进度行会被当成致命错误。
  for ($i = 1; $i -le 3; $i++) {
    $ErrorActionPreference = 'Continue'
    git -C $dir -c credential.helper= -c http.version=HTTP/1.1 -c $auth push $remote $Ref 2>&1 |
      ForEach-Object { Write-Host "    $_" }
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -eq 0) { return }
    Write-Host "    第 $i 次没推上去（退出码 $code），等一会儿重试。" -ForegroundColor DarkYellow
    Start-Sleep -Seconds (4 * $i)
  }
  throw "推送 $Ref 失败。检查网络能不能连 github.com:443，或者换个 token 再试。"
}

Write-Step "推送到 https://github.com/$owner/$name"
Push-Git "refs/heads/$($Branch):refs/heads/$Branch"
Push-Git "refs/tags/$($tag):refs/tags/$tag"

# --- topic：市场就是按它搜的 ----------------------------------------------
Write-Step "打 topic：$Topic"
$topics = @{
  names = @($Topic, 'minecraft', 'recorder', 'novalink')
}
Invoke-GitHub 'PUT' "/repos/$owner/$name/topics" $topics | Out-Null

$info = Invoke-GitHub 'GET' "/repos/$owner/$name" $null
Write-Host ''
Write-Host "仓库：$($info.html_url)"
Write-Host "版本：$tag    topic：$($info.topics -join ', ')"
Write-Host '装法：启动器 → 插件市场 → 搜插件名 → 一键安装'
