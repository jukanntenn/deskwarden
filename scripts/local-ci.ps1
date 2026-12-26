#Requires -Version 5.1
<#
.SYNOPSIS
    Pre-push local validation for GitHub Actions changes (RELEASE.md section 8).

.DESCRIPTION
    Runs, in order, and fails fast on the first error:
      1. actionlint   - static checks on .github/workflows/ (syntax, expression
                        types, action inputs, shellcheck, script injection)
      2. act -n       - dry-run ALL workflows (correctness without containers)
      3. act -j metadata - live-run the release.yml metadata job on an ubuntu
                        image (the tag -> semver -> three-way version gate)

    Windows-only jobs (the NSIS build, quality.yml rust) cannot be executed
    by act (Linux Docker cannot simulate a Windows runner); they are covered
    by the dry-run plus actionlint. See RELEASE.md section 8.

.EXAMPLE
    ./scripts/local-ci.ps1
#>
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Resolve-Tool($localRelPath, $name) {
  # Tools live at the main repo root (.local/tools); a git worktree is a
  # subdirectory of it, so walk up the directory chain as a fallback.
  $dir = $root
  for ($i = 0; $i -lt 4; $i++) {
    $candidate = Join-Path $dir $localRelPath
    if (Test-Path $candidate) { return $candidate }
    $parent = Split-Path -Parent $dir
    if ($parent -eq $dir) { break }
    $dir = $parent
  }
  $onPath = Get-Command $name -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  return $null
}

$actExe = Resolve-Tool '.local/tools/act/act.exe' 'act'
$lintExe = Resolve-Tool '.local/tools/actionlint/actionlint.exe' 'actionlint'
if (-not $lintExe) { throw "actionlint not found: expected .local/tools/actionlint/actionlint.exe on PATH" }
if (-not $actExe) { throw "act not found: expected .local/tools/act/act.exe on PATH (winget install nektos.act)" }

$platform = 'ubuntu-latest=ghcr.io/catthehacker/ubuntu:full-latest'
$tagEvent = '.github/workflows/test-events/release-tag-push.json'

function Step($name, [scriptblock]$cmd) {
  Write-Host "==> $name" -ForegroundColor Cyan
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$name FAILED (exit $LASTEXITCODE)" }
}

Step 'actionlint' { & $lintExe -color }
Step 'act dry-run (all workflows)' { & $actExe -n -P $platform }

# Live runs need Docker; dry-run above already validated workflow correctness.
$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) {
  Write-Warning 'docker not found on PATH: skipping live act run (install Docker Desktop, then re-run)'
} else {
  Step 'act live: release.yml metadata job' {
    & $actExe -j metadata -W .github/workflows/release.yml -P $platform -e $tagEvent
  }
}

Write-Host 'local-ci: all checks green' -ForegroundColor Green
