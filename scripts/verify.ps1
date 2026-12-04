$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

try {
    Write-Host '[1/3] Checking harness docs and hooks...'
    foreach ($doc in @('AGENTS.md', 'ARCHITECTURE.md', 'DECISIONS.md')) {
        if (-not (Test-Path $doc)) {
            throw "Missing required harness document: $doc"
        }
    }

    if (-not (Test-Path '.agents/hooks.json')) {
        throw 'Missing .agents/hooks.json'
    }
    $null = Get-Content '.agents/hooks.json' -Raw | ConvertFrom-Json

    python '.agents/hooks/guardrails.py' --self-test
    if ($LASTEXITCODE -ne 0) {
        throw 'guardrails.py --self-test failed'
    }

    if (-not (Test-Path 'package.json')) {
        Write-Host '[2/3] No package.json yet (harness-only mode) — skipping Node/TS gates.'
        Write-Host '[3/3] PASS: Harness verification succeeded.'
        exit 0
    }

    $pkg = Get-Content 'package.json' -Raw | ConvertFrom-Json
    $scripts = @()
    if ($pkg.scripts) {
        $scripts = $pkg.scripts.PSObject.Properties.Name
    }

    Write-Host '[2/3] Running TypeScript & ESLint gates...'
    if ($scripts -contains 'typecheck') {
        $out = & npm run typecheck 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Host '--- TYPECHECK FAILED ---'
            $out | Select-Object -Last 60 | ForEach-Object { Write-Host $_ }
            exit 1
        }
        Write-Host 'typecheck: PASS'
    }

    if ($scripts -contains 'lint') {
        $out = & npm run lint 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Host '--- LINT FAILED ---'
            $out | Select-Object -Last 60 | ForEach-Object { Write-Host $_ }
            exit 1
        }
        Write-Host 'lint: PASS'
    }

    Write-Host '[3/3] Running tests & test-count guard...'
    if ($scripts -contains 'test') {
        $reportPath = '.ci/test-report.json'
        if (Test-Path $reportPath) { Remove-Item $reportPath -Force }

        $testOut = & npm test -- --reporter=json --outputFile=$reportPath 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Host '--- TESTS FAILED ---'
            $filtered = $testOut | Select-String -Pattern 'FAIL|ERROR|AssertionError|Expected|Received' -Context 2, 4
            if ($filtered) {
                $filtered | ForEach-Object { Write-Host $_.ToString() }
            } else {
                $testOut | Select-Object -Last 80 | ForEach-Object { Write-Host $_ }
            }
            exit 1
        }

        if ((Test-Path $reportPath) -and (Test-Path '.ci/check-test-count.mjs')) {
            node '.ci/check-test-count.mjs' --report $reportPath
            if ($LASTEXITCODE -ne 0) {
                exit 1
            }
        } else {
            Write-Host 'tests: PASS'
        }
    }

    Write-Host 'PASS: All local verification gates succeeded.'
    exit 0
}
finally {
    Pop-Location
}
