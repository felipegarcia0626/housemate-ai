function Invoke-A354PsqlFile([string]$SqlPath, [string]$Variables, [hashtable]$Settings, [int]$Timeout) {
    $info = [Diagnostics.ProcessStartInfo]::new('C:/Program Files/PostgreSQL/17/bin/psql.exe')
    foreach ($arg in '-X','-w','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-f','-','-f',$SqlPath) {
        $info.ArgumentList.Add($arg)
    }
    $info.UseShellExecute = $false
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.EnvironmentVariables.Clear()
    foreach ($key in $Settings.Keys) { $info.EnvironmentVariables[$key]=$Settings[$key] }
    $p = [Diagnostics.Process]::Start($info)
    $clientError = $null
    try {
        $info.EnvironmentVariables.Clear()
        $stdout = $p.StandardOutput.ReadToEndAsync()
        $stderr = $p.StandardError.ReadToEndAsync()
        try {
            # Only the short parameter prelude travels through stdin. The sealed body is read from disk.
            $p.StandardInput.WriteLine($Variables)
            $p.StandardInput.Close()
        } catch {
            $clientError = 'STDIN_PIPE_FAILURE'
        }
        if ($clientError -or !$p.WaitForExit($Timeout)) {
            if (!$clientError) { $clientError = 'CLIENT_TIMEOUT' }
            if (!$p.HasExited) { $p.Kill() }
            $p.WaitForExit()
        }
        $output = $stdout.GetAwaiter().GetResult()
        $diagnostic = $stderr.GetAwaiter().GetResult()
        $states = @([regex]::Matches($diagnostic,'(?m)\b(?:ERROR|FATAL|PANIC):[ \t]+([0-9A-Z]{5})(?=:|[ \t]*\r?$)') |
            ForEach-Object { $_.Groups[1].Value })
        $milestones = @([regex]::Matches($output,'(?m)^A354_(?:SESSION_OPEN|BEGIN_CONFIRMED|PREFLIGHT_VERIFIED|GUARD_AND_LOCKS_VERIFIED|CONTINUITY_CAPTURED|RETIREMENT_COMPLETE|BASELINE_COMPLETE|0065_COMPLETE|CATEGORIES_COMPLETE|VALIDATED_BEFORE_COMMIT|COMMIT_REQUESTED|COMMIT_ACKNOWLEDGED|POST_COMMIT_VERIFIED)\r?$') |
            ForEach-Object { $_.Value.TrimEnd() })
        [pscustomobject]@{
            Code=$p.ExitCode; ClientError=$clientError; ClientExited=$true; Milestones=$milestones
            SessionOpened=($milestones -ccontains 'A354_SESSION_OPEN')
            BeginConfirmed=($milestones -ccontains 'A354_BEGIN_CONFIRMED')
            CommitRequested=($milestones -ccontains 'A354_COMMIT_REQUESTED')
            Commit=($milestones -ccontains 'A354_COMMIT_ACKNOWLEDGED')
            Rollback=($output -match '(?m)^ROLLBACK\r?$')
            PreflightVerified=($milestones -ccontains 'A354_PREFLIGHT_VERIFIED')
            Verified=($milestones -ccontains 'A354_POST_COMMIT_VERIFIED')
            SqlStates=$states; PrivateDiagnostics=$diagnostic
        }
    } finally {
        if (!$p.HasExited) { $p.Kill(); $p.WaitForExit() }
        $p.Dispose()
    }
}
