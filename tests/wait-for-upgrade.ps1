param(
  [Parameter(Mandatory)][string]$Root,
  [Parameter(Mandatory)][ValidateSet('portable', 'installed')][string]$Mode,
  [Parameter(Mandatory)][string]$Work
)
$ErrorActionPreference = 'Stop'
$expected = Join-Path $Root 'DeskBandit.exe'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true' -or
    (Split-Path (Split-Path $Root -Parent) -Parent) -ne $env:RUNNER_TEMP) {
  throw 'Expected a disposable installation under RUNNER_TEMP'
}

# Require a new app process AND its renderer at the original location. An
# installer exit code alone cannot prove that the desktop app relaunched.
$deadline = (Get-Date).AddSeconds(120)
$previous = ''
do {
  Start-Sleep -Seconds 1
  $failure = Join-Path $Work 'failure.txt'
  if (Test-Path -LiteralPath $failure) { throw (Get-Content -LiteralPath $failure -Raw) }
  $clients = @(Get-CimInstance Win32_Process -Filter "Name='DeskBandit.exe'")
  $apps = @($clients | Where-Object { $_.ExecutablePath -eq $expected })
  $main = $apps | Where-Object { $_.CommandLine -notmatch '--type=' } | Select-Object -First 1
  $renderer = $apps | Where-Object { $_.ParentProcessId -eq $main.ProcessId -and $_.CommandLine -match '--type=renderer' }
  $workspace = Test-Path -LiteralPath $Work
  $state = "main=$($main.ProcessId) renderer=$([bool]$renderer) otherPath=$($clients.Count - $apps.Count) workspace=$workspace"
  if ($Mode -eq 'installed') {
    $setup = Get-Process -Name installer -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq (Join-Path $Work 'new/installer.exe') }
    $state += " installer=$($setup.Id)"
  }
  if ($state -ne $previous) {
    Write-Host "Restart check for $Mode - $state"
    $previous = $state
  }
  if (!$main -or !$renderer) { continue }
  if ($Mode -eq 'portable' -and !(Test-Path -LiteralPath (Join-Path $Work 'complete'))) { continue }
  if ($Mode -eq 'installed' -and $workspace) { continue }
  Start-Sleep -Seconds 3
  $client = Get-Process -Id $main.ProcessId
  if ($client.Path -ne $expected) { throw 'Unexpected application path' }
  Write-Host "Verified restarted $Mode client and renderer at $expected"
  if (!$client.CloseMainWindow() -or !$client.WaitForExit(8000)) {
    if (!$client.HasExited) { Stop-Process -InputObject $client -ErrorAction Stop }
  }
  if (!$client.WaitForExit(10000)) { throw 'Test client is still running' }
  exit 0
} while ((Get-Date) -lt $deadline)
if ($Mode -eq 'installed') {
  $desktop = Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object SessionId -eq (Get-Process -Id $PID).SessionId
  Write-Host "Explorer in session=$([bool]$desktop)"
  if (Test-Path -LiteralPath $Work) {
    Get-ChildItem -LiteralPath $Work -Recurse -File | Select-Object Name, Length | Format-Table | Out-Host
  }
}
throw "No healthy $Mode restart within 120 seconds at $expected"
