[CmdletBinding()]
param(
    [switch]$Link,
    [string]$TargetDir = ""
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($TargetDir)) {
    $TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\agy-keel"
}

$ParentDir = Split-Path -Parent $TargetDir
if (-not (Test-Path -LiteralPath $ParentDir)) {
    New-Item -ItemType Directory -Path $ParentDir -Force | Out-Null
}

function Remove-ExistingTarget([string]$PathToRemove) {
    if (-not (Test-Path -LiteralPath $PathToRemove)) {
        return
    }
    $item = Get-Item -LiteralPath $PathToRemove -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        # Remove junction/symlink directly without recursing into linked source directory
        [System.IO.Directory]::Delete($PathToRemove)
    } else {
        Remove-Item -LiteralPath $PathToRemove -Recurse -Force
    }
}

Remove-ExistingTarget $TargetDir

if ($Link) {
    New-Item -ItemType Junction -Path $TargetDir -Target $ScriptDir | Out-Null
    Write-Host "[agy-keel] Linked (Junction) $ScriptDir -> $TargetDir"
} else {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    $Items = @(
        "package.json",
        "plugin.json",
        "hooks.json",
        "tsconfig.json",
        "LICENSE",
        "README.md",
        "README_ZH.md",
        "assets",
        "src",
        "sidecars",
        "skills",
        "install.sh",
        "uninstall.sh",
        "install.ps1",
        "uninstall.ps1"
    )
    foreach ($name in $Items) {
        $src = Join-Path $ScriptDir $name
        if (Test-Path -LiteralPath $src) {
            Copy-Item -LiteralPath $src -Destination $TargetDir -Recurse -Force
        }
    }
    Write-Host "[agy-keel] Installed into $TargetDir"
}

if (Get-Command agy -ErrorAction SilentlyContinue) {
    try {
        & agy plugin validate $TargetDir --strict
    } catch {
        # Best-effort validation
    }
}

Write-Host "[agy-keel] Done. Enable immediately with: agy plugin enable agy-keel (or restart Antigravity after active tasks finish)."
