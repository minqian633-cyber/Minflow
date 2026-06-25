param(
  [ValidateRange(15, 300)]
  [int]$TimeoutSeconds = 90,

  [string]$ResultPath = "",

  [switch]$KeepRunData
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Assert-File {
  param(
    [string]$Path,
    [long]$MinimumBytes,
    [string]$Label
  )

  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    throw "$Label is missing: $Path"
  }
  if ((Get-Item -LiteralPath $Path).Length -lt $MinimumBytes) {
    throw "$Label is unexpectedly small: $Path"
  }
}

function Get-FreeTcpPort {
  $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
  try {
    $listener.Start()
    return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
  } finally {
    $listener.Stop()
  }
}

function Stop-MinflowProcess {
  param([System.Diagnostics.Process]$Process)

  try {
    if (-not $Process.HasExited) {
      $null = $Process.CloseMainWindow()
      if (-not $Process.WaitForExit(5000)) {
        $Process.Kill()
        $null = $Process.WaitForExit(5000)
      }
    }
  } catch {
    try {
      Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue
    } catch {
      # The process may have exited between the two checks.
    }
  } finally {
    $Process.Dispose()
  }
}

function Remove-DirectoryWithRetries {
  param([string]$Path)

  for ($attempt = 0; $attempt -lt 8; $attempt += 1) {
    try {
      Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction Stop
      return
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }
}

$kitRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$exePath = Join-Path $kitRoot "minflow.exe"
$hashScriptPath = Join-Path $kitRoot "VERIFY_HASHES.ps1"
$runRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("MinflowCleanWindowsPreflight-" + [Guid]::NewGuid().ToString("N"))
$roamingRoot = Join-Path $runRoot "Roaming"
$localRoot = Join-Path $runRoot "Local"
$dataRoot = Join-Path $roamingRoot "MinflowTauriSpike"
$projectStore = Join-Path $dataRoot "projects"
$settingsStore = Join-Path $dataRoot "settings"
$process = $null
$debugPort = $null
$failure = $null
$startedAt = Get-Date

if ([string]::IsNullOrWhiteSpace($ResultPath)) {
  $ResultPath = Join-Path $kitRoot "MINFLOW_CLEAN_WINDOWS_PREFLIGHT_RESULT.json"
} elseif (-not [System.IO.Path]::IsPathRooted($ResultPath)) {
  $ResultPath = Join-Path $kitRoot $ResultPath
}

$result = [ordered]@{
  schemaVersion = 1
  status = "running"
  startedAt = $startedAt.ToUniversalTime().ToString("o")
  finishedAt = $null
  durationMs = $null
  artifact = "minflow.exe"
  hashesVerified = $false
  isolatedProfile = $true
  windowsVersion = [Environment]::OSVersion.VersionString
  powershellVersion = $PSVersionTable.PSVersion.ToString()
  webViewBrowser = $null
  pageTitle = $null
  pageUrl = $null
  windowTitle = $null
  responding = $false
  projectStoreReady = $false
  settingsStoreCreated = $false
  startupMs = $null
  runDataRetained = $false
  error = $null
}

try {
  Assert-File -Path $exePath -MinimumBytes (5 * 1024 * 1024) -Label "portable Minflow EXE"
  Assert-File -Path $hashScriptPath -MinimumBytes 256 -Label "hash verification script"

  # The copied artifacts are checked before any executable is started.
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $hashScriptPath
  if ($LASTEXITCODE -ne 0) {
    throw "Acceptance kit hash verification failed."
  }
  $result.hashesVerified = $true

  New-Item -ItemType Directory -Path $roamingRoot -Force | Out-Null
  New-Item -ItemType Directory -Path $localRoot -Force | Out-Null
  $debugPort = Get-FreeTcpPort

  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $exePath
  $startInfo.WorkingDirectory = $kitRoot
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $false
  $startInfo.EnvironmentVariables.Set_Item("APPDATA", $roamingRoot)
  $startInfo.EnvironmentVariables.Set_Item("LOCALAPPDATA", $localRoot)
  $startInfo.EnvironmentVariables.Set_Item("WEBVIEW2_USER_DATA_FOLDER", (Join-Path $localRoot "WebView2UserData"))
  $startInfo.EnvironmentVariables.Set_Item("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--remote-debugging-port=$debugPort")

  $process = New-Object System.Diagnostics.Process
  $process.StartInfo = $startInfo
  if (-not $process.Start()) {
    throw "Windows did not start minflow.exe."
  }

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $pageTarget = $null
  $devToolsVersion = $null

  while ((Get-Date) -lt $deadline) {
    if ($process.HasExited) {
      throw "minflow.exe exited before the clean-profile preflight completed (exit code $($process.ExitCode))."
    }

    try {
      $devToolsVersion = Invoke-RestMethod -Uri "http://127.0.0.1:$debugPort/json/version" -TimeoutSec 2
      $targets = @(Invoke-RestMethod -Uri "http://127.0.0.1:$debugPort/json/list" -TimeoutSec 2)
      $pageTarget = $targets |
        Where-Object { $_.type -eq "page" -and $_.title -eq "Minflow" } |
        Select-Object -First 1
    } catch {
      $pageTarget = $null
    }

    $process.Refresh()
    if ($null -ne $pageTarget -and $process.Responding -and (Test-Path -LiteralPath $projectStore -PathType Container)) {
      break
    }

    Start-Sleep -Milliseconds 250
  }

  if ($null -eq $pageTarget) {
    throw "Timed out waiting for the Minflow WebView2 page."
  }

  $process.Refresh()
  if (-not $process.Responding) {
    throw "The Minflow window is not responding."
  }
  if (-not (Test-Path -LiteralPath $projectStore -PathType Container)) {
    throw "The isolated desktop project store was not created."
  }

  $pageUri = [Uri]$pageTarget.url
  $isTauriOrigin = $pageUri.Scheme -eq "tauri" -or $pageUri.Host -eq "tauri.localhost"
  $isDiagnosticRoute = $pageUri.AbsolutePath -eq "/diagnostics" -or $pageUri.Query -match "(^|[?&])diagnostics=1(&|$)"
  if (-not $isTauriOrigin) {
    throw "The first page is not loaded from the embedded Tauri origin: $($pageTarget.url)"
  }
  if ($isDiagnosticRoute) {
    throw "Minflow opened the diagnostic shell instead of the project home."
  }

  $finishedAt = Get-Date
  $result.status = "passed"
  $result.finishedAt = $finishedAt.ToUniversalTime().ToString("o")
  $result.durationMs = [Math]::Round(($finishedAt - $startedAt).TotalMilliseconds)
  $result.webViewBrowser = $devToolsVersion.Browser
  $result.pageTitle = $pageTarget.title
  $result.pageUrl = $pageTarget.url
  $result.windowTitle = $process.MainWindowTitle
  $result.responding = [bool]$process.Responding
  $result.projectStoreReady = $true
  $result.settingsStoreCreated = Test-Path -LiteralPath $settingsStore -PathType Container
  $result.startupMs = $result.durationMs
} catch {
  $failure = $_
  $finishedAt = Get-Date
  $result.status = "failed"
  $result.finishedAt = $finishedAt.ToUniversalTime().ToString("o")
  $result.durationMs = [Math]::Round(($finishedAt - $startedAt).TotalMilliseconds)
  $result.error = $_.Exception.Message
} finally {
  if ($null -ne $process) {
    Stop-MinflowProcess -Process $process
  }

  $shouldKeepRunData = $KeepRunData.IsPresent -or $result.status -ne "passed"
  if ($shouldKeepRunData) {
    $result.runDataRetained = Test-Path -LiteralPath $runRoot
  } else {
    Remove-DirectoryWithRetries -Path $runRoot
    $result.runDataRetained = Test-Path -LiteralPath $runRoot
  }

  $resultDirectory = Split-Path -Parent $ResultPath
  if (-not [string]::IsNullOrWhiteSpace($resultDirectory)) {
    New-Item -ItemType Directory -Path $resultDirectory -Force | Out-Null
  }
  $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $ResultPath -Encoding UTF8
}

if ($result.status -eq "passed") {
  Write-Host "Minflow clean Windows portable preflight passed." -ForegroundColor Green
  Write-Host "Startup: $($result.startupMs) ms"
  Write-Host "Page: $($result.pageTitle) ($($result.pageUrl))"
  Write-Host "Result: $ResultPath"
  exit 0
}

Write-Host "Minflow clean Windows portable preflight failed." -ForegroundColor Red
Write-Host "Reason: $($result.error)"
Write-Host "Result: $ResultPath"
if ($result.runDataRetained) {
  Write-Host "Isolated run data was retained for local diagnosis: $runRoot"
}
exit 1
