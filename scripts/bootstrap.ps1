# Portable Node.js LTS; no system installation or administrator rights required.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Root
function Test-Node($Path) {
    try { $text = & $Path --version 2>$null; return [version]($text.TrimStart('v')) -ge [version]'22.13.0' } catch { return $false }
}
$machine = $env:PROCESSOR_ARCHITEW6432
if (-not $machine) { $machine = $env:PROCESSOR_ARCHITECTURE }
switch ($machine) { 'AMD64' {$arch='x64'} 'ARM64' {$arch='arm64'} default { throw '64-bit Windows is required' } }
$runtime = Join-Path $Root '.runtime'
$localNode = Join-Path $runtime 'node\node.exe'
$system = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $env:FORCE_PORTABLE_NODE -and $system -and (Test-Node $system.Source)) { $node=$system.Source }
elseif ((Test-Path -LiteralPath $localNode) -and (Test-Node $localNode)) { $node=$localNode }
else {
    Write-Host 'Preparing a private Node.js LTS runtime (first run needs internet)...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $channel='https://nodejs.org/dist/latest-v24.x'
    $staging=Join-Path $runtime ('bootstrap-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $staging | Out-Null
    $sums=Join-Path $staging 'SHASUMS256.txt'
    Invoke-WebRequest -UseBasicParsing -Uri "$channel/SHASUMS256.txt" -OutFile $sums
    $line=Get-Content -LiteralPath $sums | Where-Object { ($_ -split '\s+')[1] -match "^node-v24\.\d+\.\d+-win-$arch\.zip$" } | Select-Object -First 1
    if (-not $line) { throw 'No compatible Node.js release found' }
    $parts=$line -split '\s+'; $filename=$parts[1]; $expected=$parts[0]
    $zip=Join-Path $staging 'node.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "$channel/$filename" -OutFile $zip
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLower() -ne $expected) { throw 'Node.js checksum mismatch' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip,$staging)
    $unpacked=Join-Path $staging ($filename -replace '\.zip$','')
    if (-not (Test-Node (Join-Path $unpacked 'node.exe'))) { throw 'Downloaded Node.js cannot run' }
    $target=Join-Path $runtime 'node'
    if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination (Join-Path $staging 'previous-node') }
    Move-Item -LiteralPath $unpacked -Destination $target
    Remove-Item -Recurse -Force -LiteralPath $staging
    $node=$localNode
}
& $node (Join-Path $Root 'scripts\start.mjs')
exit $LASTEXITCODE
