$ErrorActionPreference = "Continue"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

$ReportPath = Join-Path $ProjectRoot "AUDIT-REPORT.md"
$Results = [System.Collections.Generic.List[object]]::new()

function Add-Result($Name, $Status, $Details) {
    $Results.Add([PSCustomObject]@{
        Check = $Name
        Status = $Status
        Details = $Details
    })
    Write-Host "[$Status] $Name - $Details"
}

function Run-Command($Name, $Command, $Arguments) {
    Write-Host "`n--- $Name ---" -ForegroundColor Cyan
    & $Command @Arguments
    if ($LASTEXITCODE -eq 0) {
        Add-Result $Name "PASS" "Command completed successfully"
    } else {
        Add-Result $Name "FAIL" "Exit code: $LASTEXITCODE"
    }
}

Write-Host "`nBUSINESS COMMAND CENTER - MASTER AUDIT" -ForegroundColor Cyan
Write-Host "Project: $ProjectRoot`n"

# 1. Required files
$required = @(
    "package.json",
    "wrangler.jsonc",
    "src/index.ts",
    "src/demoAuth.ts",
    "src/demoStore.ts",
    "src/demoCatalog.ts",
    "src/demoMcpTools.ts",
    "src/aiAssistant.ts",
    "src/csv.ts",
    "test",
    "public"
)

foreach ($file in $required) {
    if (Test-Path (Join-Path $ProjectRoot $file)) {
        Add-Result "Required file: $file" "PASS" "Found"
    } else {
        Add-Result "Required file: $file" "FAIL" "Missing"
    }
}

# 2. Existing automated checks
Run-Command "TypeScript typecheck" "npm" @("run", "typecheck")
Run-Command "Automated test suite" "npm" @("test")
Run-Command "Dashboard build" "npm" @("run", "build:dashboard")
Run-Command "MCP widgets build" "npm" @("run", "build:widgets")
Run-Command "Evaluation fixtures" "npm" @("run", "evals")

# 3. Static architecture and feature checks
$index = Get-Content "src/index.ts" -Raw
$demo = Get-Content "src/demoStore.ts" -Raw
$auth = Get-Content "src/demoAuth.ts" -Raw
$catalog = Get-Content "src/demoCatalog.ts" -Raw
$mcp = Get-Content "src/demoMcpTools.ts" -Raw
$ai = Get-Content "src/aiAssistant.ts" -Raw
$csv = Get-Content "src/csv.ts" -Raw

$staticChecks = @(
    @("DemoStore Durable Object binding", $demo.Contains("export function getDemoStoreStub")),
    @("DemoStore named instance", $demo.Contains('idFromName("stockroom-demo-v1")')),
    @("Demo session authentication", $auth.Contains("verifyDemoSession")),
    @("Demo session expiry", $auth.Contains("DEMO_SESSION_TTL_SECONDS")),
    @("Demo API routes", $index.Contains("/demo/api/")),
    @("Demo MCP route", $index.Contains("/demo/mcp")),
    @("Demo AI route", $index.Contains("/demo/ai")),
    @("Production MCP route", $index.Contains("/mcp")),
    @("Strict tool input schemas", $index.Contains("z.strictObject")),
    @("Demo MCP tools implementation", $mcp.Contains("registerTool")),
    @("AI assistant implementation", $ai.Length -gt 100),
    @("CSV export implementation", $csv.Length -gt 50),
    @("Product catalog implementation", $catalog.Contains("SEED_PRODUCTS")),
    @("Dashboard JavaScript bundle", (Test-Path "public/dashboard.js")),
    @("Dashboard CSS bundle", (Test-Path "public/dashboard.css"))
)

foreach ($check in $staticChecks) {
    if ($check[1]) {
        Add-Result $check[0] "PASS" "Expected implementation found"
    } else {
        Add-Result $check[0] "FAIL" "Expected implementation not found"
    }
}

# 4. Check deployment configuration for placeholders
$config = Get-Content "wrangler.jsonc" -Raw
$placeholders = @(
    "example.invalid",
    "00000000-0000-0000-0000-000000000000",
    "00000000000000000000000000000000",
    "placeholder"
)

$foundPlaceholders = @($placeholders | Where-Object {
    $config.Contains($_)
})

if ($foundPlaceholders.Count -eq 0) {
    Add-Result "Cloudflare configuration placeholders" "PASS" "No known placeholders found"
} else {
    Add-Result "Cloudflare production configuration" "WARNING" "Placeholder values remain; deployment needs configuration"
}

# 5. Git and secret-file safety
if (Get-Command git -ErrorAction SilentlyContinue) {
    $branch = git branch --show-current
    Add-Result "Git branch" "INFO" "$branch"

    $trackedSecrets = @(git ls-files | Where-Object {
        $_ -match '(^|/)\.env($|\.)|(^|/)\.dev\.vars$|\.pem$|\.key$'
    })

    if ($trackedSecrets.Count -eq 0) {
        Add-Result "Tracked secret-like filenames" "PASS" "No matching tracked filenames"
    } else {
        Add-Result "Tracked secret-like filenames" "WARNING" "Review tracked secret-like filenames before pushing"
    }

    $gitStatus = git status --short
    Add-Result "Git working tree" "INFO" "$($gitStatus.Count) status line(s); review before commit"
} else {
    Add-Result "Git inspection" "WARNING" "Git command unavailable"
}

# 6. Report
$pass = @($Results | Where-Object Status -eq "PASS").Count
$fail = @($Results | Where-Object Status -eq "FAIL").Count
$warning = @($Results | Where-Object Status -eq "WARNING").Count
$info = @($Results | Where-Object Status -eq "INFO").Count

$lines = @(
    "# Business Command Center - Master Audit",
    "",
    "Date: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')",
    "",
    "## Summary",
    "",
    "- PASS: $pass",
    "- FAIL: $fail",
    "- WARNING: $warning",
    "- INFO: $info",
    "",
    "## Detailed results",
    "",
    "| Check | Status | Details |",
    "|---|---|---|"
)

foreach ($result in $Results) {
    $details = ([string]$result.Details).Replace("|", "\|")
    $lines += "| $($result.Check) | $($result.Status) | $details |"
}

$lines += @(
    "",
    "## Not verified by this offline audit",
    "",
    "- Real browser interactions and every dashboard button.",
    "- Live demo session and data operations in a running browser.",
    "- Actual external MCP client connection.",
    "- Downloaded CSV contents and spreadsheet compatibility.",
    "- Live AI provider response.",
    "- Production database isolation and live Cloudflare bindings.",
    "- Public deployment availability."
)

$lines | Set-Content -Path $ReportPath -Encoding UTF8

Write-Host "`n======================================" -ForegroundColor Cyan
Write-Host "AUDIT SUMMARY"
Write-Host "PASS: $pass | FAIL: $fail | WARNING: $warning | INFO: $info"
Write-Host "Report: $ReportPath"
Write-Host "======================================"

if ($fail -gt 0) {
    Write-Host "AUDIT RESULT: FIX REQUIRED" -ForegroundColor Red
    exit 1
}

if ($warning -gt 0) {
    Write-Host "AUDIT RESULT: REVIEW REQUIRED" -ForegroundColor Yellow
    exit 0
}

Write-Host "AUDIT RESULT: AUTOMATED CHECKS PASSED" -ForegroundColor Green
