# 截图工具：shot.ps1 -Name <输出名> -Query <url参数> -Budget <虚拟时间ms> [-W 宽] [-H 高]
param(
  [string]$Name = "shot",
  [string]$Query = "",
  [int]$Budget = 6000,
  [int]$W = 1680,
  [int]$H = 1000
)
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$out = Join-Path (Split-Path $PSScriptRoot -Parent) '.shots'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$png = Join-Path $out "$Name.png"
if (Test-Path $png) { Remove-Item $png -Force }
$prof = Join-Path $env:TEMP ('edgeprof-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$url = "http://127.0.0.1:8777/index.html$Query"
$edgeArgs = @(
  '--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--hide-scrollbars', '--disable-extensions', "--window-size=$W,$H", "--user-data-dir=$prof",
  "--virtual-time-budget=$Budget", "--screenshot=$png", $url
)
$p = Start-Process -FilePath $edge -ArgumentList $edgeArgs -Wait -PassThru -WindowStyle Hidden
for ($i = 0; $i -lt 40; $i++) { if (Test-Path $png) { break }; Start-Sleep -Milliseconds 200 }
if (Test-Path $png) {
  $item = Get-Item $png
  "OK $($item.Name) $($item.Length) bytes -> $png"
} else {
  "FAILED exit=$($p.ExitCode)"
}
