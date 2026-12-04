param(
    [int]$Port = $(if ($env:PORT) { [int]$env:PORT } else { 3000 }),
    [int]$TimeoutSeconds = 30
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    if (-not (Test-Path 'Dockerfile')) {
        throw 'Missing Dockerfile in repository root. Adopt templates/Dockerfile.template first.'
    }
    $composeFile = if (Test-Path 'docker-compose.yml') { 'docker-compose.yml' } elseif (Test-Path 'compose.yaml') { 'compose.yaml' } else { $null }
    if (-not $composeFile) {
        throw 'Missing docker-compose.yml or compose.yaml in repository root. Adopt templates/docker-compose.template.yml first.'
    }

    docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker daemon is not running or unreachable.'
    }

    $hasRollback = $false
    $existingImage = docker images -q rambit:latest 2>$null
    if ($existingImage) {
        Write-Host 'Tagging previous rambit:latest as rambit:rollback...'
        docker tag rambit:latest rambit:rollback
        if ($LASTEXITCODE -eq 0) {
            $hasRollback = $true
        }
    }

    Write-Host "Building and starting container via $composeFile..."
    docker compose up -d --build
    if ($LASTEXITCODE -ne 0) {
        throw 'docker compose up --build failed.'
    }

    $healthUrl = "http://127.0.0.1:$Port/health"
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $healthy = $false

    Write-Host "Polling $healthUrl (timeout: ${TimeoutSeconds}s)..."
    while ((Get-Date) -lt $deadline) {
        try {
            $resp = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
            if ($resp.StatusCode -eq 200) {
                $healthy = $true
                break
            }
        }
        catch {
            Start-Sleep -Seconds 2
        }
    }

    if ($healthy) {
        Write-Host "DEPLOY OK: rambit is healthy at $healthUrl"
        exit 0
    }

    Write-Host '--- HEALTHCHECK FAILED: Last 50 container log lines ---'
    docker compose logs --tail 50

    Write-Host 'Stopping failed deployment...'
    docker compose down

    if ($hasRollback) {
        Write-Host 'Restoring rambit:rollback to rambit:latest and restarting...'
        docker tag rambit:rollback rambit:latest
        docker compose up -d --no-build
    }

    Write-Error "Deployment failed healthcheck at $healthUrl and was rolled back. Escalate logs to user."
    exit 1
}
finally {
    Pop-Location
}
