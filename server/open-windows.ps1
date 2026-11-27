$ErrorActionPreference = 'Stop'
$project = $env:TOPCHAN_LAUNCH_ROOT
$live = $env:TOPCHAN_LAUNCH_REAL -eq '1'
$port = if ($live) { 4174 } else { 4173 }
$expectedMode = if ($live) { 'live' } else { 'demo' }
$launchUrl = "http://127.0.0.1:$port/"

function Get-TopchanHealth {
    try {
        $health = Invoke-RestMethod -Uri ($launchUrl + 'health') -UseBasicParsing -TimeoutSec 2
        if ($health.status -eq 'ok' -and $health.mode -eq $expectedMode) {
            return $health
        }
    } catch {
        # The server may be starting or stopped.
    }
}

function Find-TopchanNode {
    $commands = Get-Command node.exe -All -ErrorAction SilentlyContinue
    $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue |
        Sort-Object Version -Descending
    $candidatePaths = @($commands | ForEach-Object { $_.Source }) +
        @($runtime | ForEach-Object { Join-Path $_.InstallLocation 'dependencies\node\bin\node.exe' })

    foreach ($path in $candidatePaths | Select-Object -Unique) {
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            $version = & $path --version
            if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) {
                return $path
            }
        }
    }
    throw 'Node.js 22 or later is required to run TOPCHAN OS.'
}

$mutex = New-Object System.Threading.Mutex($false, "Local\TopchanOS-$port")
$locked = $false
try {
    try {
        $locked = $mutex.WaitOne([TimeSpan]::FromSeconds(45))
    } catch [System.Threading.AbandonedMutexException] {
        $locked = $true
    }
    if (!$locked) { throw 'Another TOPCHAN OS launcher is busy. Please try again.' }

    $health = Get-TopchanHealth
    if (!$health) {
        $node = Find-TopchanNode
        if (!(Test-Path -LiteralPath (Join-Path $project 'node_modules\@electric-sql\pglite'))) {
            throw 'Install the project dependencies with pnpm install --frozen-lockfile, then open this launcher again.'
        }
        $data = Join-Path $project 'data'
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        $errors = Join-Path $data "launcher-$expectedMode-error.log"

        $env:HOST = '127.0.0.1'
        $env:PORT = [string]$port
        $env:TOPCHAN_DATA_DIR = Join-Path $data $expectedMode
        $env:TOPCHAN_SECURE_COOKIE = '0'
        $env:PUBLIC_ORIGIN = $launchUrl.TrimEnd('/')
        $env:DATABASE_URL = ''
        $env:TOPCHAN_LOCAL_ONLY = '1'
        # Only an explicitly configured tailnet name enables the second loopback listener.
        $privateOriginFile = Join-Path $data 'tailscale-origin.txt'
        if ($live -and (Test-Path -LiteralPath $privateOriginFile -PathType Leaf)) {
            $env:TOPCHAN_TAILSCALE_ORIGIN = [IO.File]::ReadAllText($privateOriginFile).Trim()
        }
        $arguments = @('server/index.mjs')
        if (!$live) { $arguments += '--demo' }
        $server = Start-Process -FilePath $node -ArgumentList $arguments `
            -WorkingDirectory $project -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $data "launcher-$expectedMode.log") -RedirectStandardError $errors

        $deadline = [DateTime]::UtcNow.AddSeconds(30)
        do {
            Start-Sleep -Milliseconds 300
            $health = Get-TopchanHealth
            $server.Refresh()
        } while (!$health -and !$server.HasExited -and [DateTime]::UtcNow -lt $deadline)

        if (!$health) {
            if (Test-Path -LiteralPath $errors) { Get-Content -LiteralPath $errors -Tail 6 }
            throw "TOPCHAN OS did not start. See data\launcher-$expectedMode-error.log."
        }
    }

    if ($env:TOPCHAN_LAUNCH_MODE -eq '--check') {
        Write-Output ('TOPCHAN OS ready ({0}): {1}' -f $health.mode, $launchUrl)
    } else {
        Start-Process $launchUrl
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
