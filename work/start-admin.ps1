$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $PSScriptRoot "provider.env"
$stdoutPath = Join-Path $PSScriptRoot "admin-server.log"
$stderrPath = Join-Path $PSScriptRoot "admin-server.err"
$pidPath = Join-Path $PSScriptRoot "admin-server.pid"

if (Test-Path -LiteralPath $envPath) {
  Get-Content -LiteralPath $envPath | ForEach-Object {
    if ($_ -match "^\s*([^#][^=]*)=(.*)$") {
      $key = $matches[1].Trim()
      if (-not [Environment]::GetEnvironmentVariable($key, "Process")) {
        [Environment]::SetEnvironmentVariable($key, $matches[2].Trim(), "Process")
      }
    }
  }
}

$process = Start-Process `
  -FilePath "node" `
  -ArgumentList "server.mjs" `
  -WorkingDirectory $root `
  -WindowStyle Hidden `
  -RedirectStandardOutput $stdoutPath `
  -RedirectStandardError $stderrPath `
  -PassThru

$process.Id | Set-Content -Path $pidPath
$process | Select-Object Id, ProcessName
