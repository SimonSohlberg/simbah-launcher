# Builds SimbahLauncherSetup.exe and copies it to the Desktop. The running launcher then shows "Update launcher".
# Needs Node.js 22 or newer on Windows: winget install OpenJS.NodeJS.LTS
# Release: raise "version" in package.json (1.1.0 -> 1.1.1 for a fix, 1.2.0 for a feature), then run this script.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
npm ci
npm test
npm run dist
$setup = Join-Path $PSScriptRoot "dist-setup\SimbahLauncherSetup.exe"
$version = (Get-Item $setup).VersionInfo.ProductVersion
$desktop = [Environment]::GetFolderPath("Desktop")   # follows OneDrive\Skrivbord if the Desktop is redirected
Copy-Item $setup $desktop -Force
Write-Host "`nSimbah Launcher $version" -ForegroundColor Green
Write-Host "  $setup"
Write-Host "  $desktop\SimbahLauncherSetup.exe"

# Publish GitHub release v<version> with the setup attached. Skipped when gh is missing, not signed in, or there is no remote.
$ErrorActionPreference = "Continue"   # git and gh write progress to stderr
if ((Get-Command gh -ErrorAction SilentlyContinue) -and (git remote 2>$null)) {
    gh auth status *> $null
    if ($LASTEXITCODE) { Write-Warning "Not signed in to GitHub (gh auth login): release skipped."; exit 0 }
    git add -A
    # Safety net: never push files that look like secrets, even if .gitignore missed them.
    $risky = git diff --cached --name-only | Where-Object { $_ -match '(^|/)\.env|secret|token|credential|password|apikey|api-key|\.pfx$|\.p12$|\.pem$|\.key$' }
    if ($risky) { git reset -q; Write-Warning "Possible secrets staged, nothing pushed: $($risky -join ', '). Add them to .gitignore."; exit 0 }
    git commit -q -m "Release $version" *> $null   # nothing to commit is fine
    git push -q
    gh release view "v$version" *> $null
    if ($LASTEXITCODE) { gh release create "v$version" $setup --title "Simbah Launcher $version" --notes "Download SimbahLauncherSetup.exe and run it. It installs or updates and keeps your library and settings." }
    else { gh release upload "v$version" $setup --clobber }   # same version built again: replace the file
    if ($LASTEXITCODE) { Write-Warning "GitHub release failed." }
    else { Write-Host "  $(gh release view "v$version" --json url -q .url)" }
}
