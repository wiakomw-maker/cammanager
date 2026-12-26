param(
    [ValidateSet('start', 'stop', 'status', 'test', 'config', 'login')]
    [string]$Action = 'start'
)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot)
try {
    if (!(Test-Path -LiteralPath .env.dev)) {
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $bytes = New-Object byte[] 32
            $rng.GetBytes($bytes)
            $password = [BitConverter]::ToString($bytes).Replace('-', '')
            $rng.GetBytes($bytes)
            $key = [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_')
            $stream = [IO.File]::Open((Join-Path $PWD '.env.dev'), 'CreateNew', 'Write', 'None')
            try {
                $acl = Get-Acl -LiteralPath .env.dev
                $acl.SetAccessRuleProtection($true, $false)
                $account = [Security.Principal.WindowsIdentity]::GetCurrent().User
                $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($account, 'FullControl', 'Allow'))
                Set-Acl -LiteralPath .env.dev -AclObject $acl -ErrorAction Stop
                $content = [Text.Encoding]::ASCII.GetBytes("CAM_DEV_DB_PASSWORD=$password`nCAM_DEV_KEY=$key`n")
                $stream.Write($content, 0, $content.Length)
            } finally { $stream.Dispose() }
        } finally { $rng.Dispose() }
    }
    $entry = Get-Content -LiteralPath .env.dev | Where-Object { $_ -match '^CAM_DEV_PANEL_PASSWORD=' } | Select-Object -First 1
    if (!$entry) {
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try {
            $bytes = New-Object byte[] 24
            $rng.GetBytes($bytes)
            $entry = 'CAM_DEV_PANEL_PASSWORD=' + [Convert]::ToBase64String($bytes)
            Add-Content -LiteralPath .env.dev -Value $entry -Encoding ascii
        } finally { $rng.Dispose() }
    }
    $panelPassword = $entry.Substring('CAM_DEV_PANEL_PASSWORD='.Length)
    if ($Action -eq 'login') {
        Set-Clipboard -Value $panelPassword
        Write-Output 'Login: admin. Hasło skopiowano do schowka.'
        return
    }
    if (!(Test-Path .dev.htpasswd)) {
        $openssl = (Get-Command openssl.exe -ErrorAction SilentlyContinue).Source
        if (!$openssl) { $openssl = "$env:ProgramFiles\Git\usr\bin\openssl.exe" }
        $info = New-Object Diagnostics.ProcessStartInfo
        $info.FileName = $openssl
        $info.Arguments = 'passwd -6 -stdin'
        $info.UseShellExecute = $false
        $info.RedirectStandardInput = $true
        $info.RedirectStandardOutput = $true
        $process = [Diagnostics.Process]::Start($info)
        try {
            $process.StandardInput.Write($panelPassword)
            $process.StandardInput.Close()
            $hash = $process.StandardOutput.ReadToEnd().Trim()
            $process.WaitForExit()
            if ($process.ExitCode -ne 0 -or $hash -notmatch '^\$6\$') { throw 'Nie udało się przygotować logowania.' }
        } finally { $process.Dispose() }
        [IO.File]::WriteAllText((Join-Path $PWD '.dev.htpasswd'), "admin:$hash`n", [Text.Encoding]::ASCII)
    }
    $docker = (Get-Command docker.exe -ErrorAction SilentlyContinue).Source
    if (!$docker) { $docker = "$env:ProgramFiles\Docker\Docker\resources\bin\docker.exe" }
    $compose = @('--host', 'npipe:////./pipe/dockerDesktopLinuxEngine', 'compose', '--env-file', '.env.dev', '-p', 'cam-manager-dev', '-f', 'docker-compose.dev.yml')
    function Invoke-Compose {
        & $docker @compose @args
        if ($LASTEXITCODE -ne 0) { throw "Docker Compose zakończył polecenie z kodem $LASTEXITCODE." }
    }
    switch ($Action) {
        start { Invoke-Compose up --build -d --wait }
        stop { Invoke-Compose down }
        status { Invoke-Compose ps }
        config { Invoke-Compose config --quiet }
        test {
            Invoke-Compose exec -T db pg_isready -U cam_dev -d cam_dev
            $revision = Invoke-Compose exec -T backend alembic current
            if (($revision -join ' ') -notmatch '\(head\)') { throw 'Baza deweloperska nie osiągnęła rewizji head.' }
            foreach ($url in 'http://127.0.0.1:5173/', 'http://127.0.0.1:5173/api/companies', 'http://127.0.0.1:8000/companies') {
                try { $null = Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 10 }
                catch {
                    if ([int]$_.Exception.Response.StatusCode -eq 401) { continue }
                    throw
                }
                throw "Dostęp bez logowania do $url"
            }
            $token = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("admin:$panelPassword"))
            $headers = @{ Authorization = "Basic $token" }
            foreach ($path in '/health', '/docs', '/openapi.json', '/companies', '/locations', '/recorders', '/cameras') {
                $null = Invoke-WebRequest -Headers $headers "http://127.0.0.1:8000$path" -UseBasicParsing -TimeoutSec 10
            }
            $null = Invoke-WebRequest -Headers $headers 'http://127.0.0.1:5173/' -UseBasicParsing -TimeoutSec 10
            $health = Invoke-RestMethod -Headers $headers 'http://127.0.0.1:5173/api/health' -TimeoutSec 10
            if ($health.status -ne 'ok') { throw 'Proxy Vite nie zwróciło oczekiwanego statusu API.' }
            Invoke-Compose exec -T frontend npm run build
        }
    }
} finally { Pop-Location }
