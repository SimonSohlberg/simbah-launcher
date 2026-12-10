# Builds SimbahLauncherSetup.exe on this PC and copies it to the Desktop, where the running launcher shows "Update launcher".
# For testing a build before it is released. Releases are made by GitHub Actions: see GITHUB-RELEASES.md.
# Needs Node.js 22 or newer on Windows: winget install OpenJS.NodeJS.LTS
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
