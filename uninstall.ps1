[CmdletBinding()]
param(
    [switch]$KeepConfig,
    [string]$HomeDir = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($HomeDir)) {
    $HomeDir = $env:USERPROFILE
}

$TargetDir = Join-Path $HomeDir ".gemini\config\plugins\agy-keel"
$DataDir = Join-Path $HomeDir ".gemini\antigravity\keel"
$ManagedRule = Join-Path $HomeDir ".gemini\config\rules\keel-session-rules.md"

if (Test-Path -LiteralPath $TargetDir) {
    $item = Get-Item -LiteralPath $TargetDir -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        [System.IO.Directory]::Delete($TargetDir)
    } else {
        Remove-Item -LiteralPath $TargetDir -Recurse -Force
    }
    Write-Host "[agy-keel] Removed plugin directory: $TargetDir"
} else {
    Write-Host "[agy-keel] Plugin directory not found: $TargetDir"
}

if (-not $KeepConfig -and (Test-Path -LiteralPath $DataDir)) {
    Remove-Item -LiteralPath $DataDir -Recurse -Force
    Write-Host "[agy-keel] Removed local Keel data: $DataDir"
} elseif ($KeepConfig) {
    Write-Host "[agy-keel] Preserved config and telemetry cache at: $DataDir"
}

if (Test-Path -LiteralPath $ManagedRule -PathType Leaf) {
    $ruleContent = Get-Content -LiteralPath $ManagedRule -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($null -ne $ruleContent -and $ruleContent.Contains("managed-by: agy-keel")) {
        Remove-Item -LiteralPath $ManagedRule -Force
        Write-Host "[agy-keel] Removed managed session rules: $ManagedRule"
    }
}

Write-Host "[agy-keel] Uninstalled cleanly. Conversations and lossless archives (~/.gemini/archive/) were untouched."
