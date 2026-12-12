function New-A354CatalogDifferential([string]$TransactionPath) {
    if ((Get-FileHash -LiteralPath $TransactionPath).Hash -cne '42DED22A3585D220B25E32F0F3638801D8B3A2A1A73D827F62EB8AF924F70863') {
        throw 'Second-attempt SQL seal mismatch.'
    }
    $text = [IO.File]::ReadAllText($TransactionPath)
    $pattern = '(?s)DECLARE expected jsonb := convert_from\(decode\(''([A-Za-z0-9+/=]+)'', ''base64''\), ''UTF8''\)::jsonb;\s*BEGIN\s*SELECT q.value INTO STRICT observed FROM \((.*?)\) AS q\(value\);'
    $projections = [regex]::Matches($text,$pattern)
    if ($projections.Count -ne 2) { throw 'Expected both projections from the sealed attempt.' }
    $parts = for ($i=0; $i -lt 2; $i++) {
        $expected = $projections[$i].Groups[1].Value
        $query = $projections[$i].Groups[2].Value
        if ($query -notmatch '^\s*(?:--[^\r\n]*\r?\n\s*)*(WITH|SELECT)\b') { throw 'Unexpected catalog query.' }
        @"
WITH pair AS (
    SELECT convert_from(decode('$expected','base64'),'UTF8')::jsonb AS expected,
           (SELECT q.value FROM ($query) AS q(value)) AS observed
), collections AS (
    SELECT coalesce(e.key,o.key) AS name,e.value AS want,o.value AS got
    FROM jsonb_each((SELECT expected FROM pair)) e
    FULL JOIN jsonb_each((SELECT observed FROM pair)) o USING (key)
), entries AS (
    SELECT name,'expected_only' AS side,value FROM collections
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(want)='array' THEN want ELSE jsonb_build_array(want) END)
    EXCEPT ALL
    SELECT name,'expected_only',value FROM collections
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(got)='array' THEN got ELSE jsonb_build_array(got) END)
    UNION ALL
    (SELECT name,'observed_only',value FROM collections
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(got)='array' THEN got ELSE jsonb_build_array(got) END)
     EXCEPT ALL
     SELECT name,'observed_only',value FROM collections
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(want)='array' THEN want ELSE jsonb_build_array(want) END))
)
SELECT jsonb_build_object('projection',$($i+1),'differences',coalesce(jsonb_agg(
    jsonb_build_object('collection',name,'side',side,'entry',value) ORDER BY name,side,value
),'[]'::jsonb),'shapeDifferences',(
    SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'expected',jsonb_typeof(want),
       'observed',jsonb_typeof(got)) ORDER BY name),'[]'::jsonb)
    FROM collections WHERE jsonb_typeof(want) IS DISTINCT FROM jsonb_typeof(got)
),'orderOnly',(
    SELECT coalesce(jsonb_agg(name ORDER BY name),'[]'::jsonb) FROM collections c
    WHERE jsonb_typeof(want)='array' AND jsonb_typeof(got)='array'
      AND want IS DISTINCT FROM got AND NOT EXISTS (SELECT FROM entries e WHERE e.name=c.name)
)) FROM entries;
"@
    }
    $parts -join "`n"
}
