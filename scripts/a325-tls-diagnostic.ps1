# Offline helpers. Loading this file never starts a client or opens a connection.
function Get-A325TlsConfiguration {
    param([Parameter(Mandatory)][string]$CaPath)
    $path = (Resolve-Path -LiteralPath $CaPath -ErrorAction Stop).ProviderPath
    if ($path -match "['`r`n]") { throw 'Unexpected CA path characters.' }
    $pem = [IO.File]::ReadAllText($path)
    $match = [regex]::Match($pem, '\A\s*-----BEGIN CERTIFICATE-----\s*(?<body>[A-Za-z0-9+/=\s]+?)-----END CERTIFICATE-----\s*\z')
    if (!$match.Success) { throw 'Expected a single PEM CA certificate.' }
    $der = [Convert]::FromBase64String($match.Groups['body'].Value)
    $cert = [Security.Cryptography.X509Certificates.X509Certificate2]::new([byte[]]$der)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        if (!($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.19' -and $_.CertificateAuthority }) -or
            (Get-Date) -lt $cert.NotBefore -or (Get-Date) -gt $cert.NotAfter) { throw 'CA constraints or validity failed.' }
        $hostName = 'aws-0-us-east-1.pooler.supabase.com'
        $libpq = 'C:/Program Files/PostgreSQL/17/bin/libpq.dll'
        [pscustomobject]@{
            Host = $hostName
            Port = 5432
            Mode = 'verify-full'
            CaPath = $path
            CaSha256 = [BitConverter]::ToString($sha.ComputeHash($cert.RawData)).Replace('-','')
            Subject = $cert.Subject
            Issuer = $cert.Issuer
            NotBefore = $cert.NotBefore.ToString('o')
            NotAfter = $cert.NotAfter.ToString('o')
            ClientFileVersion = (Get-Item 'C:/Program Files/PostgreSQL/17/bin/psql.exe').VersionInfo.FileVersion
            LibpqFileVersion = (Get-Item $libpq).VersionInfo.FileVersion
            TlsOptions = "host=$hostName port=5432 sslmode=verify-full sslrootcert='$($path.Replace('\','/'))' ssl_min_protocol_version=TLSv1.2 gssencmode=disable"
        }
    } finally { $sha.Dispose(); $cert.Dispose() }
}

function Protect-A325NativeText {
    param([AllowEmptyString()][string]$Text, [string[]]$Secrets)
    foreach ($secret in ($Secrets | Where-Object { $_ } | Sort-Object Length -Descending -Unique)) {
        $Text = $Text.Replace($secret, '[REDACTED]')
    }
    $Text = $Text -replace '(?i)\bpostgres(?:ql)?://[^\s''"<>]+', '[REDACTED_URI]'
    $Text -replace '(?i)\b(password|PGPASSWORD|access_token|token|apikey|api_key)\s*[=:]\s*(?:''[^'']*''|"[^"]*"|[^\s;,]+)', '$1=[REDACTED]'
}

function New-A325TlsEvidence {
    param($Configuration, [string]$Stderr, [Nullable[int]]$ExitCode, [Exception]$ProcessError, [string[]]$Secrets)
    $chain = @(for ($errorItem = $ProcessError; $null -ne $errorItem; $errorItem = $errorItem.InnerException) {
        $nativeCode = $null
        if ($errorItem -is [ComponentModel.Win32Exception]) { $nativeCode = $errorItem.NativeErrorCode }
        [ordered]@{
            Type = $errorItem.GetType().FullName
            NativeCode = $nativeCode
            HResult = $errorItem.HResult
            Message = Protect-A325NativeText $errorItem.Message $Secrets
        }
    })
    [ordered]@{
        Tls = $Configuration
        ExitCode = $ExitCode
        Stderr = Protect-A325NativeText $Stderr $Secrets
        Exceptions = $chain
    }
}
