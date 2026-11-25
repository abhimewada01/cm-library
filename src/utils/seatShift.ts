import type { SeatShift } from '../api/contracts';

export function seatShiftLabel(shift: SeatShift): string {
  if (shift === 'first_half') return 'First half';
  if (shift === 'second_half') return 'Second half';
  return 'Full day';
}

export function seatShiftShortLabel(shift: SeatShift): string {
  if (shift === 'first_half') return '1st half';
  if (shift === 'second_half') return '2nd half';
  return 'Full day';
}
