param(
    [Parameter(Mandatory)][string]$CatalogArchive,
    [Parameter(Mandatory)][string]$OutputPath,
    [string]$Adjudication = 'C:/Users/user/Documents/Codex/a353-auxiliary-adjudication.csv'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$perimeter = Join-Path $repo 'deployment/housemate-rebuild-rehearsal/perimeter-hosted.json'
$seals = [ordered]@{}
$seals[$CatalogArchive] = 'A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE'
$seals[$perimeter] = 'C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5'
$seals[$Adjudication] = 'F5E1AF7885D1F5FAE727ED94375D39539051FF4F6E2F1DF4382C9533F4B1FC66'
$seals[(Join-Path $PSScriptRoot 'run-a349-readonly-catalog.ps1')] = 'A98FB23CC14E605A32B45E8D7D12430AA6698BD28EC44278FEF0E4ECCE9AE46B'
$seals[(Join-Path $PSScriptRoot 'sql-reference-catalog.sql')] = 'B1DD3B0AB1C1FDE140E7226EA55E0D769AB10F8C2520DA972FD49F6BA2B18F9B'
$seals[(Join-Path $PSScriptRoot 'a349-catalog-supplement.sql')] = 'D93F0E91467D450F65AF7CF47A7E5677113C3E24C9B44D73389CCCA161CE53B2'
foreach ($entry in $seals.GetEnumerator()) {
    if ((Get-FileHash -LiteralPath $entry.Key).Hash -cne $entry.Value) { throw 'A354 seal mismatch.' }
}
$utf8 = [Text.UTF8Encoding]::new($false)
$capture = [IO.File]::ReadAllLines((Resolve-Path -LiteralPath $CatalogArchive))
if ($capture.Length -ne 2) { throw 'Unexpected evidence layout.' }
$inventory = $capture[0] | ConvertFrom-Json
$scope = Get-Content -LiteralPath $perimeter -Raw | ConvertFrom-Json
$sets = [ordered]@{ relations = 19; routines = 49; types = 6 }
$lists = @{}
foreach ($collection in $sets.Keys) {
    $roots = @($scope.roots | Where-Object collection -ceq $collection)
    if ($roots.Count -ne $sets[$collection]) { throw 'Unexpected scope count.' }
    foreach ($root in $roots) {
        $item = $inventory.$collection[$root.ordinal - 1]
        if ($root.identity -cne $item.identity -or $root.owner -cne $item.owner -or
            $root.kind -cne $item.kind -or $root.identity -cnotmatch '^public\.[a-z0-9_]+(?:\([a-z0-9_., \[\]]*\))?$') {
            throw 'Invalid sealed root identity.'
        }
    }
    $lists[$collection] = $roots.identity -join ', '
}

# Load only the function declaration from the sealed script, never its entry point.
$parseErrors = $null
$tokens = $null
$ast = [Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $PSScriptRoot 'run-a349-readonly-catalog.ps1'), [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { throw 'Invalid catalog generator.' }
$fn = $ast.Find({ param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and
    $n.Name -ceq 'New-A349CatalogProtocol' }, $false)
. ([scriptblock]::Create($fn.Extent.Text))
$protocol = New-A349CatalogProtocol $PSScriptRoot $utf8
$queries = [regex]::Matches($protocol, '(?ms)^\\echo A349_STAGE (inventory|supplement)\r?\n(.*?)^\\if :ERROR')
if ($queries.Count -ne 2) { throw 'Unexpected catalog protocol.' }

# The fragment cannot commit. Its caller must establish identity and maintenance first.
$sql = [Collections.Generic.List[string]]::new()
$sql.Add('\set ON_ERROR_STOP on')
$sql.Add('SET LOCAL search_path TO pg_catalog;')
$sql.Add("SET LOCAL lock_timeout TO '5s';")
$sql.Add('SELECT pg_advisory_xact_lock(353, 1);')
$sql.Add("LOCK TABLE $($lists.relations) IN ACCESS EXCLUSIVE MODE;")
$sql.Add("SET LOCAL housemate.a354_retirement_tx TO 'held';")
$sql.Add('DO $fence$ BEGIN IF current_setting(''housemate.a354_retirement_tx'', true) IS DISTINCT FROM ''held'' THEN RAISE EXCEPTION ''A354 explicit transaction required''; END IF; END $fence$;')
$sql.Add('CREATE TEMP TABLE a354_projection_session (unused boolean) ON COMMIT DROP;')
$sql.Add([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-realtime-projection.sql')))
for ($i = 0; $i -lt 2; $i++) {
    $observed = $queries[$i].Groups[2].Value.Trim().TrimEnd(';')
    $expected = [Convert]::ToBase64String($utf8.GetBytes($capture[$i]))
    $normalize = if ($i -eq 0) { @'
    observed := pg_temp.a354_project(observed,expected,true);
    expected := pg_temp.a354_project(expected,expected,false);
'@ } else { '' }
    $sql.Add(@"
DO `$guard`$
DECLARE observed jsonb;
DECLARE expected jsonb := convert_from(decode('$expected', 'base64'), 'UTF8')::jsonb;
DECLARE differences jsonb;
BEGIN
    SELECT q.value INTO STRICT observed FROM ($observed) AS q(value);
    $normalize
    IF EXISTS (
        SELECT key FROM jsonb_each(observed)
        UNION
        SELECT key FROM jsonb_each(expected)
        EXCEPT
        SELECT lhs.key FROM jsonb_each(observed) lhs JOIN jsonb_each(expected) rhs USING (key)
        WHERE CASE WHEN jsonb_typeof(lhs.value) = 'array' AND jsonb_typeof(rhs.value) = 'array' THEN
            NOT EXISTS (
                (SELECT value FROM jsonb_array_elements(lhs.value)
                 EXCEPT ALL SELECT value FROM jsonb_array_elements(rhs.value))
                UNION ALL
                (SELECT value FROM jsonb_array_elements(rhs.value)
                 EXCEPT ALL SELECT value FROM jsonb_array_elements(lhs.value))
            )
        ELSE lhs.value = rhs.value END
    ) THEN
        WITH fields AS (
          SELECT coalesce(e.key,o.key) AS name,e.value AS want,o.value AS got
          FROM jsonb_each(expected) e FULL JOIN jsonb_each(observed) o USING (key)
        ), delta AS (
          (SELECT name,'expected_only' AS side,value FROM fields
           CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(want)='array' THEN want ELSE jsonb_build_array(want) END)
           EXCEPT ALL
           SELECT name,'expected_only',value FROM fields
           CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(got)='array' THEN got ELSE jsonb_build_array(got) END))
          UNION ALL
          (SELECT name,'observed_only',value FROM fields
           CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(got)='array' THEN got ELSE jsonb_build_array(got) END)
           EXCEPT ALL
           SELECT name,'observed_only',value FROM fields
           CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(want)='array' THEN want ELSE jsonb_build_array(want) END))
        )
        SELECT jsonb_build_object('projection',$($i+1),'entries',coalesce(jsonb_agg(to_jsonb(delta)),'[]'::jsonb),
                'shapes',(SELECT coalesce(jsonb_agg(jsonb_build_object('collection',name,
                   'expected',jsonb_typeof(want),'observed',jsonb_typeof(got))),'[]'::jsonb)
                   FROM fields WHERE jsonb_typeof(want) IS DISTINCT FROM jsonb_typeof(got)))
        INTO differences FROM delta;
        RAISE EXCEPTION 'A354 sealed hosted catalog mismatch' USING ERRCODE='P3541', DETAIL=differences::text;
    END IF;
END
`$guard`$;
"@)
}
$sql.Add('ALTER PUBLICATION supabase_realtime DROP TABLE public.tb_notifications;')
$sql.Add(@"
DO `$retire`$
DECLARE item record;
BEGIN
    FOR item IN
        SELECT p.polname AS name, p.polrelid AS relation, 'POLICY' AS kind
        FROM pg_policy p WHERE p.polrelid IN (
            SELECT c.oid FROM pg_class c WHERE format('%I.%I', 'public', c.relname) =
                ANY(string_to_array('$($lists.relations)', ', ')) AND c.relnamespace='public'::regnamespace)
        UNION ALL
        SELECT t.tgname, t.tgrelid, 'TRIGGER' FROM pg_trigger t
        WHERE NOT t.tgisinternal AND t.tgrelid IN (
            SELECT c.oid FROM pg_class c WHERE format('%I.%I', 'public', c.relname) =
                ANY(string_to_array('$($lists.relations)', ', ')) AND c.relnamespace='public'::regnamespace)
        ORDER BY kind, relation, name
    LOOP
        EXECUTE format('DROP %s %I ON %s RESTRICT', item.kind, item.name, item.relation::regclass);
    END LOOP;
END
`$retire`$;
DROP FUNCTION $($lists.routines) RESTRICT;
DROP TABLE $($lists.relations) RESTRICT;
DROP TYPE $($lists.types) RESTRICT;
SET LOCAL search_path TO public, extensions;
"@)
if (Test-Path -LiteralPath $OutputPath) { throw 'Output already exists.' }
[IO.File]::WriteAllLines($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath), $sql, $utf8)
Get-FileHash -LiteralPath $OutputPath
