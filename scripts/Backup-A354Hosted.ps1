param([Parameter(Mandatory)][string]$CaPath)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
    throw 'Use the operator PowerShell. No connection attempted.'
}
. (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
$tls = Get-A325TlsConfiguration $CaPath
$hostName = 'aws-0-us-east-1.pooler.supabase.com'
$login = 'postgres.ikrnstbdpthdejiqrzoz'
$url = $null
if ($tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA' -or
    ![uri]::TryCreate($env:DATABASE_URL,[UriKind]::Absolute,[ref]$url)) { throw 'CA or URL check failed.' }
$parts = $url.UserInfo -split ':',2
if ($url.Scheme -notin 'postgres','postgresql' -or $url.Host -cne $hostName -or $url.Port -ne 5432 -or
    $url.AbsolutePath -cne '/postgres' -or $url.Query -or $url.Fragment -or $parts.Count -ne 2 -or
    $parts[0] -cne $login -or !$parts[1]) { throw 'Unapproved database route.' }
$perimeter = Join-Path (Split-Path $PSScriptRoot) 'deployment/housemate-rebuild-rehearsal/perimeter-hosted.json'
if ((Get-FileHash -LiteralPath $perimeter).Hash -cne 'C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5') {
    throw 'Perimeter seal mismatch.'
}
$scope = Get-Content -LiteralPath $perimeter -Raw | ConvertFrom-Json
$tables = @($scope.roots | Where-Object collection -ceq 'relations' | ForEach-Object identity)
if ($tables.Count -ne 19 -or @($tables -cnotmatch '^public\.[a-z0-9_]+$').Count) { throw 'Invalid data scope.' }
$headers = & curl.exe --silent --show-error --max-time 20 --dump-header - --output NUL --request POST --header 'Content-Length: 0' --url 'https://housemate-ai.vercel.app/api/webhooks/whatsapp'
$headerText = $headers -join "`n"
if ($LASTEXITCODE -ne 0 -or $headerText -notmatch '(?m)^HTTP/\S+\s+403\b' -or
    $headerText -notmatch '(?im)^X-Vercel-Mitigated:[ \t]*deny[ \t]*\r?$') { throw 'WhatsApp WAF not verified.' }
$activity = & (Join-Path $PSScriptRoot 'check-a354-maintenance.ps1') -CaPath $CaPath | ConvertFrom-Json
if (!$activity.destinationVerified -or !$activity.readOnly -or !$activity.rollback -or !$activity.closed -or
    $activity.cronInstalled -or $activity.otherActiveOrOpenTransaction -or $activity.otherOpaqueSessions -or
    $activity.otherPreparedTransactions) { throw 'Activity preflight failed.' }
$root = Join-Path $env:LOCALAPPDATA 'HouseMateBackups'
$folder = Join-Path $root ('A354-backup-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $folder
$bin = 'C:/Program Files/PostgreSQL/17/bin'
$config = @{
    SystemRoot=$env:SystemRoot; PGHOST=$hostName; PGPORT='5432'; PGDATABASE='postgres'; PGUSER=$login
    PGSSLMODE='verify-full'; PGSSLROOTCERT=$tls.CaPath; PGSSLMINPROTOCOLVERSION='TLSv1.2'; PGGSSENCMODE='disable'
    PGCONNECT_TIMEOUT='10'; LC_ALL='C'; PGPASSWORD=[uri]::UnescapeDataString($parts[1])
}
function Invoke-Dump([string]$Name, [string[]]$Options) {
    $archive = Join-Path $folder $Name
    $info = [Diagnostics.ProcessStartInfo]::new("$bin/pg_dump.exe",
        ('--no-password --format=custom --lock-wait-timeout=5000 --file "{0}" {1}' -f $archive,($Options -join ' ')))
    $info.UseShellExecute = $false
    $info.RedirectStandardError = $true
    $info.EnvironmentVariables.Clear()
    foreach ($key in $config.Keys) { $info.EnvironmentVariables[$key]=$config[$key] }
    $client = [Diagnostics.Process]::Start($info)
    try {
        $info.EnvironmentVariables.Clear()
        $diagnostic = $client.StandardError.ReadToEndAsync()
        if (!$client.WaitForExit(300000)) { throw 'Backup timed out.' }
        $stderrText = $diagnostic.GetAwaiter().GetResult()
        $warnings = @()
        if (![string]::IsNullOrWhiteSpace($stderrText)) {
            # Keep diagnostics available to the operator without putting server text in Git or console output.
            Add-Type -AssemblyName System.Security
            $bytes = [Text.Encoding]::UTF8.GetBytes($stderrText)
            try {
                $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')
                [IO.File]::WriteAllBytes((Join-Path $folder "$Name.stderr.dpapi"), $encrypted)
            } finally { [Array]::Clear($bytes, 0, $bytes.Length) }
            $block = '(?m)^pg_dump: warning: there are circular foreign-key constraints on this table:\r?\npg_dump: detail: [a-z_][a-z0-9_.]*\r?\npg_dump: hint: You might not be able to restore the dump without using --disable-triggers or temporarily dropping the constraints\.\r?\npg_dump: hint: Consider using a full dump instead of a --data-only dump to avoid this problem\.(?:\r?\n|$)'
            if ($Name -eq 'data.dump' -and ![regex]::Replace($stderrText, $block, '').Trim()) {
                $warnings = @('CIRCULAR_FOREIGN_KEYS_DATA_ONLY')
            } else {
                throw "Unexpected pg_dump diagnostics for $Name (exit $($client.ExitCode)). Evidence: $folder"
            }
        }
        if ($client.ExitCode -ne 0) { throw "pg_dump failed for $Name (exit $($client.ExitCode)). Evidence: $folder" }
    } finally {
        if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
        $client.Dispose()
    }
    $ErrorActionPreference = 'Continue'
    $toc = & "$bin/pg_restore.exe" --list $archive 2> $null
    if ($LASTEXITCODE -ne 0 -or !$toc -or (Get-Item -LiteralPath $archive).Length -le 0) { throw 'Unreadable backup TOC.' }
    & "$bin/pg_restore.exe" --file NUL $archive 2> $null
    if ($LASTEXITCODE -ne 0) { throw 'Backup archive decoding failed.' }
    foreach ($table in $tables) {
        $name = [regex]::Escape($table.Substring('public.'.Length))
        $descriptor = if ($Name -eq 'data.dump') { 'TABLE DATA' } else { 'TABLE' }
        if (@($toc -cmatch "^\d+; \d+ \d+ $descriptor public $name ").Count -ne 1) {
            throw "Backup TOC lacks a required $descriptor entry."
        }
    }
    [ordered]@{ file=$Name; sha256=(Get-FileHash -LiteralPath $archive).Hash; bytes=(Get-Item -LiteralPath $archive).Length; warnings=$warnings }
}
try {
    $schema = Invoke-Dump 'public-schema.dump' @('--schema-only','--schema=public','--no-large-objects')
    $data = Invoke-Dump 'data.dump' (@('--data-only','--strict-names','--no-large-objects') + @($tables | ForEach-Object { "--table=$_" }))
    $result = [ordered]@{ state='ARCHIVES_DECODED_RESTORE_REHEARSAL_PENDING'; project='ikrnstbdpthdejiqrzoz'; activity=$activity; files=@($schema,$data) }
    $result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $folder 'backup-status.json') -Encoding UTF8
    Write-Output ("A354_BACKUP_EVIDENCE=" + $folder)
} finally {
    $config.Remove('PGPASSWORD')
}
