-- Execute only after the HouseMate destination and READ ONLY transaction are verified.
-- The legacy calculation mirrors the resolver's precedence without calling it or locking rows.
WITH personal AS (
    SELECT id FROM public.tb_households WHERE name COLLATE "C" = 'Personal'
), owner_candidate AS (
    SELECT u.id,u.external_identifier,
           a.id IS NOT NULL AND a.deleted_at IS NULL
           AND (a.banned_until IS NULL OR a.banned_until <= statement_timestamp())
           AND a.email_confirmed_at IS NOT NULL
           AND coalesce(btrim(a.email),'') <> '' AS auth_eligible
    FROM personal h
    JOIN public.tb_household_members m ON m.household_id=h.id AND m.role='OWNER' AND m.status='ACTIVE'
    JOIN public.tb_users u ON u.id=m.user_id
    LEFT JOIN auth.users a ON a.id=u.auth_user_id
), owner_profile AS (
    SELECT * FROM owner_candidate
    WHERE (SELECT count(*) FROM personal)=1 AND (SELECT count(*) FROM owner_candidate)=1
), signals AS (
    SELECT p.auth_eligible,
           NULLIF(btrim(p.external_identifier),'') IS NOT NULL AS identifier_present,
           coalesce(p.external_identifier ~ '^[1-9][0-9]{7,14}$',false) AS identifier_is_sender_candidate,
           EXISTS (SELECT FROM public.tb_whatsapp_links l WHERE l.user_id=p.id AND l.status='ACTIVE') AS active_link,
           EXISTS (SELECT FROM public.tb_whatsapp_legacy_identity_retirements r WHERE r.user_id=p.id) AS legacy_retired,
           EXISTS (SELECT FROM public.tb_whatsapp_links l WHERE l.sender=p.external_identifier AND l.status='REVOKED') AS sender_revoked,
           EXISTS (SELECT FROM public.tb_whatsapp_links l WHERE l.sender=p.external_identifier AND l.status='ACTIVE') AS sender_has_active_link
    FROM owner_profile p
)
SELECT jsonb_build_object(
    'personalOwnerVerified', EXISTS (SELECT FROM owner_profile),
    'authEligible', coalesce((SELECT auth_eligible FROM signals),false),
    'externalIdentifierPresent', coalesce((SELECT identifier_present FROM signals),false),
    'externalIdentifierMatchesSupportedSenderShape', coalesce((SELECT identifier_is_sender_candidate FROM signals),false),
    'activeWhatsAppLink', coalesce((SELECT active_link FROM signals),false),
    'legacyRetired', coalesce((SELECT legacy_retired FROM signals),false),
    'storedSenderRevoked', coalesce((SELECT sender_revoked FROM signals),false),
    'legacyFallbackEligibleForExactStoredSender', coalesce((SELECT auth_eligible AND identifier_is_sender_candidate
        AND NOT legacy_retired AND NOT sender_revoked AND NOT sender_has_active_link FROM signals),false),
    'linkingState', coalesce((SELECT CASE WHEN NOT auth_eligible THEN 'AUTH_INELIGIBLE'
        WHEN active_link THEN 'VERIFIED_LINK_PRESENT' ELSE 'NEW_LINK_NEEDED_FOR_VERIFIED_ACCESS' END FROM signals),
        'PERSONAL_OWNER_UNRESOLVED'),
    'admissionOpen', EXISTS (SELECT FROM public.tb_whatsapp_admission_gate WHERE singleton AND mode='OPEN')
) AS whatsapp_identity;
