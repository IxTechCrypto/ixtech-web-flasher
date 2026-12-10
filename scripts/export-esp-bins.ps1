# Converts local ESP32-S3 ELF binaries into web-flashable merged .bin images
# Output directory: D:\github\mujina-web-flasher\dist-bins (gitignored)

$ErrorActionPreference = "Stop"

if (-not (Get-Command espflash -ErrorAction SilentlyContinue)) {
    Write-Error "espflash CLI not found in PATH. Install with: cargo install espflash"
    exit 1
}

$outDir = Join-Path $PSScriptRoot "..\dist-bins"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$targets = @(
    @{ Name = "bitaxe-raw-gamma"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-gamma" },
    @{ Name = "bitaxe-raw-nerdqaxe-pp"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-nerdqaxe-pp" },
    @{ Name = "bitaxe-raw-nerdqx"; Path = "D:\github\bitaxe-raw\bin\bitaxe-raw-nerdqx" }
)

foreach ($t in $targets) {
    if (Test-Path $t.Path) {
        $outBin = Join-Path $outDir "$($t.Name).bin"
        Write-Host "Exporting $($t.Name) -> $outBin"
        espflash save-image --chip esp32s3 --merge $t.Path $outBin
    } else {
        Write-Warning "Skipping missing ELF: $($t.Path)"
    }
}

$nerdqxElf = "D:\t\xtensa-esp32s3-espidf\release\mujina-esp32"
$nerdqxPart = "D:\github\mujina-nerdqx\mujina-esp32\partitions.csv"
if ((Test-Path $nerdqxElf) -and (Test-Path $nerdqxPart)) {
    $outBin = Join-Path $outDir "mujina-nerdqx-merged.bin"
    Write-Host "Exporting mujina-esp32 -> $outBin"
    espflash save-image --chip esp32s3 --merge --partition-table $nerdqxPart --flash-size 16mb $nerdqxElf $outBin
}

Write-Host "Done. Merged .bin files are in $outDir"
