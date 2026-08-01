$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $repo

$remote = git -c safe.directory='*' remote get-url origin 2>$null
if (-not $remote) {
    Write-Host 'No remote repository is configured.' -ForegroundColor Yellow
    Write-Host 'Add one with: git remote add origin <your-repository-url>'
    exit 2
}

git -c safe.directory='*' add -A
$changes = @(git -c safe.directory='*' status --porcelain)
if ($changes.Count -gt 0) {
    git -c safe.directory='*' commit -m "更新工作区 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
}
git -c safe.directory='*' push -u origin master
Write-Host 'Upload complete.' -ForegroundColor Green
