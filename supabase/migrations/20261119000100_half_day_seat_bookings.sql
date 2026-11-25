create extension if not exists btree_gist with schema extensions;

alter table public.students
  add column if not exists seat_shift text not null default 'full_day'
    check (seat_shift in ('full_day', 'first_half', 'second_half'));

alter table public.students
  add column if not exists seat_slot_range int4range generated always as (
    case seat_shift
      when 'full_day' then int4range(0, 2, '[)')
      when 'first_half' then int4range(0, 1, '[)')
      else int4range(1, 2, '[)')
    end
  ) stored;

alter table public.students
  drop constraint if exists students_library_id_seat_number_key;

alter table public.students
  add constraint students_seat_shift_no_overlap
  exclude using gist (
    library_id with =,
    seat_number with =,
    seat_slot_range with &&
  ) where (seat_number is not null and status = 'approved');
