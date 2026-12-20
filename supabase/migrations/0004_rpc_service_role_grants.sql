-- Additive RPC execute grant migration (do not modify 0001-0003).
-- Migration 0003 revokes EXECUTE from PUBLIC, anon, and authenticated without an
-- explicit GRANT EXECUTE ... TO service_role. Running this additive migration ensures
-- Supabase service_role sessions can call both SECURITY DEFINER RPCs regardless of
-- project default function privileges while keeping public/anon/authenticated denied.

revoke all on function public.check_and_increment_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;

revoke all on function public.reserve_daily_llm_budget(date, bigint, bigint)
  from public, anon, authenticated;

grant execute on function public.check_and_increment_rate_limit(text, text, integer, integer)
  to service_role;

grant execute on function public.reserve_daily_llm_budget(date, bigint, bigint)
  to service_role;
