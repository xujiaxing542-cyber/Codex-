$ErrorActionPreference = 'Stop'

$backupBase = $PSScriptRoot
1..2 | ForEach-Object { $backupBase = Split-Path -Parent $backupBase }
$source = $backupBase
1..2 | ForEach-Object { $source = Split-Path -Parent $source }
$backupRoot = Join-Path $backupBase '_Codex-Local-Backup'
$mirror = Join-Path $backupRoot 'workspace-mirror'
$snapshots = Join-Path $backupRoot 'daily-snapshots'
$log = Join-Path $backupRoot 'backup.log'
$today = Get-Date -Format 'yyyy-MM-dd'
$snapshot = Join-Path $snapshots $today

New-Item -ItemType Directory -Force -Path $mirror, $snapshots | Out-Null

$excludeDirs = @(
    $backupRoot,
    'node_modules', '.venv', 'venv', '__pycache__', '.pytest_cache',
    '.mypy_cache', '.ruff_cache', 'dist', 'build', '.next', '.cache',
    'FlClash-profile-backup', '_qr_node', '_qr_deps', '_FlClash-src'
)
$excludeFiles = @(
    '*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp', '*.mp4', '*.zip', '*.7z',
    '*.iso', '*.msi', '*.exe', '*.log', '*password*', '*passwd*', '*secret*',
    '*.pem', '*.key', '.env', '.env.*', '*token*', '*cookie*', 'known_hosts'
)

function Invoke-RoboCopy([string]$destination) {
    $args = @($source, $destination, '/E', '/Z', '/FFT', '/R:1', '/W:2', '/COPY:DAT', '/DCOPY:DAT', '/XJ', '/NP')
    foreach ($dir in $excludeDirs) { $args += '/XD'; $args += $dir }
    foreach ($file in $excludeFiles) { $args += '/XF'; $args += $file }
    & robocopy @args | Out-File -LiteralPath $log -Append -Encoding utf8
    if ($LASTEXITCODE -gt 7) { throw "robocopy failed with exit code $LASTEXITCODE" }
}

Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) mirror start"
Invoke-RoboCopy $mirror

if (-not (Test-Path -LiteralPath $snapshot)) {
    New-Item -ItemType Directory -Force -Path $snapshot | Out-Null
    & robocopy $mirror $snapshot /E /Z /FFT /R:1 /W:2 /COPY:DAT /DCOPY:DAT /XJ /NP | Out-File -LiteralPath $log -Append -Encoding utf8
    if ($LASTEXITCODE -gt 7) { throw "snapshot failed with exit code $LASTEXITCODE" }
    Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) snapshot created: $today"
}

$cutoff = (Get-Date).AddDays(-14)
Get-ChildItem -LiteralPath $snapshots -Directory | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Recurse -Force
Add-Content -LiteralPath $log -Value "$(Get-Date -Format s) backup complete"
