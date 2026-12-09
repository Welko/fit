-- Reps: a plan abbreviation is up to two characters, where an emoji counts as
-- one. Emojis with skin tones, flags and combined emojis take several code
-- points, so the database allows up to 16; the app limits it to two characters.

begin;

alter table public.plans drop constraint plans_abbr_check;
alter table public.plans add constraint plans_abbr_check
  check (char_length(abbr) between 1 and 16);

commit;
