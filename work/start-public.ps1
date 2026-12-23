$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $PSScriptRoot "provider.env"
$stdoutPath = Join-Path $PSScriptRoot "public-server.log"
$stderrPath = Join-Path $PSScriptRoot "public-server.err"
$pidPath = Join-Path $PSScriptRoot "public-server.pid"

Get-Content $envPath | ForEach-Object {
  if ($_ -match "^\s*([^#][^=]*)=(.*)$") {
    [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
  }
}

$process = Start-Process `
  -FilePath "node" `
  -ArgumentList "public-server.mjs" `
  -WorkingDirectory $root `
  -WindowStyle Hidden `
  -RedirectStandardOutput $stdoutPath `
  -RedirectStandardError $stderrPath `
  -PassThru

$process.Id | Set-Content -Path $pidPath
$process | Select-Object Id, ProcessName
