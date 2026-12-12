param([Parameter(Mandatory)][string]$OutputDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repo = Split-Path $PSScriptRoot
$sources = [ordered]@{
    baseline = @{
        Path = 'deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql'
        Sha256 = '2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC'
        Pairs = 60
    }
    notifications = @{
        Path = 'database/migrations/0065_reconcile_notification_privileges.sql'
        Sha256 = '9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C'
        Pairs = 1
    }
}
$parts = [Collections.Generic.List[object]]::new()
foreach ($entry in $sources.GetEnumerator()) {
    $source = $entry.Value
    $path = Join-Path $repo $source.Path
    if ((Get-FileHash -LiteralPath $path).Hash -cne $source.Sha256) { throw 'Source seal mismatch.' }
    $lines = [IO.File]::ReadAllLines($path)
    $starts = @(0)
    if ($entry.Key -eq 'baseline') {
        $starts = @(for ($i = 0; $i -lt $lines.Length; $i++) {
            if ($lines[$i] -cmatch '^-- (\d{4})_[^ ]+\.sql \[') {
                [pscustomobject]@{ Index = $i; Version = [int]$Matches[1] }
            }
        })
        if (($starts.Version -join ',') -cne (((1..62) + 64) -join ',')) { throw 'Unexpected source order.' }
        $starts = @($starts.Index)
    }
    $removed = [Collections.Generic.List[int]]::new()
    for ($i = 0; $i -lt $starts.Count; $i++) {
        $first = $starts[$i] + [int]($entry.Key -eq 'baseline')
        $last = if ($i + 1 -lt $starts.Count) { $starts[$i + 1] - 1 } else { $lines.Length - 1 }
        while ($last -ge $first -and [string]::IsNullOrWhiteSpace($lines[$last])) { $last-- }
        if ($lines[$first] -ceq 'BEGIN;' -and $lines[$last] -ceq 'COMMIT;') {
            $removed.Add($first + 1)
            $removed.Add($last + 1)
            $lines[$first] = '-- A354: outer transaction owns BEGIN'
            $lines[$last] = '-- A354: outer transaction owns COMMIT'
        }
    }
    if ($entry.Key -eq 'baseline') {
        # These sealed sections contain a second transaction for enum use.
        foreach ($boundary in @(1390, 1394, 1434, 1436)) {
            $verb = if ($boundary -in 1390,1434) { 'COMMIT' } else { 'BEGIN' }
            if ($lines[$boundary - 1] -cne ($verb + ';')) { throw 'Unexpected enum boundary.' }
            $lines[$boundary - 1] = '-- A354: outer transaction owns ' + $verb
            $removed.Add($boundary)
        }
    }
    $removed.Sort()
    if ($removed.Count -ne (2 * $source.Pairs) -or
        @($lines -cmatch '^(BEGIN|COMMIT|ROLLBACK);$').Count -ne 0) {
        throw "Unexpected transaction boundary layout. source=$($entry.Key) replaced=$($removed.Count) remaining=$(@(for ($j=0; $j -lt $lines.Length; $j++) { if ($lines[$j] -cmatch '^(BEGIN|COMMIT|ROLLBACK);$') { $j+1 } }) -join ',')"
    }
    $parts.Add([pscustomobject]@{
        source = $source.Path
        sourceSha256 = $source.Sha256
        file = $entry.Key + '.body.sql'
        replacedLineNumbers = $removed.ToArray()
        body = ($lines -join "`n") + "`n"
    })
}
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Choose a new output directory.' }
$null = New-Item -ItemType Directory -Path $OutputDirectory
$encoding = [Text.UTF8Encoding]::new($false)
foreach ($part in $parts) {
    $path = Join-Path $OutputDirectory $part.file
    [IO.File]::WriteAllText($path, $part.body, $encoding)
    $part.PSObject.Properties.Remove('body')
    $part | Add-Member NoteProperty sha256 (Get-FileHash -LiteralPath $path).Hash
}
$manifest = [ordered]@{ mode = 'unvalidated-local-transaction-bodies'; excluded = '0063'; sources = $parts.ToArray() }
$manifestPath = Join-Path $OutputDirectory 'manifest.json'
[IO.File]::WriteAllText($manifestPath, (($manifest | ConvertTo-Json -Depth 5) + "`n"), $encoding)
Get-FileHash -LiteralPath $manifestPath
