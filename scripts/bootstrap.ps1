# Portable Node.js LTS; no system installation or administrator rights required.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $Root
function Test-Node($Path) {
    try { $text = & $Path --version 2>$null; return [version]($text.TrimStart('v')) -ge [version]'22.13.0' } catch { return $false }
}
# Verify the npm bundled with this Node runtime actually runs. Files can go
# missing when a runtime directory is copied onto a network share (antivirus
# or SMB hiccups), which later breaks npm with MODULE_NOT_FOUND.
function Test-NpmRuntime($NodePath, $NpmCli) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { & $NodePath $NpmCli --version 2>$null | Out-Null; return ($LASTEXITCODE -eq 0) } catch { return $false }
    finally { $ErrorActionPreference = $prev }
}
$machine = $env:PROCESSOR_ARCHITEW6432
if (-not $machine) { $machine = $env:PROCESSOR_ARCHITECTURE }
switch ($machine) { 'AMD64' {$arch='x64'} 'ARM64' {$arch='arm64'} default { throw '64-bit Windows is required' } }
$runtime = Join-Path $Root '.runtime'
$localNode = Join-Path $runtime 'node\node.exe'
$localNpm = Join-Path $runtime 'node\node_modules\npm\bin\npm-cli.js'
$system = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $env:FORCE_PORTABLE_NODE -and $system -and (Test-Node $system.Source)) { $node=$system.Source }
elseif ((Test-Path -LiteralPath $localNode) -and (Test-Node $localNode) -and (Test-NpmRuntime $localNode $localNpm)) { $node=$localNode }
else {
    Write-Host 'Preparing a private Node.js LTS runtime (first run needs internet)...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $channel='https://nodejs.org/dist/latest-v24.x'
    # Extract into a short TEMP path: the zip's deep npm-docs paths can exceed
    # Windows' 260-character limit when the project sits in a long folder path.
    $staging=Join-Path $env:TEMP ('medcheck-node-' + [Guid]::NewGuid().ToString('N'))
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
    if (Test-Path -LiteralPath $target) {
        # Move the old runtime aside on the same volume first (rename stays fast
        # and safe even when the share or antivirus locks some files).
        $old = Join-Path $runtime ('node-old-' + [Guid]::NewGuid().ToString('N').Substring(0,8))
        Move-Item -LiteralPath $target -Destination $old -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $target) { Remove-Item -Recurse -Force -LiteralPath $target -ErrorAction SilentlyContinue }
    }
    # robocopy handles network shares far better than Move-Item: it retries
    # locked files and reports failures with an exit code of 8 or higher.
    robocopy "$unpacked" "$target" /E /MOVE /R:3 /W:2 /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw "ย้ายไฟล์ Node.js ขึ้นไดรฟ์เครือข่ายไม่สำเร็จ (robocopy รหัส $LASTEXITCODE)" }
    if (-not (Test-Node $localNode)) { throw 'Node.js ที่ย้ายขึ้นไดรฟ์เครือข่ายใช้งานไม่ได้ ลบโฟลเดอร์ .runtime แล้วรันใหม่' }
    if (-not (Test-NpmRuntime $localNode $localNpm)) { throw 'ไฟล์ npm ที่มากับ Node.js หายระหว่างเขียนลงไดรฟ์เครือข่าย มักเกจาก antivirus ลบโฟลเดอร์ .runtime แล้วรันใหม่อีกครั้ง หากยังไม่ผ่านให้ปรึกษา IT เพื่อยกเว้นโฟลเดอร์โปรแกรมจาก antivirus' }
    if ($old -and (Test-Path -LiteralPath $old)) {
        try { Remove-Item -Recurse -Force -LiteralPath $old -ErrorAction SilentlyContinue } catch {}
        if (Test-Path -LiteralPath $old) { Write-Host "หมายเหตุ: ลบโฟลเดอร์เก่า $old ไม่สำเร็จ ลบเองได้ภายหลัง" }
    }
    Remove-Item -Recurse -Force -LiteralPath $staging
    $node=$localNode
}
# MEDCHECK_ENTRY lets helper .bat files (netcheck.bat) reuse this runtime for another script
$entry = if ($env:MEDCHECK_ENTRY -match '^[A-Za-z0-9_.-]+\.mjs$') { $env:MEDCHECK_ENTRY } else { 'start.mjs' }
& $node (Join-Path $Root (Join-Path 'scripts' $entry))
exit $LASTEXITCODE
