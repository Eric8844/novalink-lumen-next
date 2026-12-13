param([string]$Version = "0.1.4")

$ErrorActionPreference = "Stop"

# ASCII only: PowerShell 5.1 reads BOM-less scripts as ANSI and would mangle CJK paths.
$root = Split-Path -Parent $PSScriptRoot
$releaseRoot = Join-Path (Split-Path -Parent $root) "release"
$out = Join-Path $releaseRoot "novalink-lumen-next-$Version"
$installer = Join-Path $root "src-tauri\target\release\bundle\nsis\NovaLink Lumen Next_${Version}_x64-setup.exe"

if (!(Test-Path $installer)) {
  throw "installer missing: $installer"
}

if (Test-Path $out) {
  Remove-Item $out -Recurse -Force
}
New-Item -ItemType Directory -Path $out | Out-Null

# /XD matches directory names at any depth, so src-tauri\target and any nested node_modules stay out.
$rc = Start-Process robocopy -ArgumentList @(
  "`"$root`"", "`"$out`"", "/E",
  "/XD", "node_modules", "dist", "target", ".git", ".vite", "userdata", "artifacts",
  "/XF", "*.log",
  "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
) -Wait -PassThru -NoNewWindow
if ($rc.ExitCode -ge 8) {
  throw "robocopy failed: $($rc.ExitCode)"
}

$bundle = Join-Path $out "bundle"
New-Item -ItemType Directory -Path $bundle | Out-Null
Copy-Item $installer -Destination $bundle -Force

$notes = Join-Path $root "scripts\release-$Version.md"
if (Test-Path $notes) {
  Copy-Item $notes -Destination (Join-Path $out "RELEASE-$Version.md") -Force
}

$files = (Get-ChildItem $out -Recurse -File | Measure-Object).Count
$size = (Get-ChildItem $out -Recurse -File | Measure-Object Length -Sum).Sum
"packaged: $out"
"files: $files"
"size: $([math]::Round($size / 1MB, 2)) MB"
"installer: $([math]::Round((Get-Item $installer).Length / 1MB, 2)) MB"
