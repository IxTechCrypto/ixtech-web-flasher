# Converts local ESP32-S3 ELF binaries into unpadded web-flashable merged .bin images
# Output directory: D:\github\mujina-web-flasher\public\firmware (binaries gitignored; manifest.json tracked)

$ErrorActionPreference = "Stop"

if (-not (Get-Command espflash -ErrorAction SilentlyContinue)) {
    Write-Error "espflash CLI not found in PATH. Install with: cargo install espflash"
    exit 1
}

$outDir = Resolve-Path (Join-Path $PSScriptRoot "..\public\firmware") -ErrorAction SilentlyContinue
if (-not $outDir) {
    $targetPath = Join-Path $PSScriptRoot "..\public\firmware"
    New-Item -ItemType Directory -Force -Path $targetPath | Out-Null
    $outDir = Resolve-Path $targetPath
}

$targets = @(
    @{ Name = "bitaxe-raw-gamma"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-gamma" },
    @{ Name = "bitaxe-raw-nerdqaxe-pp"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-nerdqaxe-pp" },
    @{ Name = "bitaxe-raw-nerdqx"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-nerdqx" }
)

$exported = @()

foreach ($t in $targets) {
    if (Test-Path $t.Path) {
        $outBin = Join-Path $outDir "$($t.Name).bin"
        Write-Host "Exporting $($t.Name) -> $outBin"
        espflash save-image --chip esp32s3 --merge --skip-padding $t.Path $outBin
        if ($LASTEXITCODE -ne 0) {
            Write-Error "espflash failed for $($t.Name) with exit code $LASTEXITCODE"
            exit $LASTEXITCODE
        }
        $exported += $outBin
    } else {
        Write-Warning "Skipping missing ELF: $($t.Path)"
    }
}

$nerdqxElf = "D:\t\xtensa-esp32s3-espidf\release\mujina-esp32"
$nerdqxPart = "D:\github\mujina-nerdqx\mujina-esp32\partitions.csv"
if ((Test-Path $nerdqxElf) -and (Test-Path $nerdqxPart)) {
    $outBin = Join-Path $outDir "mujina-nerdqx-merged.bin"
    Write-Host "Exporting mujina-esp32 -> $outBin"
    espflash save-image --chip esp32s3 --merge --partition-table $nerdqxPart --flash-size 16mb --skip-padding $nerdqxElf $outBin
    if ($LASTEXITCODE -ne 0) {
        Write-Error "espflash failed for mujina-esp32 with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    $exported += $outBin
} else {
    Write-Warning "Skipping missing mujina-esp32 ELF or partition table ($nerdqxElf / $nerdqxPart)"
}

Write-Host ""
Write-Host "=== Exported Firmware Binaries ==="
foreach ($bin in $exported) {
    $info = Get-Item $bin
    $hash = (Get-FileHash -Algorithm SHA256 -Path $bin).Hash.ToLowerInvariant()
    Write-Host ("{0,-32} sizeBytes={1,-10} sha256={2}" -f $info.Name, $info.Length, $hash)
}
Write-Host "Done. Merged unpadded .bin files are in $outDir"
