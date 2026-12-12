[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Test-A344Uuid([object]$Value) {
    $parsed = [guid]::Empty
    return ($Value -is [string] -and [guid]::TryParseExact($Value, 'D', [ref]$parsed))
}

function Get-A344IdentityChecks([hashtable]$Rows) {
    $checks = [ordered]@{
        householdCount = $Rows.households.Count
        profileCount = $Rows.profiles.Count
        membershipCount = $Rows.memberships.Count
    }
    if ($checks.householdCount -ne 1 -or $checks.profileCount -ne 1 -or $checks.membershipCount -ne 1) {
        $checks.verdict = 'BLOCKED_CAPTURE_INTEGRITY'
        return $checks
    }
    $household = $Rows.households[0]
    $profile = $Rows.profiles[0]
    $membership = $Rows.memberships[0]
    $checks.personalNameExact = $household.name -ceq 'Personal'
    $checks.householdUuidValid = Test-A344Uuid $household.id
    $checks.profileUuidValid = Test-A344Uuid $profile.id
    $checks.membershipUuidValid = Test-A344Uuid $membership.id
    $checks.membershipReferencesHousehold = (Test-A344Uuid $membership.household_id) -and
        $membership.household_id -ceq $household.id
    $checks.membershipReferencesProfile = (Test-A344Uuid $membership.user_id) -and
        $membership.user_id -ceq $profile.id
    $checks.owner = $membership.role -ceq 'OWNER'
    $checks.active = $membership.status -ceq 'ACTIVE'

    $authField = $profile.PSObject.Properties['auth_user_id']
    $checks.authUserIdPresent = $null -ne $authField
    $checks.authUserIdNotNull = $checks.authUserIdPresent -and $null -ne $authField.Value
    $checks.authUserIdUuidValid = $checks.authUserIdNotNull -and (Test-A344Uuid $authField.Value)
    # Exactly one profile, with one valid Auth UUID, in this captured set.
    $checks.authUserIdUniqueInCapture = $checks.authUserIdUuidValid

    $checks.verdict = if (!$checks.personalNameExact -or !$checks.householdUuidValid -or
        !$checks.profileUuidValid -or !$checks.membershipUuidValid -or !$checks.owner -or !$checks.active) {
        'BLOCKED_CAPTURE_INTEGRITY'
    } elseif (!$checks.authUserIdNotNull) {
        'BLOCKED_AUTH_USER_ID_MISSING'
    } elseif (!$checks.membershipReferencesHousehold -or !$checks.membershipReferencesProfile -or
        !$checks.authUserIdUuidValid) {
        'BLOCKED_PROFILE_MEMBERSHIP_RELATION'
    } else {
        'PASS_LOCAL_AUTH_IDENTITY_VERIFIED'
    }
    return $checks
}

$result = [ordered]@{
    verdict = 'BLOCKED_CAPTURE_INTEGRITY'
    manifestSha256Verified = $false
    ciphertextHashesVerified = $false
    a342RestoreEvidenceVerified = $false
    dpapiVerified = $false
}
try {
    $folder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HouseMateBackups/A342-Personal'
    $manifestPath = Join-Path $folder 'capture-run.json'
    $manifestBytes = [IO.File]::ReadAllBytes($manifestPath)
    $sha = [Security.Cryptography.SHA256]::Create()
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    try {
        $manifestHash = [BitConverter]::ToString($sha.ComputeHash($manifestBytes)).Replace('-', '')
        if ($manifestHash -cne 'D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431') {
            throw 'Capture manifest hash mismatch.'
        }
        $result.manifestSha256Verified = $true
        $manifest = $utf8.GetString($manifestBytes) | ConvertFrom-Json
        $ciphertexts = @{}
        $result.ciphertextSha256 = [ordered]@{}
        foreach ($section in 'households', 'profiles', 'memberships') {
            $path = Join-Path $folder "$section.json.dpapi"
            $ciphertexts[$section] = [IO.File]::ReadAllBytes($path)
            $hash = [BitConverter]::ToString($sha.ComputeHash($ciphertexts[$section])).Replace('-', '')
            if ($hash -cne $manifest.files.$section) { throw 'Capture payload hash mismatch.' }
            $result.ciphertextSha256[$section] = $hash
        }
        $result.ciphertextHashesVerified = $true
    } finally { $sha.Dispose() }

    $restorePrefix = Join-Path $folder 'A342-Restore-bafaaa49b9dc44aba51b02b78ede6157'
    if ((Get-FileHash -LiteralPath "$restorePrefix.json").Hash -cne '47F87CDB62A02EC2C1F4D4ECE557295837EC0BE75D1B8697898FB1A07AF484DF' -or
        (Get-FileHash -LiteralPath "$restorePrefix.csv").Hash -cne 'DC3D16DE4C604BFD6AC7588B1B4F15823B2D9897DA3555DEE01EA620F770B2EA') {
        throw 'A3.42 restore evidence hash mismatch.'
    }
    $result.a342RestoreEvidenceVerified = $true
    $result.verdict = 'BLOCKED_DPAPI_CONTEXT'
    if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -notmatch 'CodexSandbox') {
        Add-Type -AssemblyName System.Security
        $rows = @{}
        foreach ($section in 'households', 'profiles', 'memberships') {
            $plain = [Security.Cryptography.ProtectedData]::Unprotect($ciphertexts[$section], $null, 'CurrentUser')
            try {
                $result.verdict = 'BLOCKED_CAPTURE_INTEGRITY'
                $json = $utf8.GetString($plain)
                if (!$json.StartsWith('[')) { throw 'Expected an array.' }
                $parsed = ConvertFrom-Json -InputObject $json
                $rows[$section] = if ($null -eq $parsed) { ,@() } else { ,@($parsed) }
                if ($rows[$section].Count -ne $manifest.counts.$section) { throw 'Capture count mismatch.' }
            } finally { [Array]::Clear($plain, 0, $plain.Length) }
            $result.verdict = 'BLOCKED_DPAPI_CONTEXT'
        }
        $result.dpapiVerified = $true
        $result.verdict = 'BLOCKED_CAPTURE_INTEGRITY'
        $result.checks = Get-A344IdentityChecks $rows
        $result.verdict = $result.checks.verdict
    }
} catch {
    # Parsing and DPAPI errors can contain sensitive context. Emit only the
    # verdict associated with the stage that failed.
}
$result | ConvertTo-Json -Depth 5
if ($result.verdict -ne 'PASS_LOCAL_AUTH_IDENTITY_VERIFIED') { exit 1 }
