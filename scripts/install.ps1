$ErrorActionPreference = "Stop"

$BaseUrl = if ($env:COMMITDEV_DOWNLOAD_URL) { $env:COMMITDEV_DOWNLOAD_URL } else { "https://github.com/WaleX-projects/commitdev-/releases/latest/download" }
$InstallDir = if ($env:COMMITDEV_INSTALL_DIR) { $env:COMMITDEV_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "commitdev\bin" }

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$OutExe = Join-Path $InstallDir "cdv.exe"
$AliasExe = Join-Path $InstallDir "commitdev.exe"

Invoke-WebRequest -Uri "$BaseUrl/cdv-windows-x64.exe" -OutFile $OutExe
Copy-Item -Force $OutExe $AliasExe

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$InstallDir*") {
  [Environment]::SetEnvironmentVariable("Path", "$UserPath;$InstallDir", "User")
  Write-Host "Added $InstallDir to your User PATH. Restart your terminal to use cdv."
}

Write-Host "Installed cdv.exe (and commitdev.exe) to $InstallDir"
